#!/usr/bin/env node
/**
 * Review findings as pull-request review threads, the way Copilot's arrive, plus the round records sdlc keeps on
 * the PR. Run inside a checkout of the PR's repository; gh resolves {owner}/{repo} from it.
 *
 * Usage:
 *   node pr-threads.js sync    --pr <N> --head <sha> --source review [--advisory resolve|open] [--ledger <path>]  < round.json
 *   node pr-threads.js records --pr <N> --kind review-round|gate2
 *   node pr-threads.js override --pr <N>                                                                     < override.json
 *
 * sync (review) stdin: the round review-file.js render takes, plus n (the round number). Posts ONE review, event
 *   COMMENT at --head (which must be the PR head), whose body is the round summary (round, verdict, gate status,
 *   in-scope counts, advisory list, findings off the diff) ending in the round record marker
 *   <!-- sdlc:review-round {record} -->. Each in-scope finding on a RIGHT-side diff line (gh's pulls/N/files patches)
 *   becomes an inline comment: severity, id, title, description, recommendation and <!-- sdlc:finding {source, key} -->,
 *   key = convergence.js's ledger fingerprint. Then, for this source's unresolved threads the signed-in user or a
 *   trusted author (OWNER, MEMBER, COLLABORATOR) started:
 *     key still among the round's findings          → kept open, never re-posted
 *     key RESOLVED + verified in --ledger round n    → reply "Fixed in <sha7>." and resolveReviewThread
 *     key in --ledger's declined list                → reply "Declined: not reachable in normal use (<reason>)." and resolve
 *     otherwise (absent but unverified)              → one reply asking for verification; the thread stays open (once the
 *                                                      round LOCKs, one more asking the author to check it and resolve it)
 *   A finding whose earlier thread was resolved is posted again (LOW/INFO under --advisory resolve are not).
 *   --advisory resolve (default): each new LOW/INFO thread gets copilot-review's advisory reply and is resolved;
 *   open leaves it for the author. At most INLINE_MAX findings become threads; the rest are listed in the summary. A
 *   summary over BODY_LIMIT characters lists its findings without recommendations (the record drops them too), then
 *   lists as many as fit; the record is always posted, or nothing is. A 422 on an inline line re-posts the review with
 *   every finding in the summary; any other failure is reported, never retried (the review may have been stored).
 *   Prints { review_id, url, posted: [key], in_body: [key], kept: [thread], resolved: [thread], declined: [thread], unverified: [thread],
 *            advisory_resolved: [thread], failed: [{ thread, error }] }.
 * records prints { records: [...] }: each review carrying a <kind> marker from an OWNER, MEMBER, COLLABORATOR or the signed-in user,
 *   oldest first, the marker's data plus { review_id, url, commit_id, author, submitted_at }.
 *
 * override stdin: { round, reviewer, reason, findings: [{ id, title }] }. Posts the PR's newest record of that round
 *   again as a summary-only COMMENT review at the PR head, with gate_status "OVERRIDDEN — <reason>" and
 *   overridden: { reviewer, reason, findings }, then replies "Overridden by @<reviewer>: <reason>." on each overridden
 *   finding's open thread and resolves it. Refuses a round with no record, an already overridden or partial round,
 *   and an id that is not one of the round's in-scope findings. Prints { review_id, url, gate_status, resolved, failed }.
 *
 * Exported for pr-checks.js gate2: syncThreads(opts, payload), the source-neutral core.
 * gh is $SDLC_GH or `gh`. Exit codes: 0 success; 2 any error, { error } on stdout.
 */
'use strict';

const fs = require('fs');
const lib = require('./lib/github');
const { identity } = require('../skills/review/bin/convergence.js');
const reviewFile = require('../skills/review/bin/review-file.js');

class ThreadsError extends Error {}

