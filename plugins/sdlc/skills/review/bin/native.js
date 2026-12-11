#!/usr/bin/env node
/**
 * Native engine adapter for sdlc:review: builds the built-in /code-review invocation and turns its
 * reply into sdlc findings, so a native round feeds the same verdict, ledger and review file as a PE round.
 *
 * Usage:
 *   node native.js args                                < args.json
 *   node native.js prior --ledger <path> [--target <branch>]
 *   node native.js parse [--prior <path>] [--acs <path>] < reply.txt
 *
 * args   stdin: { tier, effort?, max_findings?, target?, root, scope, fix?, comment?, acs?: [string],
 *        prior?: [{ id, file, title }], declined?: [{ file, title, reason }], planning_files?: [string], planning_only?: boolean, fix_diff?: string,
 *        rules_files?: [string], accepted?: [string], pr_body?: N }. accepted are trade-offs the author chose, never re-raised.
 *        pr_body (a docs-only change with open, non-draft PR #N) has /code-review check each claim in that PR's
 *        description against the head every round, fix rounds included, reporting each wrong one as important at
 *        file "PR body § <section>".
 *        effort (low|medium|high|xhigh|max) wins over the tier map TRIVIAL→medium, STANDARD→high, DEEP→xhigh;
 *        planning_files (epics, stories, ADRs) add the closed planning checklist for their changed hunks, and raise
 *        the mapped level to xhigh only with planning_only (nothing but planning docs changed); ultra is
 *        refused. fix_diff (round 2+, "git diff <a>..<b>") makes a fix round: the fix is reviewed in full, elsewhere only
 *        important new findings, and every prior finding still present is re-reported. Every round states the bar:
 *        important = reachable in normal use without contrived input, and breaking it or failing open. rules_files are
 *        repo rules to enforce. max_findings is a positive integer or "all" (default) and is always sent, because
 *        /code-review keeps the last choice. target is a branch,
 *        path or PR number. Prints { args, effort }.
 * prior  Reads the findings ledger's latest round and prints { prior: [{ id: "P<n>", file, title, category,
 *        severity, unverified? }] } for its OPEN code findings, then its fixes no round has verified (RESOLVED with
 *        verified: false; acceptance-criteria findings keep a fixed identity), and declined: [{ file, title, category,
 *        reason }] (the ledger's declined list, --target's only; args sends each as an accepted trade-off, parse drops
 *        one raised again);
 *        an absent ledger prints { prior: [], declined: [] }. --target: only that branch's rounds count, so a ledger an earlier
 *        branch of the same ticket left never hands its findings on.
 * parse  stdin: the /code-review reply — a { findings, acs } object or a findings array, in the last ```json
 *        fence, else the first JSON value in the text, else "file:line — severity — summary" lines; "(none)" or
 *        an empty reply is zero findings. HTML entities are decoded in string values. Prints { findings, format }
 *        (plus ac_results with --acs). A reply none of these read exits 3 with { error }.
 *        A finding whose prior_id names a --prior entry keeps that entry's title and category (ledger identity),
 *        and never drops below its severity or out of scope. With --prior it also prints verified: [{ location,
 *        category, title, evidence }], each prior entry the reply's "prior" list calls fixed with a path:line citation
 *        and that no finding re-reports; convergence.js record takes it as { findings, verified }.
 *        --acs <path>: a JSON array of the criteria sent to args. ac_results is [{ index, ac, status, evidence }];
 *        a verdict without a path:line citation is not-verifiable. Each not-satisfied criterion, or an
 *        "Unmet AC-N:" finding, becomes the fixed-identity HIGH finding legitimacy-gate.md § Phase 5.5 defines.
 *
 * Exit codes: 0 success · 2 bad input · 3 unreadable reply.
 */
const fs = require('fs');
const { identity } = require('./convergence');

