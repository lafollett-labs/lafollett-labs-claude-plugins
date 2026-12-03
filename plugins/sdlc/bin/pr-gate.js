/**
 * Gate 2 and merge readiness: checks the pull request, not the code. Loaded by pr-checks.js, which is the CLI.
 * Run inside any checkout of the PR's repository (the author's, or the default branch's): the PR head and base are
 * fetched, so nothing needs to be checked out.
 *
 *   gate2-context --pr <N> [--issue <N> | --story <path>]
 *   gate2         --pr <N> --phase ready|merge [--post]                    (--post reads judgment.json on stdin)
 *   ready         --pr <N>
 *   merge-ready   --pr <N>
 *
 * Script checks (no LLM), each { name, ok, detail }:
 *   gate1       the newest Gate 1 round (the PR's sdlc:review-round records, else a docs/code-reviews/*-code-review.md
 *               the PR changes) is LOCKED or OVERRIDDEN, and the code is unchanged since its reviewed SHA
 *               (git diff outside docs/code-reviews/)
 *   criteria    every criterion line (pr-body.js format) is ticked with path:line evidence or deferred to an issue or
 *               story code; a checkbox line in the criteria region that is not one fails
 *   citations   every cited path:line exists at the head
 *   blob-links  every https://github.com/<repo>/blob/<ref>/… link in the body is pinned to the head
 *   closing     no line outside the closes region closes an issue (keyword, then the reference); the closes region names an issue only when every
 *               criterion is settled
 *   required    (merge phase) every required check on the head concluded SUCCESS (never SKIPPED or NEUTRAL)
 *   extra:NAME  each merge.extraChecks entry whose when is this phase or both (see below)
 *   threads     0 unresolved review threads. gate2 leaves out its own threads it will resolve or still reports
 *
 * merge.extraChecks (settings): [{ name, command?, expect?, paths?, when?, timeoutSeconds? }], read from
 *   ~/.claude/sdlc.json and .claude/sdlc.json AT origin/<base> (never the PR's own copy; the later layer's array wins).
 *   paths    globs; the check applies only when the PR changes a matching file
 *   command  run with sh in this checkout (not at the head), env SDLC_PR, SDLC_HEAD, SDLC_BASE; passes on exit 0
 *            and, when expect is set, expect matching its stdout+stderr
 *   expect   a regex; without command it must match the PR body. {head} matches the head SHA or any 7+ char prefix
 *   when     ready | merge | both (default merge); timeoutSeconds default 300
 *
 * gate2 --post stdin, the judgment pass: { findings: [{ kind: evidence|drift|claim, title, comment, location?, key? }],
 *   verified: [key] }. key reuses an open finding gate2-context listed under prior; verified names prior keys the
 *   judge confirmed fixed. Posts ONE COMMENT review at the head: a PASS/FAIL table ending in
 *   <!-- sdlc:gate2 {v, run, phase, result, head, judged, checks, findings} -->, and a thread per finding on a diff
 *   line (pr-threads.js syncThreads, source gate2; script findings resolve once absent, judgment findings only when
 *   verified). PASS = every check ok and no judgment finding.
 * ready: gh pr ready, only when the newest gate2 record is a judged PASS on the head's code.
 * Exit codes: 0 PASS / ready; 1 FAIL / not ready (JSON as usual); 2 error, { error } on stdout.
 * merge-ready: OPEN, not a draft, mergeStateStatus CLEAN, the newest gate2 record a judged PASS on the head's code,
 *   and every merge-phase script check. Prints { ready, pr, head, reasons, checks, merge_command }; exit 1 when not.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const lib = require('./lib/github');
const { parseCriteria } = require('./pr-body');
const { syncThreads, ThreadsError } = require('./pr-threads');
const reviewFile = require('../skills/review/bin/review-file.js');

class GateError extends Error {}

const PHASES = ['ready', 'merge'];
const WHEN = ['ready', 'merge', 'both'];
const KINDS = { evidence: 'evidence does not prove the criterion', drift: 'drift from the story', claim: 'claim the diff does not support' };
// GitHub's closing keywords: the keyword, an optional colon, then the reference.
const CLOSING = /\b(close[sd]?|fix(e[sd])?|resolve[sd]?):?\s+(#\d+|GH-\d+|[\w.-]+\/[\w.-]+#\d+|https:\/\/github\.com\/\S+\/issues\/\d+)/i;
const CHECKBOX = /^\s*[-*] \[( |x|X)\]/;
const REVIEW_DOC = /^docs\/code-reviews\/[^/]+-code-review\.md$/;
const NO_CHECKS = /no (required )?checks reported/i;
const VIEW = 'number,url,state,isDraft,headRefOid,headRefName,baseRefName,mergeStateStatus,title,body';
const CONTEXT_LINES = 3;
const oneLine = (s) => String(s ?? '').replace(/\s*\r?\n\s*/g, ' ').trim();
const short = (sha) => String(sha || '').slice(0, 8);
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