const EMOJI = { CRITICAL: '🔴', HIGH: '🟠', MEDIUM: '🟡', LOW: '🟢', INFO: 'ℹ️' };
const ADVISORY = new Set(['LOW', 'INFO']);
const SOURCES = ['review', 'gate2'];
const REC_LIMIT = 500;
const BODY_LIMIT = 60000;   // GitHub refuses a review body over 65,536 characters
const INLINE_MAX = 100;
const oneLine = (s) => String(s ?? '').replace(/\s*\r?\n\s*/g, ' ').trim();
const short = (sha) => String(sha).slice(0, 8);

// RIGHT-side lines GitHub accepts a comment on, per file, from the PR's patches.
function diffLines(pr) {
  const files = lib.ghList(`repos/{owner}/{repo}/pulls/${pr}/files?per_page=100`);
  const lines = new Map();
  for (const f of files) {
    const set = new Set();
    let right = 0;
    for (const l of String(f.patch || '').split('\n')) {
      const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
      if (h) { right = Number(h[1]); continue; }
      if (!right || l.startsWith('\\')) continue;
      if (l.startsWith('-')) continue;
      set.add(right);
      right++;
    }
    lines.set(f.filename, set);
  }
  return lines;
}

function anchor(location) {
  const m = /^(.+?):(\d+)(?:[-–]\d+)?$/.exec(String(location || '').trim());
  return m ? { path: m[1], line: Number(m[2]) } : null;
}

// --- the source-neutral core -------------------------------------------------------------
// payload: { kind, record, heading, round, findings: [{ key, severity, location, comment, line, resolveOnAbsence }],
//            verified: Set<key> }

function postReview(pr, head, body, comments) {
  const r = lib.gh(['api', '--method', 'POST', `repos/{owner}/{repo}/pulls/${pr}/reviews`, '--input', '-'],
    { input: JSON.stringify({ commit_id: head, event: 'COMMENT', body, comments }) });
  if (r.status !== 0) {
    return { ok: false, status: r.status, unprocessable: /HTTP 422|Unprocessable/i.test(r.stderr),
      tooLong: /too long|maximum is \d+ characters/i.test(`${r.stderr}\n${r.stdout}`), error: lib.firstLine(r.stderr) || `exit ${r.status}` };
  }
  let v;
  try { v = JSON.parse(r.stdout); } catch { throw new ThreadsError('gh api pulls/reviews returned non-JSON'); }
  return { ok: true, id: v.id ?? null, url: v.html_url || null };
}

const compactRecord = (r) => (r && Array.isArray(r.in_scope_findings)
  ? { ...r, in_scope_findings: r.in_scope_findings.map(({ recommendation, ...f }) => f) } : r);

// Full first; over BODY_LIMIT, the compact lines and record; still over, as many listed findings as fit.
function summaryBody(payload, placed, tally) {
  const off = placed.filter((p) => !p.inline);
  const build = (compact, keep) => {
    const parts = [payload.heading];
    parts.push(`**Threads:** ${tally.posted} opened · ${tally.resolved} resolved as fixed · ${tally.declined ? `${tally.declined} declined · ` : ''}${tally.unverified} awaiting a verified fix · ${tally.kept} still open`);
    if (off.length) {
      const lines = off.slice(0, keep).map((p) => `- ${compact ? p.f.short || p.f.line : p.f.line}`);
      if (keep < off.length) lines.push(`- … and ${off.length - keep} more, each in this round's record`);
      parts.push(`**Findings without a thread** (off the diff, or past ${INLINE_MAX} threads):\n\n${lines.join('\n')}`);
    }
    parts.push(lib.marker(payload.kind, compact ? compactRecord(payload.record) : payload.record));
    return parts.join('\n\n');
  };
  let body = build(false, off.length);
  if (body.length <= BODY_LIMIT) return body;
  let keep = off.length;
  body = build(true, keep);
  while (body.length > BODY_LIMIT && keep > 0) { keep = Math.floor(keep / 2); body = build(true, keep); }
  if (body.length > BODY_LIMIT) throw new ThreadsError(`the round's record alone needs ${body.length} characters; a review body takes ${BODY_LIMIT}`);
  return body;
}

