#!/usr/bin/env node
/**
 * Native engine adapter for sdlc:review: builds the built-in /code-review invocation and turns its
 * reply into sdlc findings, so a native round feeds the same verdict, ledger and review file as a PE round.
 *
 * Usage:
 *   node native.js args                     < args.json
 *   node native.js prior --ledger <path>
 *   node native.js parse [--prior <path>] [--acs <n>]   < reply.txt
 *
 * args   stdin: { tier, effort?, max_findings?, target?, root, scope, fix?, comment?, acs?: [string],
 *        prior?: [{ id, file, title }] }. effort (low|medium|high|xhigh|max) wins over the tier map
 *        TRIVIAL→low, STANDARD→medium, DEEP→high; ultra is refused. max_findings is a positive integer or
 *        "all" (default) and is always sent, because /code-review keeps the last choice. Prints { args, effort }.
 * prior  Reads the findings ledger's latest round and prints { prior: [{ id: "P<n>", file, title, category,
 *        severity }] } for its OPEN findings; an absent ledger prints { prior: [] }.
 * parse  stdin: the /code-review reply. Takes the last ```json fence, else the first JSON array, else
 *        "file:line — severity — summary" lines; "(none)" or an empty reply is zero findings. HTML entities
 *        are decoded until stable. Prints { findings, format }. A reply none of these read exits 3 with { error }.
 *        A finding whose prior_id names a --prior entry keeps that entry's title and category (ledger identity).
 *        A summary starting "Unmet AC-N:" is an in-scope HIGH correctness finding; with --acs <n>, ac_results is
 *        [{ index, status, evidence }] for 1..n: not-satisfied when such a finding names it, else satisfied.
 *
 * Exit codes: 0 success · 2 bad input · 3 unreadable reply.
 */
const fs = require('fs');

class CliError extends Error {}
class Unreadable extends Error {}

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const TIER_EFFORT = { TRIVIAL: 'low', STANDARD: 'medium', DEEP: 'high' };
const SEVERITY = { important: 'HIGH', nit: 'LOW', pre_existing: 'LOW' };
const SDLC_SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'];
const TARGET = /^[A-Za-z0-9._/#-]+$/;
const UNMET = /^\s*Unmet AC-(\d+)\s*:/i;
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

function options(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new CliError(`bad option "${argv[i]}"`);
    opts[argv[i].slice(2)] = argv[i + 1];
  }
  return opts;
}

const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();

function buildArgs(input) {
  const tier = input.tier;
  if (!(tier in TIER_EFFORT)) throw new CliError(`tier must be TRIVIAL, STANDARD or DEEP, got "${tier}"`);
  let effort = TIER_EFFORT[tier];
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
  const target = input.target ?? null;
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
  ];
  const acs = (input.acs || []).map(oneLine).filter(Boolean);
  if (acs.length) {
    parts.push('ALSO verify the story\'s acceptance criteria against the change, and report each unmet criterion as a finding'
      + ' whose summary starts "Unmet AC-N:" — Acceptance criteria: '
      + acs.map((a, i) => `AC-${i + 1} ${a}`).join(' · ') + '.');
  }
  const prior = (input.prior || []).filter((p) => p && p.id && p.file && p.title);
  if (prior.length) {
    parts.push('PRIOR ROUND FINDINGS (still open): '
      + prior.map((p) => `[${p.id}] ${oneLine(p.file)} "${oneLine(p.title)}"`).join(' · ')
      + '. For each prior finding still present, re-report it with its summary copied VERBATIM and add "prior_id": "<id>";'
      + ' do not report resolved ones.');
  }
  parts.push('Return the findings as a JSON array of {file, line, summary, failure_scenario, severity'
    + (prior.length ? ', prior_id?' : '') + '}; return [] when there are none.');
  return { args: parts.filter(Boolean).join(' '), effort };
}