// --- context --------------------------------------------------------------------------------

function git(args, root) {
  const r = lib.git(args, root);
  if (r.status !== 0) throw new GateError(`git ${args.slice(0, 2).join(' ')} failed: ${lib.firstLine(r.stderr) || `exit ${r.status}`}`);
  return r.stdout;
}

function load(pr) {
  const top = lib.git(['rev-parse', '--show-toplevel']);
  if (top.status !== 0) throw new GateError('run inside a checkout of the PR\'s repository');
  const root = top.stdout.trim();
  const view = lib.prView(pr, VIEW, { cwd: root });
  const head = view.headRefOid;
  const base = view.baseRefName;
  if (!base) throw new GateError(`gh pr view ${pr} returned no base branch`);
  lib.ensureHead(pr, head, root);
  const fetched = lib.git(['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`], root);
  if (fetched.status !== 0) throw new GateError(`cannot fetch origin/${base}: ${lib.firstLine(fetched.stderr)}`);
  const baseRef = `refs/remotes/origin/${base}`;
  const changed = git(['diff', '--name-only', `${baseRef}...${head}`], root).split('\n').filter(Boolean);
  return { pr, root, view, head, base, baseRef, changed, repo: lib.repoOf(view.url), body: view.body || '' };
}

function region(body, name) {
  const m = new RegExp(`<!-- sdlc:${name} -->([\\s\\S]*?)<!-- /sdlc:${name} -->`).exec(body);
  return m ? m[1] : null;
}

// The criteria lines' home: the criteria region, else the "Acceptance Criteria" section, else none.
function criteriaText(body) {
  const r = region(body, 'criteria');
  if (r !== null) return r;
  const lines = body.split(/\r?\n/);
  const at = lines.findIndex((l) => /^#{1,6}\s+Acceptance Criteria\s*$/i.test(l));
  if (at === -1) return '';
  const end = lines.findIndex((l, i) => i > at && /^#{1,6}\s/.test(l));
  return lines.slice(at + 1, end === -1 ? undefined : end).join('\n');
}

// --- settings: merge.extraChecks ----------------------------------------------------------

function extraChecks(ctx) {
  const layers = [];
  const userPath = path.join(os.homedir(), '.claude', 'sdlc.json');
  if (fs.existsSync(userPath)) layers.push({ where: userPath, text: fs.readFileSync(userPath, 'utf8') });
  const repo = lib.showFile(ctx.baseRef, '.claude/sdlc.json', ctx.root);
  if (repo !== null) layers.push({ where: `origin/${ctx.base}:.claude/sdlc.json`, text: repo });
  let list = [];
  let where = null;
  for (const l of layers) {
    let s;
    try { s = JSON.parse(l.text); } catch { throw new GateError(`${l.where} is not valid JSON`); }
    const v = s && s.merge && s.merge.extraChecks;
    if (v === undefined) continue;
    if (!Array.isArray(v)) throw new GateError(`${l.where}: merge.extraChecks must be an array`);
    list = v;
    where = l.where;
  }
  return list.map((c, i) => {
    const bad = (why) => new GateError(`${where}: merge.extraChecks[${i}] ${why}`);
    if (!c || typeof c !== 'object' || typeof c.name !== 'string' || !c.name.trim()) throw bad('needs a name');
    if (c.command !== undefined && (typeof c.command !== 'string' || !c.command.trim())) throw bad('command must be a string');
    if (c.expect !== undefined && typeof c.expect !== 'string') throw bad('expect must be a string');
    if (c.command === undefined && !c.expect) throw bad('needs a command or an expect');
    if (c.paths !== undefined && !(Array.isArray(c.paths) && c.paths.every((p) => typeof p === 'string'))) throw bad('paths must be a list of globs');
    const when = c.when ?? 'merge';
    if (!WHEN.includes(when)) throw bad(`when must be ${WHEN.join(' | ')}`);
    const t = c.timeoutSeconds ?? 300;
    if (!Number.isInteger(t) || t < 1 || t > 3600) throw bad('timeoutSeconds must be 1-3600');
    if (c.expect !== undefined) {
      try { expectRegex(c.expect, '0'.repeat(40)); } catch (e) { throw bad(`expect is not a regex: ${e.message}`); }
    }
    return { name: c.name.trim(), command: c.command, expect: c.expect, paths: c.paths, when, timeoutSeconds: t };
  });
}

// {head} → the head SHA or any 7+ char prefix of it, not inside a longer hex run.
function expectRegex(expect, head) {
  const rest = head.slice(7).split('').reduceRight((acc, ch) => `(?:${ch}${acc})?`, '');
  return new RegExp(expect.split('{head}').join(`(?<![0-9a-f])${head.slice(0, 7)}${rest}(?![0-9a-f])`), 'm');
}

function globRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i += 1; }
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function runExtra(ctx, c) {
  const name = `extra:${c.name}`;
  if (c.paths && c.paths.length) {
    const res = c.paths.map(globRegex);
    if (!ctx.changed.some((f) => res.some((r) => r.test(f)))) return { name, ok: true, detail: `not applicable: no change matches ${c.paths.join(', ')}` };
  }
  const fail = (detail) => ({ name, ok: false, detail, findings: [{ key: `script:${name}`, title: `${c.name} failed`, detail }] });
  if (!c.command) {
    return expectRegex(c.expect, ctx.head).test(ctx.body) ? { name, ok: true, detail: `the PR body matches /${c.expect}/` }
      : fail(`the PR body does not match /${c.expect}/`);
  }
  const r = spawnSync('sh', ['-c', c.command], {
    cwd: ctx.root, encoding: 'utf8', timeout: c.timeoutSeconds * 1000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, SDLC_PR: String(ctx.pr), SDLC_HEAD: ctx.head, SDLC_BASE: ctx.base },
  });
  const output = `${r.stdout || ''}${r.stderr || ''}`;
  const last = lib.firstLine(output.trim().split('\n').at(-1));
  if (r.error && r.error.code === 'ETIMEDOUT' || r.signal) return fail(`\`${c.command}\` timed out after ${c.timeoutSeconds} s`);
  if (r.status !== 0) return fail(`\`${c.command}\` exited ${r.status}${last ? `: ${last}` : ''}`);
  if (c.expect && !expectRegex(c.expect, ctx.head).test(output)) return fail(`\`${c.command}\` output does not match /${c.expect}/${last ? ` (last line: ${last})` : ''}`);
  return { name, ok: true, detail: `\`${c.command}\` passed${c.expect ? ` and matched /${c.expect}/` : ''}` };
}

// --- script checks -----------------------------------------------------------------------

function gate1Check(ctx) {
  const name = 'gate1';
  const fail = (detail) => ({ name, ok: false, detail, findings: [{ key: 'script:gate1', title: 'Gate 1 is not closed on this code', detail }] });
  const sources = [];
  const pr = reviewFile.prRounds({ root: ctx.root, pr: String(ctx.pr) });
  if (pr.rounds.length) sources.push({ from: `PR #${ctx.pr}`, rounds: pr.rounds.sort((a, b) => a.n - b.n) });
  else {
    for (const f of ctx.changed.filter((p) => REVIEW_DOC.test(p))) {
      const text = lib.showFile(ctx.head, f, ctx.root);
      if (text !== null) sources.push({ from: f, rounds: reviewFile.parseText(text).rounds });
    }
  }
  if (!sources.length) return fail('no Gate 1 round: neither a review record on the PR nor a committed review doc');
  const details = [];
  for (const s of sources) {
    const g = reviewFile.gate1Of(s.rounds);
    if (g.state === 'none') return fail(`${s.from} has no Gate 1 round`);
    if (g.state === 'open') return fail(`${s.from}: Gate 1 round ${g.round} is open, not locked or overridden`);
    if (!g.sha) return fail(`${s.from}: Gate 1 round ${g.round} names no reviewed SHA`);
    if (!lib.hasCommit(g.sha, ctx.root)) lib.git(['fetch', '--quiet', 'origin', g.sha], ctx.root);
    if (!lib.hasCommit(g.sha, ctx.root)) return fail(`${s.from}: the reviewed commit ${short(g.sha)} is not in this clone`);
    if (!lib.sameCode(g.sha, ctx.head, ctx.root)) {
      const files = git(['diff', '--name-only', g.sha, ctx.head, '--', '.', ':!docs/code-reviews/'], ctx.root).split('\n').filter(Boolean);
      return fail(`${s.from}: the code changed since Gate 1 round ${g.round} ${g.state} at ${short(g.sha)}: ${files.slice(0, 5).join(', ')}${files.length > 5 ? ', …' : ''}`);
    }
    details.push(`${s.from}: round ${g.round} ${g.state} at ${short(g.sha)}, no code change since`);
  }
  return { name, ok: true, detail: details.join('; ') };
}

function criteriaChecks(ctx) {
  const text = criteriaText(ctx.body);
  const criteria = parseCriteria(text);
  const strays = text.split(/\r?\n/).filter((l) => CHECKBOX.test(l) && !parseCriteria(l).length);
  const bad = criteria.filter((c) => !c.ok);
  const critFindings = [
    ...bad.map((c) => ({ key: `script:criteria:AC-${c.n}`, title: `AC-${c.n} is not settled`, detail: `AC-${c.n}: ${c.problem}` })),
    ...strays.map((l) => ({ key: `script:criteria:${hash(l.trim())}`, title: 'A checkbox is not an sdlc criterion line', detail: `not in "- [x] AC-N — text — evidence: path:line" form: ${oneLine(l)}` })),
  ];
  const criteriaResult = critFindings.length
    ? { name: 'criteria', ok: false, detail: critFindings.map((f) => f.detail).join('; '), findings: critFindings }
    : { name: 'criteria', ok: true, detail: criteria.length ? `${criteria.length} criteria ticked with evidence or deferred` : 'no criterion lines' };

  const citeFindings = [];
  let cited = 0;
  for (const c of criteria) {
    for (const e of c.evidence) {
      cited++;
      const at = `${e.path}:${e.line}${e.end ? `-${e.end}` : ''}`;
      const file = lib.showFile(ctx.head, e.path, ctx.root);
      const lines = file === null ? 0 : file.replace(/\n$/, '').split('\n').length;
      const why = file === null ? 'no such file at the head' : (e.end || e.line) > lines || e.line < 1 ? `the file has ${lines} lines at the head` : null;
      if (why) citeFindings.push({ key: `script:citation:${at}`, title: `AC-${c.n} cites ${at}`, detail: `AC-${c.n} cites ${at}: ${why}` });
    }
  }
  const citations = citeFindings.length
    ? { name: 'citations', ok: false, detail: citeFindings.map((f) => f.detail).join('; '), findings: citeFindings }
    : { name: 'citations', ok: true, detail: `${cited} cited path:line exist at ${short(ctx.head)}` };

  const closes = region(ctx.body, 'closes');
  const outside = closes === null ? ctx.body : ctx.body.replace(/<!-- sdlc:closes -->[\s\S]*?<!-- \/sdlc:closes -->/, '');
  const closeFindings = outside.split(/\r?\n/).filter((l) => CLOSING.test(l))
    .map((l) => ({ key: `script:closing:${hash(l.trim())}`, title: 'A closing keyword outside the closes region', detail: `closes an issue on merge: "${oneLine(l)}"` }));
  if (closes && CLOSING.test(closes) && (bad.length || strays.length)) {
    closeFindings.push({ key: 'script:closing:unsettled', title: 'Closes an issue with criteria unsettled', detail: `"${oneLine(closes)}" while ${bad.map((c) => `AC-${c.n}`).join(', ') || 'a criterion'} is unsettled` });
  }
  const closing = closeFindings.length
    ? { name: 'closing', ok: false, detail: closeFindings.map((f) => f.detail).join('; '), findings: closeFindings }
    : { name: 'closing', ok: true, detail: closes && CLOSING.test(closes) ? oneLine(closes) : 'no closing keyword' };
  return [criteriaResult, citations, closing];
}

function blobCheck(ctx) {
  const re = new RegExp(`https://github\\.com/${ctx.repo.replace(/[.]/g, '\\.')}/blob/([^/\\s)]+)/([^\\s)#?]+)`, 'g');
  const stale = [...ctx.body.matchAll(re)].filter((m) => !lib.sameSha(m[1], ctx.head));
  if (!stale.length) return { name: 'blob-links', ok: true, detail: `every blob link is pinned to ${short(ctx.head)}` };
  const findings = stale.map((m) => ({ key: `script:blob:${decode(m[2])}@${m[1]}`, title: `A blob link is not pinned to the head`,
    detail: `${decode(m[2])} at ${/^[0-9a-f]{7,40}$/i.test(m[1]) ? short(m[1]) : m[1]}` }));
  return { name: 'blob-links', ok: false, detail: `not at the head (pr-body.js update re-pins identical files): ${findings.map((f) => f.detail).join(', ')}`, findings };
}

function requiredCheck(ctx) {
  const r = lib.gh(['pr', 'checks', String(ctx.pr), '--required', '--json', 'name,state,bucket,link'], { cwd: ctx.root });
  if (r.status !== 0 && NO_CHECKS.test(r.stderr)) return { name: 'required', ok: true, detail: 'no required checks on the base branch' };
  if (r.stdout.trim() === '') throw new GateError(`gh pr checks ${ctx.pr} --required failed: ${lib.firstLine(r.stderr) || `exit ${r.status}`}`);
  let list;
  try { list = JSON.parse(r.stdout); } catch { throw new GateError('gh pr checks returned non-JSON'); }
  if (!Array.isArray(list)) throw new GateError('gh pr checks did not return a list');
  const bad = list.filter((c) => String(c.state || '').toUpperCase() !== 'SUCCESS');
  if (!bad.length) return { name: 'required', ok: true, detail: `${list.length} required check(s) SUCCESS at ${short(ctx.head)}` };
  const findings = bad.map((c) => ({ key: `script:required:${c.name}`, title: `Required check ${c.name} is ${c.state}`, detail: `${c.name}: ${c.state}` }));
  return { name: 'required', ok: false, detail: `not SUCCESS: ${findings.map((f) => f.detail).join(', ')}`, findings };
}

// 0 unresolved threads. With `plan` (gate2), its own threads it is about to resolve, or reports again, are left out.
function threadsCheck(ctx, plan) {
  const all = lib.threads(ctx.pr, { cwd: ctx.root });
  const me = plan ? lib.me({ cwd: ctx.root }) : null;
  const open = all.filter((t) => {
    if (t.resolved) return false;
    if (!plan) return true;
    const first = t.comments[0];
    const m = first && first.author === me ? lib.markerOf(first.body, 'finding') : null;
    if (!m || m.source !== 'gate2') return true;
    return !(plan.keys.has(m.key) || m.resolveOnAbsence === true || plan.verified.has(m.key));
  });
  if (!open.length) return { name: 'threads', ok: true, detail: `${all.length} thread(s), all resolved` };
  const where = open.slice(0, 5).map((t) => `${t.comments[0] && t.comments[0].author || '?'} on ${t.path || 'the PR'}${t.line ? `:${t.line}` : ''}`);
  return { name: 'threads', ok: false, detail: `${open.length} unresolved: ${where.join('; ')}${open.length > 5 ? '; …' : ''}` };
}

function scriptChecks(ctx, phase, plan) {
  const checks = [gate1Check(ctx), ...criteriaChecks(ctx), blobCheck(ctx)];
  if (phase === 'merge') checks.push(requiredCheck(ctx));
  let extras;
  try { extras = extraChecks(ctx); } catch (e) {
    if (!(e instanceof GateError)) throw e;
    checks.push({ name: 'extra', ok: false, detail: e.message, findings: [{ key: 'script:extra-config', title: 'merge.extraChecks is invalid', detail: e.message }] });
    extras = [];
  }
  for (const c of extras.filter((x) => x.when === phase || x.when === 'both')) checks.push(runExtra(ctx, c));
  const keys = new Set([...checks.flatMap((c) => c.findings || []).map((f) => f.key), ...((plan && plan.keys) || [])]);
  checks.push(threadsCheck(ctx, plan && { ...plan, keys }));
  return checks;
}

// --- judgment --------------------------------------------------------------------------

function parseJudgment(text) {
  let j;
  try { j = JSON.parse(text); } catch (e) { throw new GateError(`judgment is not valid JSON: ${e.message}`); }
  if (!j || !Array.isArray(j.findings)) throw new GateError('judgment needs findings: [...] (empty when there are none)');
  const findings = j.findings.map((f, i) => {
    if (!f || !KINDS[f.kind]) throw new GateError(`judgment finding ${i}: kind must be ${Object.keys(KINDS).join(' | ')}`);
    if (!oneLine(f.title) || !String(f.comment || '').trim()) throw new GateError(`judgment finding ${i} needs a title and a comment`);
    const location = oneLine(f.location);
    const key = typeof f.key === 'string' && /^judgment:[0-9a-f]{16}$/.test(f.key) ? f.key
      : `judgment:${hash(`${f.kind}\0${oneLine(f.title).toLowerCase()}\0${location}`)}`;
    return { key, kind: f.kind, title: oneLine(f.title), comment: String(f.comment).trim(), location };
  });
  const verified = new Set((Array.isArray(j.verified) ? j.verified : []).filter((k) => typeof k === 'string'));
  return { findings, verified };
}

// gate2's own unresolved judgment threads: the judge re-reports each (with its key) or lists it as verified.
function priorJudgment(ctx) {
  const me = lib.me({ cwd: ctx.root });
  return lib.threads(ctx.pr, { cwd: ctx.root }).filter((t) => !t.resolved && t.comments[0] && t.comments[0].author === me)
    .map((t) => ({ t, m: lib.markerOf(t.comments[0].body, 'finding') }))
    .filter(({ m }) => m && m.source === 'gate2' && /^judgment:/.test(m.key || ''))
    .map(({ t, m }) => ({ key: m.key, location: t.path ? `${t.path}:${t.line ?? ''}` : null,
      comment: t.comments[0].body.replace(/<!-- sdlc:[\s\S]*?-->/g, '').trim() }));
}

function story(ctx, opts) {
  const fromIssue = (n) => {
    const r = lib.gh(['issue', 'view', String(n), '--json', 'number,title,body'], { cwd: ctx.root });
    if (r.status !== 0) return { story: null, error: `gh issue view ${n} failed: ${lib.firstLine(r.stderr)}` };
    const v = JSON.parse(r.stdout);
    return { story: { source: `#${v.number}`, title: v.title || '', body: v.body || '' }, error: null };
  };
  const fromFile = (p) => {
    const text = lib.showFile(ctx.head, p, ctx.root) ?? (fs.existsSync(path.join(ctx.root, p)) ? fs.readFileSync(path.join(ctx.root, p), 'utf8') : null);
    return text === null ? { story: null, error: `no story file ${p} at the head or in this checkout` }
      : { story: { source: p, title: path.basename(p, '.md'), body: text }, error: null };
  };
  if (opts.issue) return fromIssue(opts.issue);
  if (opts.story) return fromFile(opts.story);
  const closes = /#([1-9]\d*)/.exec(region(ctx.body, 'closes') || '');
  if (closes) return fromIssue(closes[1]);
  const branch = ctx.view.headRefName || '';
  const num = /(?:^|\/)([1-9]\d*)(?:[-_]|$)/.exec(branch);
  if (num) return fromIssue(num[1]);
  const code = /(?:^|[/_-])([a-z][a-z0-9]+-\d+)(?:[-_/]|$)/i.exec(branch);
  if (code) {
    const files = git(['ls-tree', '-r', '--name-only', ctx.head, '--', 'docs/epics'], ctx.root).split('\n').filter(Boolean);
    const hit = files.find((f) => f.endsWith('.md') && path.basename(f).toUpperCase().startsWith(code[1].toUpperCase()));
    if (hit) return fromFile(hit);
  }
  return { story: null, error: 'no issue or story found for this PR; pass --issue <N> or --story <path>' };
}

function context(opts) {
  const ctx = load(opts.pr);
  const s = story(ctx, opts);
  const criteria = parseCriteria(criteriaText(ctx.body));
  const cited = [];
  for (const c of criteria) {
    for (const e of c.evidence) {
      const file = lib.showFile(ctx.head, e.path, ctx.root);
      if (file === null) { cited.push({ criterion: `AC-${c.n}`, path: e.path, line: e.line, end: e.end, missing: true }); continue; }
      const lines = file.replace(/\n$/, '').split('\n');
      const from = Math.max(1, e.line - CONTEXT_LINES);
      const to = Math.min(lines.length, (e.end || e.line) + CONTEXT_LINES);
      cited.push({ criterion: `AC-${c.n}`, path: e.path, line: e.line, end: e.end,
        text: lines.slice(from - 1, to).map((l, i) => `${from + i}: ${l}`).join('\n') });
    }
  }
  return {
    pr: ctx.pr, url: ctx.view.url, title: ctx.view.title, head: ctx.head, base: ctx.base, base_ref: ctx.baseRef,
    story: s.story, story_error: s.error, body: ctx.body, criteria, cited,
    files: ctx.changed, commits: git(['log', '--no-merges', '--format=%s', `${ctx.baseRef}..${ctx.head}`], ctx.root).split('\n').filter(Boolean),
    prior: priorJudgment(ctx),
  };
}

// --- gate2 -------------------------------------------------------------------------------

const MARK = (ok) => (ok ? '✅' : '❌');

function gate2(opts, stdin) {
  if (!PHASES.includes(opts.phase)) throw new GateError(`--phase must be ${PHASES.join(' | ')}`);
  const judgment = opts.post ? parseJudgment(stdin()) : null;
  const ctx = load(opts.pr);
  const plan = { keys: new Set((judgment ? judgment.findings : []).map((f) => f.key)), verified: judgment ? judgment.verified : new Set() };
  const checks = scriptChecks(ctx, opts.phase, plan);
  const result = checks.every((c) => c.ok) && !(judgment && judgment.findings.length) ? 'PASS' : 'FAIL';
  const out = { pr: ctx.pr, head: ctx.head, phase: opts.phase, result, judged: Boolean(judgment), checks: checks.map(({ name, ok: o, detail }) => ({ name, ok: o, detail })),
    findings: judgment ? judgment.findings.map(({ key, kind, title, location }) => ({ key, kind, title, location })) : [] };
  if (!opts.post) return out;

  const run = lib.records(ctx.pr, 'gate2', { cwd: ctx.root }).length + 1;
  const scriptFindings = checks.flatMap((c) => (c.findings || []).map((f) => ({
    key: f.key, severity: 'MEDIUM', location: '', line: `[${c.name}] ${f.detail}`,
    comment: `**🚧 Gate 2 · ${c.name}: ${f.title}**\n\n${f.detail}\n\n${lib.marker('finding', { source: 'gate2', key: f.key, round: run, resolveOnAbsence: true })}`,
  })));
  const judgedFindings = judgment.findings.map((f) => ({
    key: f.key, severity: 'MEDIUM', location: f.location, line: `[${f.kind}] ${f.title}${f.location ? ` — \`${f.location}\`` : ''}`,
    comment: `**🧭 Gate 2 · ${KINDS[f.kind]}: ${f.title}**\n\n${f.comment}\n\n${lib.marker('finding', { source: 'gate2', key: f.key, round: run })}`,
  }));
  const table = ['| Check | | Detail |', '| - | - | - |',
    ...out.checks.map((c) => `| ${c.name} | ${MARK(c.ok)} | ${oneLine(c.detail).replace(/\|/g, '\\|')} |`),
    `| judgment | ${MARK(!judgment.findings.length)} | ${judgment.findings.length ? `${judgment.findings.length} finding(s)` : 'evidence, story and claims agree'} |`];
  const heading = [`### sdlc Gate 2 (${opts.phase}): ${result === 'PASS' ? '✅ PASS' : '❌ FAIL'}`, '', `**Head:** \`${ctx.head}\``, '', ...table].join('\n');
  const record = { v: 1, run, phase: opts.phase, result, head: ctx.head, judged: true, checks: out.checks, findings: out.findings };
  const threads = syncThreads({ pr: ctx.pr, head: ctx.head, advisory: 'open' },
    { source: 'gate2', kind: 'gate2', round: run, record, heading, findings: [...scriptFindings, ...judgedFindings], verified: judgment.verified });
  return { ...out, run, url: threads.url, review_id: threads.review_id, threads: { posted: threads.posted, in_body: threads.in_body,
    kept: threads.kept, resolved: threads.resolved, unverified: threads.unverified, failed: threads.failed } };
}

// The newest gate2 record, and whether it is a judged PASS on the head's code.
function lastPass(ctx) {
  const rec = lib.records(ctx.pr, 'gate2', { cwd: ctx.root }).at(-1) || null;
  if (!rec) return { rec, ok: false, why: 'Gate 2 has not run on this PR' };
  if (rec.result !== 'PASS' || rec.judged !== true) return { rec, ok: false, why: `the newest Gate 2 (run ${rec.run}) is ${rec.result}` };
  if (!lib.SHA40.test(rec.head || '')) return { rec, ok: false, why: 'the newest Gate 2 record names no head' };
  if (!lib.hasCommit(rec.head, ctx.root)) lib.git(['fetch', '--quiet', 'origin', rec.head], ctx.root);
  if (!lib.sameCode(rec.head, ctx.head, ctx.root)) return { rec, ok: false, why: `the code changed since Gate 2 passed at ${short(rec.head)}; run it again` };
  return { rec, ok: true, why: `Gate 2 run ${rec.run} (${rec.phase}) passed at ${short(rec.head)}` };
}

function ready(opts) {
  const ctx = load(opts.pr);
  if (!ctx.view.isDraft) return { pr: ctx.pr, head: ctx.head, readied: false, reason: 'not a draft' };
  const p = lastPass(ctx);
  if (!p.ok) return { pr: ctx.pr, head: ctx.head, readied: false, reason: p.why, exit: 1 };
  lib.ghOk(['pr', 'ready', String(ctx.pr)], { cwd: ctx.root });
  return { pr: ctx.pr, head: ctx.head, readied: true, reason: p.why };
}

function mergeReady(opts) {
  let ctx = load(opts.pr);
  const wait = Number(process.env.SDLC_MERGE_STATE_WAIT_S ?? 10) * 1000;
  const start = Date.now();
  while (ctx.view.mergeStateStatus === 'UNKNOWN' && Date.now() - start < wait) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
    ctx = { ...ctx, view: lib.prView(opts.pr, VIEW, { cwd: ctx.root }) };
  }
  if (ctx.view.headRefOid !== ctx.head) throw new GateError(`PR #${opts.pr} head moved to ${short(ctx.view.headRefOid)} while it was judged; run again`);
  const reasons = [];
  if (ctx.view.state !== 'OPEN') reasons.push(`the PR is ${ctx.view.state}`);
  if (ctx.view.isDraft) reasons.push('the PR is a draft');
  if (ctx.view.mergeStateStatus !== 'CLEAN') reasons.push(`mergeStateStatus is ${ctx.view.mergeStateStatus || 'missing'}, not CLEAN`);
  const p = lastPass(ctx);
  if (!p.ok) reasons.push(p.why);
  const checks = scriptChecks(ctx, 'merge', null).map(({ name, ok, detail }) => ({ name, ok, detail }));
  for (const c of checks) if (!c.ok) reasons.push(`${c.name}: ${c.detail}`);
  return {
    ready: reasons.length === 0, pr: ctx.pr, head: ctx.head, reasons,
    gate2: p.rec ? { run: p.rec.run, phase: p.rec.phase, result: p.rec.result, head: p.rec.head, url: p.rec.url } : null,
    checks, merge_command: `gh pr merge ${ctx.pr} --squash --match-head-commit ${ctx.head}`,
    exit: reasons.length ? 1 : 0,
  };
}

// --- cli (through pr-checks.js) ----------------------------------------------------------

const COMMANDS = ['gate2', 'gate2-context', 'ready', 'merge-ready'];
const FLAGS = { gate2: ['pr', 'phase', 'post'], 'gate2-context': ['pr', 'issue', 'story'], ready: ['pr'], 'merge-ready': ['pr'] };

function parseArgs(cmd, rest) {
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    const key = String(rest[i]).replace(/^--/, '');
    if (!rest[i].startsWith('--') || !FLAGS[cmd].includes(key)) throw new GateError(`unknown option '${rest[i]}' for ${cmd}`);
    if (key === 'post') { opts.post = true; continue; }
    if (rest[i + 1] === undefined) throw new GateError(`missing value for ${rest[i]}`);
    opts[key] = rest[++i];
  }
  if (!/^[1-9]\d*$/.test(opts.pr || '')) throw new GateError('--pr must be a positive integer');
  if (opts.issue !== undefined && !/^[1-9]\d*$/.test(opts.issue)) throw new GateError('--issue must be an issue number');
  if (opts.issue && opts.story) throw new GateError('pass --issue or --story, not both');
  return opts;
}

function main(cmd, rest) {
  try {
    const opts = parseArgs(cmd, rest);
    const stdin = () => fs.readFileSync(0, 'utf8');
    const out = cmd === 'gate2' ? gate2(opts, stdin) : cmd === 'gate2-context' ? context(opts) : cmd === 'ready' ? ready(opts) : mergeReady(opts);
    const exit = out.exit ?? (cmd === 'gate2' && out.result === 'FAIL' ? 1 : 0);
    delete out.exit;
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
    process.exit(exit);
  } catch (e) {
    const known = [GateError, lib.GhError, ThreadsError, reviewFile.CliError].some((k) => e instanceof k);
    const message = known ? e.message : `unexpected failure: ${e.message}`;
    process.stderr.write(`pr-checks ${cmd}: ${message}\n`);
    process.stdout.write(`${JSON.stringify({ error: message })}\n`);
    process.exit(2);
  }
}

module.exports = { COMMANDS, main, expectRegex, globRegex, parseJudgment };