class CliError extends Error {}
class Unreadable extends Error {}

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const TIER_EFFORT = { TRIVIAL: 'medium', STANDARD: 'high', DEEP: 'xhigh' };
const LIST_CAP = 10;
const FIX_DIFF = /^git diff [0-9a-f]{7,40}\.\.[0-9a-f]{7,40}$/;
const SEVERITY = { important: 'HIGH', nit: 'LOW', pre_existing: 'LOW' };
const SDLC_SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'];
const CATEGORIES = [
  'data-integrity', 'migration', 'auth', 'secrets', 'security', 'correctness', 'concurrency',
  'error-handling', 'performance', 'test-coverage', 'maintainability', 'docs', 'general',
];
const FLOOR_CATEGORIES = ['data-integrity', 'migration', 'auth', 'secrets'];
const AC_STATUS = ['satisfied', 'not-satisfied', 'not-verifiable'];
const TARGET = /^[A-Za-z0-9._/#-]+$/;
const UNMET = /^\s*Unmet AC-(\d+)\s*:/i;
const CITATION = /[A-Za-z0-9_./-]+\.[A-Za-z0-9]+:\d+/;
const TEST_FILE = /(^|\/)(tests?|__tests__)\/|[._-](test|spec)\.[A-Za-z]+$|_test\.go$/;

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function readJson(text, what) {
  try {
    return JSON.parse(text);
  } catch {
    throw new CliError(`${what} is not valid JSON`);
  }
}

function readFile(path, what) {
  try {
    return readJson(fs.readFileSync(path, 'utf8'), what);
  } catch (e) {
    throw e instanceof CliError ? e : new CliError(`cannot read ${what} ${path}`);
  }
}

function options(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new CliError(`bad option "${argv[i]}"`);
    opts[argv[i].slice(2)] = argv[i + 1];
  }
  return opts;
}

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const listed = (xs) => xs.slice(0, LIST_CAP).join(', ') + (xs.length > LIST_CAP ? ` and ${xs.length - LIST_CAP} more in the diff` : '');
// Criteria keep their story numbering: an empty one is skipped, never renumbered around.
const numbered = (acs) => (Array.isArray(acs) ? acs : []).map((a, i) => [i + 1, oneLine(a)]).filter(([, a]) => a);