// GitHub moves the PR head a moment after a push: re-read it every 2 s for up to SDLC_PUSH_WAIT_S (default 20) s.
function settledHead(pr, head) {
  const wait = Number(process.env.SDLC_PUSH_WAIT_S ?? 20) * 1000;
  const start = Date.now();
  let view = lib.prView(pr, 'headRefOid,url');
  while (!lib.sameSha(view.headRefOid, head) && Date.now() - start < wait) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
    view = lib.prView(pr, 'headRefOid,url');
  }
  return view;
}

function syncThreads(opts, payload) {
  const view = settledHead(opts.pr, opts.head);
  if (!lib.sameSha(view.headRefOid, opts.head)) {
    throw new ThreadsError(`--head ${short(opts.head)} is not the PR head (${short(view.headRefOid)}); push first`);
  }
  const head = view.headRefOid;
  const me = lib.me();
  const source = payload.source;
  const locked = /^(LOCKED|OVERRIDDEN)/.test((payload.record && payload.record.gate_status) || '');
  const mine = (ts) => ts.filter((t) => lib.bySdlc(t.comments[0], me))
    .map((t) => ({ t, m: lib.markerOf(t.comments[0].body, 'finding') }))
    .filter(({ m }) => m && m.source === source && m.key);
  const before = mine(lib.threads(opts.pr));
  const byKey = new Map(payload.findings.map((f) => [f.key, f]));
  const out = { review_id: null, url: null, posted: [], in_body: [], kept: [], resolved: [], declined: [], unverified: [], advisory_resolved: [], failed: [] };
  const act = (thread, fn) => { try { fn(); return true; } catch (e) { out.failed.push({ thread, error: e.message }); return false; } };

  const threaded = new Set();
  for (const { t, m } of before) {
    const f = byKey.get(m.key);
    if (t.resolved) {
      if (f && !(ADVISORY.has(f.severity) && opts.advisory === 'resolve')) continue;   // reopened: posted again below
      if (f) threaded.add(m.key);
      continue;
    }
    if (f) { threaded.add(m.key); out.kept.push(t.id); continue; }
    const why = payload.declined && payload.declined.get(m.key);
    if (why !== undefined) {
      if (act(t.id, () => lib.reply(t.id, `Declined: not reachable in normal use (${why}).`)) && act(t.id, () => lib.resolve(t.id))) out.declined.push(t.id);
      continue;
    }
    const fixed = payload.verified.has(m.key) || m.resolveOnAbsence === true;
    if (fixed) {
      if (act(t.id, () => lib.reply(t.id, `Fixed in ${short(head)}.`)) && act(t.id, () => lib.resolve(t.id))) out.resolved.push(t.id);
    } else {
      out.unverified.push(t.id);
      const asked = t.comments.slice(1).some((c) => {
        const u = lib.bySdlc(c, me) ? lib.markerOf(c.body, 'unverified') : null;
        return u && (!locked || u.locked === true);
      });
      const ask = locked
        ? `Gate 1 locked at ${short(head)} without a round verifying this fix. Check it, then resolve this thread (or reply why it stays open). `
        : `Not reported in round ${payload.round}, but no round has verified the fix yet; the next round re-checks it. `;
      if (!asked) act(t.id, () => lib.reply(t.id, ask + lib.marker('unverified', { round: payload.round, locked })));
    }
  }

  const fresh = payload.findings.filter((f) => !threaded.has(f.key));
  const lines = fresh.length ? diffLines(opts.pr) : new Map();
  let threads = 0;
  let placed = fresh.map((f) => {
    const a = anchor(f.location);
    const onDiff = Boolean(a && lines.get(a.path) && lines.get(a.path).has(a.line));
    return { f, a, inline: onDiff && ++threads <= INLINE_MAX };
  });
  const comments = (list) => list.filter((p) => p.inline).map((p) => ({ path: p.a.path, line: p.a.line, side: 'RIGHT', body: p.f.comment }));
  const tally = () => ({ posted: placed.filter((p) => p.inline).length, resolved: out.resolved.length, declined: out.declined.length,
    unverified: out.unverified.length, kept: out.kept.length });
  let posted = postReview(opts.pr, head, summaryBody(payload, placed, tally()), comments(placed));
  if (!posted.ok && posted.unprocessable && !posted.tooLong && placed.some((p) => p.inline)) {   // a line GitHub refuses; any other failure may have posted
    placed = placed.map((p) => ({ ...p, inline: false }));
    posted = postReview(opts.pr, head, summaryBody(payload, placed, tally()), []);
  }
  if (!posted.ok) throw new ThreadsError(`gh api pulls/reviews failed: ${posted.error}`);
  out.review_id = posted.id;
  out.url = posted.url;
  out.posted = placed.filter((p) => p.inline).map((p) => p.f.key);
  out.in_body = placed.filter((p) => !p.inline).map((p) => p.f.key);

  const advisory = new Set(placed.filter((p) => p.inline && ADVISORY.has(p.f.severity)).map((p) => p.f.key));
  if (opts.advisory === 'resolve' && advisory.size) {
    for (const { t, m } of mine(lib.threads(opts.pr))) {
      if (t.resolved || !advisory.has(m.key)) continue;
      const f = byKey.get(m.key);
      const reason = 'advisory, listed in the PR description';
      if (act(t.id, () => lib.reply(t.id, `Leaving as is (${f.severity}, below the fix threshold): ${reason}.`))
          && act(t.id, () => lib.resolve(t.id))) out.advisory_resolved.push(t.id);
    }
  }
  return out;
}