function priorFromLedger(opts) {
  if (!opts.ledger) throw new CliError('prior needs --ledger <path>');
  if (!fs.existsSync(opts.ledger)) return { prior: [] };
  const ledger = readJson(fs.readFileSync(opts.ledger, 'utf8'), 'ledger');
  const rounds = Array.isArray(ledger.rounds) ? ledger.rounds : [];
  const latest = rounds.reduce((a, r) => (!a || r.round > a.round ? r : a), null);
  const open = (latest?.findings || []).filter((f) => f.status === 'OPEN');
  return {
    prior: open.map((f, i) => ({ id: `P${i + 1}`, file: f.file, title: f.title, category: f.category, severity: f.severity })),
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

function firstArray(text) {
  for (let i = text.indexOf('['); i >= 0; i = text.indexOf('[', i + 1)) {
    for (let j = text.indexOf(']', i); j >= 0; j = text.indexOf(']', j + 1)) {
      try {
        const v = JSON.parse(text.slice(i, j + 1));
        if (Array.isArray(v) && v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) return v;
      } catch { /* keep widening */ }
    }
  }
  return null;
}

const LINE = /^\s*(?:[-*]\s+)?`?([^\s`:]+):(\d+)`?\s+[—–-]+\s+(important|nit|pre_existing)\s+[—–-]+\s+(.+)$/i;

function readReply(raw) {
  const text = decode(raw).trim();
  if (!text || /^\(none\)$/i.test(text)) return { items: [], format: 'none' };
  const fences = [...text.matchAll(/```json\s*\n([\s\S]*?)```/g)];
  if (fences.length) {
    const body = fences[fences.length - 1][1];
    try {
      const v = JSON.parse(body);
      if (Array.isArray(v)) return { items: v, format: 'json' };
    } catch { /* fall through to the other shapes */ }
  }
  const arr = firstArray(text);
  if (arr) return { items: arr, format: 'json' };
  const lines = text.split('\n').map((l) => l.match(LINE)).filter(Boolean);
  if (lines.length) {
    return {
      items: lines.map((m) => ({ file: m[1], line: Number(m[2]), severity: m[3].toLowerCase(), summary: m[4] })),
      format: 'lines',
    };
  }
  throw new Unreadable('the /code-review reply has no JSON array or "file:line — severity — summary" lines');
}

function titleOf(summary) {
  const s = oneLine(summary);
  const cut = s.search(/\.\s/);
  const first = cut > 0 ? s.slice(0, cut) : s.replace(/\.$/, '');
  return first.length > 140 ? first.slice(0, 137) + '…' : first;
}

function fixOf(scenario) {
  const s = oneLine(scenario);
  const m = s.match(/\bFix:\s*(.+)$/i);
  return m ? m[1] : s;
}

function parseReply(raw, opts) {
  const priorList = opts.prior ? readJson(fs.readFileSync(opts.prior, 'utf8'), 'prior').prior || [] : [];
  const prior = new Map(priorList.map((p) => [p.id, p]));
  const { items, format } = readReply(raw);
  const findings = items.map((it, i) => {
    const file = String(it.file || '').trim();
    const summary = oneLine(it.summary || '');
    if (!file || !summary) throw new Unreadable(`finding ${i} has no file or summary`);
    const sev = String(it.severity || '').trim();
    const severity = SEVERITY[sev.toLowerCase()] || (SDLC_SEVERITIES.includes(sev.toUpperCase()) ? sev.toUpperCase() : 'HIGH');
    const p = it.prior_id ? prior.get(String(it.prior_id)) : null;
    const scenario = oneLine(it.failure_scenario || '');
    const unmet = UNMET.test(summary);
    return {
      severity: unmet ? 'HIGH' : severity,
      in_scope: unmet || sev.toLowerCase() !== 'pre_existing',
      title: p ? p.title : titleOf(summary),
      category: p ? p.category : unmet ? 'correctness' : TEST_FILE.test(file) ? 'test-coverage' : severity === 'LOW' ? 'general' : 'correctness',
      location: Number.isInteger(Number(it.line)) && Number(it.line) > 0 ? `${file}:${Number(it.line)}` : file,
      domains: ['native'],
      description: scenario ? `${summary}\n\n${scenario}` : summary,
      recommendation: scenario ? fixOf(scenario) : summary,
      ...(p ? { prior_id: p.id } : {}),
    };
  });
  if (opts.acs === undefined) return { findings, format };
  if (!/^[0-9]+$/.test(opts.acs)) throw new CliError(`--acs must be a count, got "${opts.acs}"`);
  const acResults = Array.from({ length: Number(opts.acs) }, (_, k) => {
    const hit = findings.find((f, i) => Number((items[i].summary || '').match(UNMET)?.[1]) === k + 1);
    return hit
      ? { index: k + 1, status: 'not-satisfied', evidence: `${hit.location} — ${hit.title}` }
      : { index: k + 1, status: 'satisfied', evidence: '/code-review raised no unmet finding for it' };
  });
  return { findings, format, ac_results: acResults };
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