function buildArgs(input) {
  const tier = input.tier;
  if (!(tier in TIER_EFFORT)) throw new CliError(`tier must be TRIVIAL, STANDARD or DEEP, got "${tier}"`);
  const planning = (Array.isArray(input.planning_files) ? input.planning_files : []).map(oneLine).filter(Boolean);
  let effort = planning.length && input.planning_only === true ? 'xhigh' : TIER_EFFORT[tier];
  if (input.effort !== undefined && input.effort !== null && input.effort !== '') {
    const e = String(input.effort).toLowerCase();
    if (e === 'ultra') throw new CliError('ultra is the billed cloud review — run /code-review ultra yourself');
    if (!EFFORTS.includes(e)) throw new CliError(`effort must be one of ${EFFORTS.join('|')}, got "${input.effort}"`);
    effort = e;
  }
  const max = input.max_findings ?? 'all';
  if (!(max === 'all' || (Number.isInteger(max) && max > 0) || /^[1-9][0-9]*$/.test(String(max)))) {
    throw new CliError(`max_findings must be a positive integer or "all", got "${max}"`);
  }
  let target = input.target ?? null;
  if (Number.isInteger(target) && target > 0) target = String(target);
  if (target !== null && (typeof target !== 'string' || !TARGET.test(target) || target.startsWith('-'))) {
    throw new CliError(`target "${input.target}" is not a safe PR number, branch or path`);
  }
  if (typeof input.root !== 'string' || !input.root.startsWith('/')) throw new CliError('root must be an absolute path');
  if (typeof input.scope !== 'string' || !input.scope.trim()) throw new CliError('scope is required');

  const flags = [effort, '--max-findings', String(max)];
  if (input.fix === true) flags.push('--fix');
  if (input.comment === true) flags.push('--comment');
  if (target !== null) flags.push(target);

  const parts = [
    `${flags.join(' ')} — the repo is ${input.root} (cd there; ${oneLine(input.scope)}).`,
    input.fix === true ? '' : 'Do not edit files.',
    'For a code defect, important means reachable in normal use and either breaking it (a crash, a wrong result, valid input refused) or failing open'
      + ' (a wrong pass, a skipped check, lost or corrupted data, a security hole). An edge that only leaves today\'s behavior in place is a nit.'
      + ' Report an important code defect only if it is reachable without contrived input; input from an untrusted party'
      + ' (a web request, a file or PR someone else wrote, an attacker) is never contrived. Never invent one.'
      + ' A finding a planning-docs, PR-description or repo-rules instruction asks for is not held to this bar.',
  ];
  const acs = numbered(input.acs);
  if (acs.length) {
    parts.push('ALSO judge each of the story\'s acceptance criteria against the change: satisfied, not-satisfied or'
      + ' not-verifiable, with evidence citing file:line for satisfied and not-satisfied — Acceptance criteria: '
      + acs.map(([n, a]) => `AC-${n} ${a}`).join(' · ') + '.');
  }
  if (planning.length) {
    parts.push(`PLANNING DOCS changed (${listed(planning)}): in their changed hunks, report only (a) a contradiction with`
      + ' an epic rule, a sibling story or an accepted ADR; (b) a reference to a story, file or decision that does not exist;'
      + ' (c) an acceptance criterion that cannot be tested as written; (d) for an ADR, a decision that does not follow from'
      + ' its problem, or no alternatives or consequences. Read other planning docs only as far as (a) and (b) need.'
      + ' Beyond REPO RULES and prior findings, report nothing else in these files.');
  }
  if (input.pr_body !== undefined && input.pr_body !== null) {
    const n = String(input.pr_body);
    if (!/^[1-9][0-9]*$/.test(n)) throw new CliError(`pr_body must be a PR number, got "${input.pr_body}"`);
    parts.push(`PR BODY: this change is docs only. Read PR #${n}'s description (\`gh pr view ${n} --json body --jq .body\`) and check`
      + ' each claim in it against the head: path:line citations, summary and conflict claims, lists of defaults, and'
      + ' acceptance-criteria evidence lines. This holds in full every round, fix rounds included. Report each wrong claim as an'
      + ' important finding with file "PR body § <its section heading>" and line 0. A prior PR body finding is fixed when the'
      + ' description now matches the head: cite the head path:line the corrected claim rests on.');
  }
  const rules = (Array.isArray(input.rules_files) ? input.rules_files : []).map(oneLine).filter(Boolean);
  if (rules.length) {
    parts.push(`REPO RULES: read ${listed(rules)} and report each rule the change breaks as a finding.`);
  }
  if (input.fix_diff !== undefined && input.fix_diff !== null && input.fix_diff !== '') {
    if (!FIX_DIFF.test(String(input.fix_diff))) throw new CliError(`fix_diff must be "git diff <sha>..<sha>", got "${input.fix_diff}"`);
    parts.push(`THIS IS A FIX ROUND: review \`${input.fix_diff}\` in full; elsewhere report only important new findings. Re-report every prior finding below that is still present, whatever its severity.`);
  }
  // "--" is neutralized so a trade-off's text can never read as a /code-review flag.
  const declined = (Array.isArray(input.declined) ? input.declined : []).filter((d) => d && d.file && d.title)
    .map((d) => `${d.title} in ${d.file} (declined: ${d.reason})`);
  const accepted = [...(Array.isArray(input.accepted) ? input.accepted : []), ...declined]
    .map((a) => oneLine(a).replace(/--/g, '‑‑').replace(/[.;\s]+$/, '')).filter(Boolean);
  if (accepted.length) {
    parts.push(`ACCEPTED TRADE-OFFS, chosen by the author; never report them, even as a prior finding: ${accepted.join(' · ')}.`);
  }
  const prior = (input.prior || []).filter((p) => p && p.id && p.file && p.title);
  if (prior.length) {
    parts.push('PRIOR ROUND FINDINGS (open, or fixed but not yet verified): '
      + prior.map((p) => `[${p.id}] ${oneLine(p.file)} "${oneLine(p.title)}"`).join(' · ')
      + '. Check each one in the code. For each prior finding still present, re-report it with its summary copied VERBATIM and add "prior_id": "<id>".'
      + ' List every prior finding in "prior": [{"id": "<id>", "status": "fixed" | "present", "evidence": "<path:line>"}];'
      + ' "fixed" needs the path:line that shows the fix.');
  }
  const finding = `{file, line, summary, failure_scenario, severity, category${prior.length ? ', prior_id?' : ''}}`
    + ` where category is one of ${CATEGORIES.join('|')}`;
  const extra = [acs.length ? '"acs": [{ac: N, status, evidence}]' : null, prior.length ? '"prior": [{id, status, evidence}]' : null].filter(Boolean);
  parts.push(extra.length
    ? `Return ONE JSON object {"findings": [${finding}], ${extra.join(', ')}}; findings is [] when there are none.`
    : `Return the findings as a JSON array of ${finding}; return [] when there are none.`);
  return { args: parts.filter(Boolean).join(' '), effort };
}