// --- review rounds -----------------------------------------------------------------------

const AC_LINE = /^#(\d+)\s+(.*)$/;

function reviewRecord(round, n, v, ids) {
  const clip = (s) => { const t = oneLine(s); return t.length > REC_LIMIT ? `${t.slice(0, REC_LIMIT - 1)}…` : t; };
  return {
    v: 1,
    n,
    verdict: v.verdict,
    gate_status: oneLine(round.gate_status),
    reviewed_sha: round.head_sha,
    engineer_reviewer: round.reviewer || null,
    sdlc_version: reviewFile.SDLC_VERSION,
    counts: v.counts,
    in_scope_findings: ids.map((f) => ({ id: f.id, key: identity(f, f.id).fingerprint, severity: f.severity, title: oneLine(f.title),
      location: oneLine(f.location), domains: f.domains || [], recommendation: clip(f.recommendation) })),
    advisory: ids.filter((f) => ADVISORY.has(f.severity)).map((f) => ({ id: f.id, severity: f.severity, title: oneLine(f.title), location: oneLine(f.location) })),
    ac_results: Array.isArray(round.ac_results) ? round.ac_results.map((a) => {
      const m = AC_LINE.exec(oneLine(a.ac));
      return { n: m ? Number(m[1]) : null, text: m ? m[2] : oneLine(a.ac), verdict: a.verdict, evidence: oneLine(a.evidence) };
    }) : null,
    ac_skip_reason: round.ac_results ? null : round.ac_skip_reason || null,
  };
}