function priorFromLedger(opts) {
  if (!opts.ledger) throw new CliError('prior needs --ledger <path>');
  if (!fs.existsSync(opts.ledger)) return { prior: [], declined: [] };
  const ledger = readFile(opts.ledger, 'ledger');
  const rounds = (Array.isArray(ledger.rounds) ? ledger.rounds : [])
    .filter((r) => opts.target === undefined || (r.target ?? ledger.target) === opts.target); // older rounds carry only the ledger's target
  const latest = rounds.reduce((a, r) => (!a || r.round > a.round ? r : a), null);
  const code = (latest?.findings || []).filter((f) => !String(f.file).startsWith('('));
  const open = code.filter((f) => f.status === 'OPEN');
  const unverified = code.filter((f) => f.status === 'RESOLVED' && f.verified === false);
  return {
    prior: [...open, ...unverified].map((f, i) => ({ id: `P${i + 1}`, file: f.file, title: f.title, category: f.category,
      severity: f.severity, ...(f.status === 'RESOLVED' ? { unverified: true } : {}) })),
    declined: (Array.isArray(ledger.declined) ? ledger.declined : [])
      .filter((d) => opts.target === undefined || (d.target ?? ledger.target) === opts.target)
      .map((d) => ({ file: d.file, title: d.title, category: d.category, reason: d.reason })),
  };
}

function decode(text) {
  let prev;
  let out = String(text);
  do {
    prev = out;
    out = out.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'")
      .replace(/&amp;/g, '&');
  } while (out !== prev);
  return out;
}

const decodeDeep = (v) => (typeof v === 'string' ? decode(v)
  : Array.isArray(v) ? v.map(decodeDeep)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decodeDeep(x)])) : v);

// A reply value: an array of finding objects, or an object carrying one.
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
function shape(v) {
  const items = Array.isArray(v) ? v : isObj(v) && Array.isArray(v.findings) ? v.findings : null;
  if (!items || !items.every(isObj)) return null;
  return { items, acs: isObj(v) && Array.isArray(v.acs) ? v.acs : null, prior: isObj(v) && Array.isArray(v.prior) ? v.prior : null };
}

// The first JSON value in text that has a reply shape; an empty one only when allowEmpty.
function firstValue(text, allowEmpty) {
  for (let i = 0; i < text.length; i++) {
    const open = text[i];
    if (open !== '[' && open !== '{') continue;
    const close = open === '[' ? ']' : '}';
    for (let j = text.indexOf(close, i); j >= 0; j = text.indexOf(close, j + 1)) {
      let v;
      try {
        v = JSON.parse(text.slice(i, j + 1));
      } catch {
        continue;
      }
      const s = shape(v);
      if (s && (s.items.length || s.acs?.length || allowEmpty)) return s;
      break;
    }
  }
  return null;
}

const LINE = /^\s*(?:[-*]\s+)?`?([^\s`:]+):(\d+)`?\s+[—–-]+\s+(important|nit|pre_existing)\s+[—–-]+\s+(.+)$/i;

function readOnce(text) {
  const fences = [...text.matchAll(/```json\s*\n([\s\S]*?)```/g)];
  if (fences.length) {
    try {
      const s = shape(JSON.parse(fences[fences.length - 1][1]));
      if (s) return { ...s, format: 'json' };
    } catch { /* fall through to the other shapes */ }
  }
  const lines = text.split('\n').map((l) => l.match(LINE)).filter(Boolean);
  const value = firstValue(text, !fences.length && !lines.length);
  if (value) return { ...value, format: 'json' };
  if (lines.length) {
    return {
      items: lines.map((m) => ({ file: m[1], line: Number(m[2]), severity: m[3].toLowerCase(), summary: m[4] })),
      acs: null,
      prior: null,
      format: 'lines',
    };
  }
  return null;
}

function readReply(raw) {
  const text = String(raw).trim();
  if (!text || /^\(none\)$/i.test(text)) return { items: [], acs: null, prior: null, format: 'none' };
  // Entities are decoded inside string values; the whole text is decoded only when its JSON needs it.
  const got = readOnce(text) || readOnce(decode(text));
  if (!got) throw new Unreadable('the /code-review reply has no JSON findings or "file:line — severity — summary" lines');
  return { ...got, items: decodeDeep(got.items), acs: got.acs && decodeDeep(got.acs), prior: got.prior ? decodeDeep(got.prior) : null };
}

const SEV_TAG = /^(important|nit|pre_existing)\s*[—–:-]+\s*/i;
const FIX = /\s*\bFix:\s*(.+)$/i;

function titleOf(summary) {
  const s = summary.replace(FIX, '');
  const cut = s.search(/\.\s/);
  const first = cut > 0 ? s.slice(0, cut) : s.replace(/\.$/, '');
  return first.length > 140 ? first.slice(0, 137) + '…' : first;
}

function categoryOf(it, file, severity) {
  const c = oneLine(it.category).toLowerCase();
  if (CATEGORIES.includes(c)) return c;
  return TEST_FILE.test(file) ? 'test-coverage' : severity === 'LOW' ? 'general' : 'correctness';
}

function acFinding(r) {
  return {
    severity: 'HIGH',
    in_scope: true,
    title: `Unmet acceptance criterion #${r.index}`,
    category: 'correctness',
    location: '(acceptance-criteria)',
    domains: ['Acceptance Criteria'],
    description: `${r.ac} — proof: ${r.evidence}`,
    recommendation: `Implement to satisfy AC #${r.index}, or record an engineer override (Phase 6).`,
    verification_receipt: r.evidence,
  };
}