function reviewPayload(round, ledger) {
  const n = Number(round.n);
  if (!Number.isInteger(n) || n < 1) throw new ThreadsError('round.n must be the round number');
  if (!Array.isArray(round.findings)) throw new ThreadsError('round.findings must be an array');
  if (!/^[0-9a-f]{7,40}$/i.test(round.head_sha || '')) throw new ThreadsError('round.head_sha must be a commit SHA');
  const v = reviewFile.verdict(round.findings);
  const ids = reviewFile.numbered(round.findings);
  const verified = new Set();
  const declined = new Map();
  if (ledger) {
    const r = (ledger.rounds || []).find((x) => x.round === n);
    for (const f of (r && r.findings) || []) if (f.status === 'RESOLVED' && f.verified === true) verified.add(f.fingerprint);
    const target = (r && r.target) ?? ledger.target;   // a decline on another branch of the ticket never resolves this one's thread
    for (const d of Array.isArray(ledger.declined) ? ledger.declined : []) if (d && d.fingerprint && (d.target ?? ledger.target) === target) declined.set(d.fingerprint, oneLine(d.reason));
  }
  const counts = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'].map((s) => `${EMOJI[s]} ${v.counts.in[s]}`).join(' · ');
  const advisory = ids.filter((f) => ADVISORY.has(f.severity))
    .map((f) => `- [${f.severity}] ${f.id}: ${oneLine(f.title)} — \`${oneLine(f.location)}\``);
  const heading = [
    `### sdlc:review round ${n}: ${v.verdict}`,
    '',
    '| | |',
    '| - | - |',
    `| **Gate 1** | ${oneLine(round.gate_status).replace(/\|/g, '\\|')} |`,
    `| **Reviewed SHA** | \`${round.head_sha}\` |`,
    `| **In scope** | ${counts} |`,
    ...(round.summary ? ['', oneLine(round.summary)] : []),
    ...(advisory.length ? ['', '**Advisory findings (LOW/INFO — non-gating):**', '', ...advisory] : []),
  ].join('\n');
  const findings = ids.map((f) => {
    const key = identity(f, f.id).fingerprint;
    const title = `${EMOJI[f.severity]} [${f.severity}] ${f.id}: ${oneLine(f.title)}`;
    return {
      key,
      severity: f.severity,
      location: f.location,
      line: `**[${f.severity}] ${f.id}: ${oneLine(f.title)}** — \`${oneLine(f.location)}\` — ${oneLine(f.recommendation)}`,
      short: `**[${f.severity}] ${f.id}: ${oneLine(f.title)}** — \`${oneLine(f.location)}\``,
      comment: [`**${title}**`, '', String(f.description || '').trim(), '', `**Recommendation:** ${String(f.recommendation || '').trim()}`,
        '', lib.marker('finding', { source: 'review', key, round: n })].join('\n'),
    };
  });
  return { source: 'review', kind: 'review-round', round: n, record: reviewRecord(round, n, v, ids), heading, findings, verified, declined };
}

// --- override -----------------------------------------------------------------------------

const RECORD_META = ['review_id', 'url', 'commit_id', 'author', 'submitted_at'];

function override(opts) {
  let o;
  try { o = JSON.parse(fs.readFileSync(0, 'utf8')); } catch (e) { throw new ThreadsError(`stdin is not valid JSON: ${e.message}`); }
  const reason = oneLine(o && o.reason);
  if (!Number.isInteger(o && o.round) || !reason || !Array.isArray(o.findings)) {
    throw new ThreadsError('override stdin needs round, reason and findings');
  }
  const rec = lib.records(opts.pr, 'review-round').filter((r) => r.n === o.round).at(-1);
  if (!rec) throw new ThreadsError(`PR #${opts.pr} has no record of round ${o.round}`);
  if (/^OVERRIDDEN/.test(rec.gate_status || '')) throw new ThreadsError(`round ${o.round} is already overridden`);
  if (/^OPEN — not a branch review/.test(rec.gate_status || '')) throw new ThreadsError(`round ${o.round} is not a branch review`);
  const ids = new Set((rec.in_scope_findings || []).map((f) => f.id));
  const bad = o.findings.filter((f) => !ids.has(f && f.id)).map((f) => f && f.id);
  if (bad.length) throw new ThreadsError(`not in-scope findings of round ${o.round}: ${bad.join(', ')}`);
  const record = Object.fromEntries(Object.entries(rec).filter(([k]) => !RECORD_META.includes(k)));
  record.gate_status = `OVERRIDDEN — ${reason}`;
  record.overridden = { reviewer: oneLine(o.reviewer), reason, findings: o.findings.map((f) => ({ id: f.id, title: oneLine(f.title) })) };
  const head = lib.prView(opts.pr, 'headRefOid,url').headRefOid;
  const body = [
    `### sdlc:review round ${o.round}: overridden`,
    `**Gate 1:** ${record.gate_status} (by @${record.overridden.reviewer})`,
    record.overridden.findings.length ? `**Overridden findings:**\n\n${record.overridden.findings.map((f) => `- ${f.id}: ${f.title}`).join('\n')}` : null,
    lib.marker('review-round', record),
  ].filter(Boolean).join('\n\n');
  const posted = postReview(opts.pr, head, body, []);
  if (!posted.ok) throw new ThreadsError(`gh api pulls/reviews failed: ${posted.error}`);
  // An override is a decision, like an advisory: each overridden finding's thread gets the reason and is resolved.
  const keys = new Set((rec.in_scope_findings || []).filter((f) => o.findings.some((x) => x.id === f.id) && f.key).map((f) => f.key));
  const resolved = [];
  const failed = [];
  if (keys.size) {
    const me = lib.me();
    for (const t of lib.threads(opts.pr)) {
      const first = t.comments[0];
      const m = lib.bySdlc(first, me) ? lib.markerOf(first.body, 'finding') : null;
      if (t.resolved || !m || m.source !== 'review' || !keys.has(m.key)) continue;
      try {
        lib.reply(t.id, `Overridden by @${record.overridden.reviewer}: ${reason}.`);
        lib.resolve(t.id);
        resolved.push(t.id);
      } catch (e) { failed.push({ thread: t.id, error: e.message }); }
    }
  }
  return { review_id: posted.id, url: posted.url, gate_status: record.gate_status, resolved, failed };
}