function parseReply(raw, opts) {
  const priorDoc = opts.prior ? readFile(opts.prior, 'prior') : {};
  const priorList = priorDoc.prior || [];
  const sameFinding = (id) => `${id.file}\0${id.summaryNormalized}`;   // file + title: a re-raise may pick another category
  const declined = new Set((priorDoc.declined || []).map((d, i) => sameFinding(identity({ location: d.file, title: d.title }, `declined ${i}`))));
  const prior = new Map(priorList.map((p) => [p.id, p]));
  const acs = opts.acs === undefined ? null : readFile(opts.acs, 'acs');
  if (acs !== null && !Array.isArray(acs)) throw new CliError('--acs must name a JSON array of criteria');
  const { items, acs: verdicts, prior: priorVerdicts, format } = readReply(raw);

  const unmet = new Map(); // AC index → evidence, from "Unmet AC-N:" findings
  const findings = [];
  items.forEach((it, i) => {
    const file = oneLine(it.file);
    const summary = oneLine(it.summary).replace(SEV_TAG, ''); // a reply may echo its severity into the summary
    if (!file || !summary) throw new Unreadable(`finding ${i} has no file or summary`);
    const line = Number(it.line);
    const location = Number.isInteger(line) && line > 0 ? `${file}:${line}` : file;
    const m = summary.match(UNMET);
    if (acs && m) {
      unmet.set(Number(m[1]), `${location} — ${summary}`);
      return;
    }
    const sev = oneLine(it.severity);
    const reported = SEVERITY[sev.toLowerCase()] || (SDLC_SEVERITIES.includes(sev.toUpperCase()) ? sev.toUpperCase() : 'HIGH');
    const p = it.prior_id ? prior.get(String(it.prior_id)) : null;
    const category = p ? p.category : categoryOf(it, file, reported);
    // A re-reported prior finding never drops below its ledger severity or out of scope: fixing it is the only way out.
    const kept = p && SDLC_SEVERITIES.indexOf(p.severity) >= 0 && SDLC_SEVERITIES.indexOf(p.severity) < SDLC_SEVERITIES.indexOf(reported) ? p.severity : reported;
    const floored = FLOOR_CATEGORIES.includes(category) && ['LOW', 'INFO'].includes(kept);
    const scenario = oneLine(it.failure_scenario);
    const fix = summary.match(FIX)?.[1] || scenario.match(FIX)?.[1] || scenario || summary;
    findings.push({
      severity: floored ? 'MEDIUM' : kept,
      ...(floored ? { severity_reported: kept } : {}),
      in_scope: Boolean(p) || sev.toLowerCase() !== 'pre_existing', // the ledger already holds a prior in scope
      title: p ? p.title : titleOf(summary),
      category,
      location,
      domains: ['native'],
      description: scenario ? `${summary}\n\n${scenario}` : summary,
      recommendation: fix,
      ...(p ? { prior_id: p.id } : {}),
    });
  });
  // A declined finding the reply raises again is dropped: the ledger records it DECLINED, never gating.
  for (let i = findings.length - 1; i >= 0; i--) {
    if (declined.has(sameFinding(identity(findings[i], `finding ${i}`)))) findings.splice(i, 1);
  }
  // A prior finding is verified fixed only on an explicit "fixed" verdict with a citation, and never when re-reported.
  const reReported = new Set(findings.map((f) => f.prior_id).filter(Boolean));
  const verified = (priorVerdicts || []).filter((v) => isObj(v) && oneLine(v.status).toLowerCase() === 'fixed'
    && CITATION.test(oneLine(v.evidence)) && prior.has(String(v.id)) && !reReported.has(String(v.id)))
    .map((v) => { const p = prior.get(String(v.id)); return { location: p.file, category: p.category, title: p.title, evidence: oneLine(v.evidence) }; });
  const base = opts.prior ? { findings, format, verified } : { findings, format };
  if (!acs) return base;

  const byIndex = new Map((verdicts || []).filter((v) => v && typeof v === 'object')
    .map((v) => [Number(String(v.ac ?? '').replace(/^AC-/i, '')), v]));
  const acResults = numbered(acs).map(([index, ac]) => {
    if (unmet.has(index)) return { index, ac, status: 'not-satisfied', evidence: unmet.get(index) };
    const v = byIndex.get(index);
    const status = v && AC_STATUS.includes(oneLine(v.status).toLowerCase()) ? oneLine(v.status).toLowerCase() : null;
    const evidence = v ? oneLine(v.evidence) : '';
    if (!status) return { index, ac, status: 'not-verifiable', evidence: '/code-review returned no verdict for it' };
    if (status !== 'not-verifiable' && !CITATION.test(evidence)) {
      return { index, ac, status: 'not-verifiable', evidence: `/code-review said ${status} without a file:line citation${evidence ? `: ${evidence}` : ''}` };
    }
    return { index, ac, status, evidence: evidence || 'not verifiable from the diff' };
  });
  findings.push(...acResults.filter((r) => r.status === 'not-satisfied').map(acFinding));
  return { ...base, findings, ac_results: acResults };
}

function main() {
  try {
    const command = process.argv[2];
    const opts = options(process.argv.slice(3));
    let out;
    if (command === 'args') out = buildArgs(readJson(readStdin(), 'stdin'));
    else if (command === 'prior') out = priorFromLedger(opts);
    else if (command === 'parse') out = parseReply(readStdin(), opts);
    else throw new CliError(`unknown command "${command ?? ''}" (expected args | prior | parse)`);
    process.stdout.write(JSON.stringify(out) + '\n');
  } catch (e) {
    const message = e instanceof CliError || e instanceof Unreadable ? e.message : `unexpected failure: ${e.message}`;
    process.stderr.write(`native: ${message}\n`);
    process.stdout.write(JSON.stringify({ error: message }) + '\n');
    process.exit(e instanceof Unreadable ? 3 : 2);
  }
}

main();