// --- cli ---------------------------------------------------------------------------------

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i];
    if (!['--pr', '--head', '--source', '--advisory', '--ledger', '--kind'].includes(flag)) throw new ThreadsError(`unknown option '${flag}'`);
    if (rest[i + 1] === undefined) throw new ThreadsError(`missing value for ${flag}`);
    opts[flag.slice(2)] = rest[i + 1];
  }
  if (!/^[1-9]\d*$/.test(opts.pr || '')) throw new ThreadsError('--pr must be a positive integer');
  return { cmd, opts };
}

function sync(opts) {
  if (!SOURCES.includes(opts.source)) throw new ThreadsError(`--source must be ${SOURCES.join(' | ')}`);
  if (opts.source !== 'review') throw new ThreadsError('gate2 threads are posted by pr-checks.js gate2 --post');
  if (!/^[0-9a-f]{7,40}$/i.test(opts.head || '')) throw new ThreadsError('--head must be a commit SHA');
  opts.advisory = opts.advisory || 'resolve';
  if (!['resolve', 'open'].includes(opts.advisory)) throw new ThreadsError('--advisory must be resolve | open');
  let round;
  try { round = JSON.parse(fs.readFileSync(0, 'utf8')); } catch (e) { throw new ThreadsError(`stdin is not valid JSON: ${e.message}`); }
  let ledger = null;
  if (opts.ledger && fs.existsSync(opts.ledger)) {
    try { ledger = JSON.parse(fs.readFileSync(opts.ledger, 'utf8')); } catch (e) { throw new ThreadsError(`ledger is not valid JSON: ${e.message}`); }
  }
  return syncThreads(opts, reviewPayload(round, ledger));
}

function main() {
  try {
    const { cmd, opts } = parseArgs(process.argv.slice(2));
    let out;
    if (cmd === 'sync') out = sync(opts);
    else if (cmd === 'override') out = override(opts);
    else if (cmd === 'records') {
      if (!['review-round', 'gate2'].includes(opts.kind)) throw new ThreadsError('--kind must be review-round | gate2');
      out = { records: lib.records(opts.pr, opts.kind) };
    } else throw new ThreadsError(`unknown command '${cmd || ''}'; expected sync | records | override`);
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  } catch (e) {
    const message = e instanceof ThreadsError || e instanceof lib.GhError || e instanceof reviewFile.CliError ? e.message
      : `unexpected failure: ${e.message}`;
    process.stderr.write(`pr-threads: ${message}\n`);
    process.stdout.write(`${JSON.stringify({ error: message })}\n`);
    process.exit(2);
  }
}

module.exports = { syncThreads, diffLines, anchor, ADVISORY, ThreadsError };

if (require.main === module) main();
