#!/usr/bin/env node
/**
 * herd's merge gate: is a lane's PR ready to merge, merge it at a known head, and re-request a reviewer.
 * The gate is sdlc's merge readiness (pr-checks.js merge-ready); no human approval is needed unless --approver opts in.
 *
 * Usage (projects are the short names in the herd config):
 *   node herd-pr.js ready     --pr <project>#<n> [--approver <login>] [--after <project>#<n>]...
 *   node herd-pr.js merge     --pr <project>#<n> [--approver <login>] --sha <40-hex head> [--after <project>#<n>]...
 *   node herd-pr.js rerequest --pr <project>#<n> --user <login>
 *
 * ready prints { verdict, pr, base, head, target, checks: { state, approval?, ci, mergeable, update?, threads,
 *                changes_requested, after[], sdlc? }, reasons[] }
 *   target   = the newest PR commit that touches a path outside docs/code-reviews/ (a rename counts both names);
 *              with none, the oldest commit
 *   decisive = a reviewer's latest APPROVED, CHANGES_REQUESTED or DISMISSED review (COMMENTED never decides)
 *   approval = only with --approver: that login's (case-insensitive) decisive review is APPROVED on the target or a later
 *              PR commit (by position in the PR's commit list, not by time); review-record commits after the approval do
 *              not reset it. An --approver who authored the PR is blocked: GitHub refuses self-approval
 *   ci       = sdlc's bin/pr-checks.js check at the head with --settle 20, run from the project's checkout
 *              (a fresh push whose checks have not registered yet does not read as none), with GH_REPO = the project's repo
 *   mergeable = CONFLICTING or DIRTY → conflicts; BEHIND → need_rebase; UNKNOWN → GitHub is still computing
 *   update   = only when the project's update_paths is set and mergeable passed: { ok, paths[], behind_by } — a PR
 *              changing a path that matches one of its globs (* within a segment, ** across segments, a trailing / a
 *              folder) is need_rebase while its head is behind the base, even where GitHub does not require up-to-date
 *              branches (compare <base>...<head> behind_by)
 *   threads  = no review thread is unresolved (GraphQL reviewThreads)
 *   base     = the PR's baseRefName (post-merge CI is pinned on <project>:<base>@<merge_commit_sha>)
 *   changes_requested = { ok, by: [{ login, review_id, commit_id }] }, one entry per reviewer whose decisive review is
 *              CHANGES_REQUESTED, with that review's id and commit (a re-request does not clear it on GitHub, so
 *              review_id tells fix rounds apart)
 *   sdlc     = sdlc's bin/pr-checks.js merge-ready, run like ci and only when every check above passed:
 *              { ok, head, reasons[], gate2, merge_command } | null (the head moved while it judged: wait). Its reasons:
 *              mergeStateStatus UNKNOWN → wait; BEHIND → need_rebase; DIRTY → conflicts; any other status →
 *              "merge state is <status>" (a base with a merge queue reports BLOCKED: herd escalates, it does not enqueue);
 *              "required: …" → "sdlc required checks: …"; any other → "sdlc: <reason>" (Gate 2 missing, failed or stale,
 *              or a merge-phase script check failed). A head other than the PR's is wait
 *   verdict  = blocked — not open, draft, needs a rebase or has conflicts, unresolved threads, changes requested,
 *                        checks at the head failed, canceled or missing, a self-approving --approver, or sdlc's
 *                        merge readiness said no (someone must act)
 *              hold    — an --after PR is not merged yet
 *              wait    — an --approver's approval missing, dismissed or older than the target, checks pending,
 *                        mergeability unknown
 *              ready   — none of the above
 *              (blocked outranks hold, hold outranks wait)
 * merge re-runs ready, then PUTs …/pulls/<n>/merge with sha=<--sha> (the head merge-ready judged, as its merge_command
 *   pins it) and the project's merge_method.
 *   prints { result: merged | queued | refused, pr, base, sha, merge_commit_sha?, reason?, verdict? }
 *   409 → refused (head moved). 405 → GraphQL repository.mergeQueue(branch: <base>): non-null → gh pr merge --auto
 *   --match-head-commit → queued; null → refused with GitHub's message; an unreadable check → exit 2.
 *   Any other 4xx → refused with GitHub's message. merge_commit_sha is the commit main now has
 *   (gh pr view --json mergeCommit, else the PUT's sha).
 * rerequest POSTs …/requested_reviewers for --user, which keeps every other reviewer; prints { pr, reviewers: [login] }.
 *
 * gh calls are bounded by HERD_GH_TIMEOUT_MS (lib/common.js); pr-checks.js gets the same gh and timeout.
 *
 * Exit codes: 0 — a verdict or result; 2 — any error (gh failure, timeout or rate limit, pr-checks error, bad
 *             arguments), with { "error": "<reason>" } on stdout and never a ready verdict.
 */
'use strict';

const { spawnSync } = require('child_process');
const path = require('path');
const { sdlcRoot } = require('./lib/sdlc-root');
const { HerdError, parseArgs, loadConfig, project, ghRun, ghJson, ghApi, ghPages, ghGraphql, emit, cli, RATE_LIMITED } = require('./lib/common');

const REVIEW_DOC = /^docs\/code-reviews\//;
const CI = { passed: 'ok', pending: 'wait', failed: 'blocked', incomplete: 'blocked', none: 'blocked' };
const RANK = { ready: 0, wait: 1, hold: 2, blocked: 3 };
const DECISIVE = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED']);
const PR_FIELDS = 'number,state,isDraft,author,headRefOid,headRefName,baseRefName,mergeable,mergeStateStatus,mergeCommit,url';
const MERGE_QUEUE_QUERY = 'query($owner: String!, $repo: String!, $branch: String!) '
  + '{ repository(owner: $owner, name: $repo) { mergeQueue(branch: $branch) { id } } }';
const SETTLE_S = 20;
const THREAD_PAGES = 50;
const THREADS_QUERY = 'query($owner: String!, $repo: String!, $number: Int!, $after: String) { repository(owner: $owner, name: $repo) '
  + '{ pullRequest(number: $number) { reviewThreads(first: 100, after: $after) { nodes { isResolved } pageInfo { hasNextPage endCursor } } } } }';

function parseRef(ref, flag = '--pr') {
  const m = /^([A-Za-z0-9_.-]+)#(\d+)$/.exec(ref || '');
  if (!m) throw new HerdError(`${flag} must look like <project>#<n>, got "${ref ?? ''}"`);
  return { short: m[1], n: Number(m[2]), label: ref };
}

function config() {
  const c = loadConfig();
  if (!c.config) throw new HerdError(c.errors.join('; '));
  return c.config;
}

const prView = (repo, n, fields) => ghJson(['pr', 'view', String(n), '-R', repo, '--json', fields]);

const isReviewDoc = (name) => typeof name === 'string' && REVIEW_DOC.test(name);
const touchesCode = (files) => files.some((f) => !isReviewDoc(f.filename) || (f.previous_filename != null && !isReviewDoc(f.previous_filename)));

function targetOf(repo, commits) {
  for (let i = commits.length - 1; i >= 0; i--) {
    const { files } = ghApi(`repos/${repo}/commits/${commits[i].sha}`);
    if (!Array.isArray(files)) throw new HerdError(`commit ${commits[i].sha} returned no file list`);
    if (touchesCode(files)) return commits[i].sha;
  }
  return commits.length ? commits[0].sha : null;
}

// Each reviewer's latest decisive review, keyed by lower-cased login (GitHub logins are case-insensitive);
// the reviews endpoint lists oldest first.
function decisiveReviews(reviews) {
  const by = new Map();
  for (const r of reviews) if (r.user && r.user.login && DECISIVE.has(r.state)) by.set(r.user.login.toLowerCase(), r);
  return by;
}

function unresolvedThreads(repo, n) {
  const [owner, name] = repo.split('/');
  let unresolved = 0;
  let after = null;
  for (let page = 0; page < THREAD_PAGES; page++) {
    const data = ghGraphql(THREADS_QUERY, { owner, repo: name, number: n, ...(after ? { after } : {}) });
    const threads = data.repository && data.repository.pullRequest && data.repository.pullRequest.reviewThreads;
    if (!threads || !Array.isArray(threads.nodes)) throw new HerdError(`GitHub returned no review threads for ${repo}#${n}`);
    unresolved += threads.nodes.filter((t) => t.isResolved !== true).length;
    if (!threads.pageInfo || !threads.pageInfo.hasNextPage) return unresolved;
    after = threads.pageInfo.endCursor;
  }
  throw new HerdError(`more than ${THREAD_PAGES * 100} review threads on ${repo}#${n}`);
}

// sdlc's pr-checks.js <args> in the project's checkout; exit codes in okCodes return its JSON.
function prChecks(proj, args, what, okCodes, budgetMs) {
  const root = sdlcRoot();
  if (!root.root) throw new HerdError(`${what}: ${root.error}`);
  const timeout = Number(process.env.HERD_GH_TIMEOUT_MS) || 60000;
  // GH_REPO pins gh to the configured repo, whatever the checkout's remotes (a fork's origin) say.
  const env = { ...process.env, GH_REPO: proj.repo, SDLC_GH_TIMEOUT_MS: String(timeout) };
  if (process.env.HERD_GH) env.SDLC_GH = process.env.HERD_GH;
  const r = spawnSync(process.execPath, [path.join(root.root, 'bin', 'pr-checks.js'), ...args], {
    cwd: proj.checkout, encoding: 'utf8', timeout: budgetMs + 4 * timeout, killSignal: 'SIGKILL', env,
  });
  let out;
  try {
    out = JSON.parse(r.stdout);
  } catch {
    throw new HerdError(`${what} failed: ${(r.stderr || r.stdout || (r.signal ? 'timed out' : 'no output')).trim().split('\n')[0]}`);
  }
  if (!okCodes.includes(r.status) || !out || out.error) throw new HerdError(`${what} failed: ${(out && out.error) || `exit ${r.status}`}`);
  return out;
}

function ciState(proj, n, head) {
  const out = prChecks(proj, ['check', '--pr', String(n), '--head', head, '--settle', String(SETTLE_S)], 'checks', [0], SETTLE_S * 1000);
  if (!(out.state in CI)) throw new HerdError(`checks returned unknown state ${out.state}`);
  return out;
}

// sdlc's merge readiness: exit 0 ready, 1 not ready (both JSON), 2 an error. A push while it judged is null (wait).
function mergeReady(proj, n) {
  let out;
  try {
    out = prChecks(proj, ['merge-ready', '--pr', String(n)], 'merge-ready', [0, 1], (Number(process.env.SDLC_MERGE_STATE_WAIT_S) || 10) * 1000 + 300000);
  } catch (e) {
    if (e instanceof HerdError && /head moved/.test(e.message)) return null;
    throw e;
  }
  if (typeof out.ready !== 'boolean' || !Array.isArray(out.reasons)) throw new HerdError('merge-ready returned no ready or reasons');
  return out;
}

// Each merge-ready reason as herd routes it: [verdict, reason]. BEHIND and DIRTY read like herd's own mergeability.
function sdlcReason(reason) {
  const m = /^mergeStateStatus is (\S+?),? not CLEAN/.exec(reason);
  if (!m) return /^required: /.test(reason) ? ['blocked', `sdlc required checks: ${reason.slice(10)}`] : ['blocked', `sdlc: ${reason}`];
  if (m[1] === 'UNKNOWN') return ['wait', 'GitHub is still computing mergeability'];
  if (m[1] === 'BEHIND') return ['blocked', 'branch is not mergeable: need_rebase'];
  if (m[1] === 'DIRTY') return ['blocked', 'branch is not mergeable: conflicts'];
  return ['blocked', `merge state is ${m[1]}`];
}

function mergeability(pr) {
  if (pr.mergeable === 'CONFLICTING' || pr.mergeStateStatus === 'DIRTY') return ['blocked', 'branch is not mergeable: conflicts'];
  if (pr.mergeStateStatus === 'BEHIND') return ['blocked', 'branch is not mergeable: need_rebase'];
  if (pr.mergeable === 'UNKNOWN' || pr.mergeStateStatus === 'UNKNOWN') return ['wait', 'GitHub is still computing mergeability'];
  return null;
}

const FILES_CAP = 3000;   // pulls/<n>/files lists at most this many

// A glob over repo-relative paths: * stays within a segment, ** spans segments, a trailing / matches a folder.
function globRe(glob) {
  const g = glob.trim().replace(/^\.?\//, '');
  const body = (g.endsWith('/') ? `${g}**` : g)
    .split(/(\*\*\/?|\*)/)
    .map((t) => (t === '**' ? '.*' : t === '**/' ? '(?:.*/)?' : t === '*' ? '[^/]*' : t.replace(/[.+?^${}()|[\]\\]/g, '\\$&')))
    .join('');
  return new RegExp(`^${body}$`);
}

// update_paths: a PR touching one of these paths merges only on top of the current base.
function updateCheck(proj, n, pr) {
  const res = proj.update_paths.map(globRe);
  const files = ghPages(`repos/${proj.repo}/pulls/${n}/files?per_page=100`);
  if (files.length >= FILES_CAP) throw new HerdError(`${proj.short}#${n} changes ${files.length}+ files; GitHub lists at most ${FILES_CAP}, so update_paths cannot be checked`);
  const names = files.flatMap((f) => [f.filename, f.previous_filename]).filter((x) => typeof x === 'string');
  const paths = [...new Set(names.filter((f) => res.some((re) => re.test(f))))];
  if (!paths.length) return { ok: true, paths, behind_by: null };
  const cmp = ghApi(`repos/${proj.repo}/compare/${encodeURIComponent(pr.baseRefName)}...${pr.headRefOid}?per_page=1`);
  if (!Number.isInteger(cmp.behind_by)) throw new HerdError(`compare ${pr.baseRefName}...${pr.headRefOid} returned no behind_by`);
  return { ok: cmp.behind_by === 0, paths, behind_by: cmp.behind_by };
}

function ready(cfg, opts) {
  const ref = parseRef(opts.pr);
  const proj = project(cfg, ref.short);
  const reasons = [];
  let verdict = 'ready';
  const flag = (v, reason) => {
    reasons.push(reason);
    if (RANK[v] > RANK[verdict]) verdict = v;
  };

  const pr = prView(proj.repo, ref.n, PR_FIELDS);
  if (typeof pr.state !== 'string' || !/^[0-9a-f]{40}$/.test(pr.headRefOid || '') || typeof pr.baseRefName !== 'string' || !pr.baseRefName) {
    throw new HerdError(`gh pr view ${ref.label} returned no state, head or base`);
  }
  const checks = { state: { ok: pr.state === 'OPEN' && !pr.isDraft, state: pr.state, draft: Boolean(pr.isDraft) } };
  checks.after = (opts.after || []).map((a) => {
    const r = parseRef(a, '--after');
    const { state } = prView(project(cfg, r.short).repo, r.n, 'state');
    if (typeof state !== 'string') throw new HerdError(`gh pr view ${a} returned no state`);
    return { pr: a, state, ok: state === 'MERGED' };
  });
  for (const a of checks.after) if (!a.ok) flag('hold', `${a.pr} is ${a.state.toLowerCase()}, not merged`);
  if (!checks.state.ok) {
    flag('blocked', pr.state !== 'OPEN' ? `PR is ${pr.state.toLowerCase()}` : 'PR is a draft');
    return { verdict, pr: ref.label, base: pr.baseRefName, head: pr.headRefOid, target: null, checks, reasons };
  }

  const commits = ghPages(`repos/${proj.repo}/pulls/${ref.n}/commits`);
  if (!commits.length || commits[commits.length - 1].sha !== pr.headRefOid) {
    throw new HerdError(`the commit list of ${ref.label} does not end at its head ${pr.headRefOid} (GitHub lists at most 250 commits)`);
  }
  const target = targetOf(proj.repo, commits);
  const pos = new Map(commits.map((c, i) => [c.sha, i]));
  const decisive = decisiveReviews(ghPages(`repos/${proj.repo}/pulls/${ref.n}/reviews`));

  if (opts.approver) approval(opts.approver, pr, decisive, pos, target, checks, flag);

  const ci = ciState(proj, ref.n, pr.headRefOid);
  checks.ci = { ok: ci.state === 'passed', state: ci.state, failed_checks: ci.failed_checks || [] };
  if (ci.state !== 'passed') flag(CI[ci.state], `checks at the head are ${ci.state}`);

  const unmergeable = mergeability(pr);
  checks.mergeable = { ok: !unmergeable, mergeable: pr.mergeable || null, merge_state: pr.mergeStateStatus || null };
  if (unmergeable) flag(...unmergeable);
  else if (proj.update_paths && proj.update_paths.length) {
    checks.update = updateCheck(proj, ref.n, pr);
    if (!checks.update.ok) flag('blocked', 'branch is not mergeable: need_rebase');
  }

  const unresolved = unresolvedThreads(proj.repo, ref.n);
  checks.threads = { ok: unresolved === 0, unresolved };
  if (unresolved) flag('blocked', 'unresolved threads');

  const by = [...decisive.values()].filter((r) => r.state === 'CHANGES_REQUESTED')
    .map((r) => ({ login: r.user.login, review_id: r.id ?? null, commit_id: r.commit_id || null }));
  checks.changes_requested = { ok: by.length === 0, by };
  if (by.length) flag('blocked', `changes requested by ${by.map((b) => b.login).join(', ')}`);

  if (verdict === 'ready') {
    const s = mergeReady(proj, ref.n);
    checks.sdlc = s && { ok: s.ready, head: s.head || null, reasons: s.reasons, gate2: s.gate2 || null, merge_command: s.merge_command || null };
    if (!s || s.head !== pr.headRefOid) flag('wait', 'the head moved while sdlc judged it');
    else for (const r of s.reasons) flag(...sdlcReason(r));
    if (s && !s.ready && !s.reasons.length) flag('blocked', 'sdlc: merge-ready said not ready and gave no reason');
  }

  return { verdict, pr: ref.label, base: pr.baseRefName, head: pr.headRefOid, target, checks, reasons };
}

// The opt-in approval: --approver's decisive review approves the target or later. A PR author cannot approve it.
function approval(approver, pr, decisive, pos, target, checks, flag) {
  const author = pr.author && pr.author.login;
  const mine = decisive.get(approver.toLowerCase()) || null;
  const approved = Boolean(mine && mine.state === 'APPROVED');
  const ok = approved && pos.has(mine.commit_id) && pos.get(mine.commit_id) >= pos.get(target);
  checks.approval = {
    ok, approver, review_state: mine ? mine.state : null,
    commit: mine ? mine.commit_id || null : null, submitted_at: mine ? mine.submitted_at || null : null,
  };
  if (ok) return;
  if (typeof author === 'string' && author.toLowerCase() === approver.toLowerCase()) {
    flag('blocked', `approver ${approver} authored the PR and GitHub refuses self-approval; drop the run file's Approver`);
  } else if (mine && mine.state === 'DISMISSED') flag('wait', `${approver}'s approval was dismissed`);
  else if (!approved) flag('wait', `${approver} has not approved`);
  else if (!pos.has(mine.commit_id)) flag('wait', `${approver}'s approval is on a commit no longer in the PR (${String(mine.commit_id).slice(0, 8)})`);
  else flag('wait', `${approver}'s approval predates the target ${target.slice(0, 8)}`);
}

const message = (e) => (e.body && typeof e.body.message === 'string' ? e.body.message : e.message);

// Whether <base> has a merge queue (Repository.mergeQueue is null when it has none). A failed read throws.
function hasMergeQueue(repo, base) {
  const [owner, name] = repo.split('/');
  const data = ghGraphql(MERGE_QUEUE_QUERY, { owner, repo: name, branch: base });
  if (!data.repository) throw new HerdError(`GitHub returned no repository ${repo} for the merge-queue check`);
  return Boolean(data.repository.mergeQueue);
}

// The base branch has a merge queue: enqueue the PR pinned to --sha.
function enqueue(proj, n, sha, out) {
  const r = ghRun(['pr', 'merge', String(n), '-R', proj.repo, '--auto', '--match-head-commit', sha, `--${proj.merge_method}`]);
  if (r.status === 0) return { result: 'queued', ...out };
  if (RATE_LIMITED.test(r.stderr)) throw new HerdError(`${r.what} failed: ${r.stderr.split('\n')[0]}`);
  return { result: 'refused', ...out, reason: `GitHub refused the merge queue: ${r.stderr.split('\n')[0] || `exit ${r.status}`}` };
}

function merge(cfg, opts) {
  if (!/^[0-9a-f]{40}$/.test(opts.sha || '')) throw new HerdError('--sha must be the full 40-character head SHA');
  const r = ready(cfg, opts);
  const out = { pr: r.pr, base: r.base, sha: opts.sha };
  if (!r.checks.state.ok) return { result: 'refused', ...out, verdict: r.verdict, reason: r.reasons.join('; ') };
  const moved = r.head !== opts.sha || (r.checks.state.ok && r.checks.sdlc !== undefined && (!r.checks.sdlc || r.checks.sdlc.head !== opts.sha));
  if (moved) return { result: 'refused', ...out, verdict: r.verdict, reason: `head moved from --sha while it was judged (now ${r.head})` };
  if (r.verdict !== 'ready') return { result: 'refused', ...out, verdict: r.verdict, reason: r.reasons.join('; ') };
  const ref = parseRef(opts.pr);
  const proj = project(cfg, ref.short);
  let res;
  try {
    res = ghApi(`repos/${proj.repo}/pulls/${ref.n}/merge`, ['-X', 'PUT', '-f', `sha=${opts.sha}`, '-f', `merge_method=${proj.merge_method}`]);
  } catch (e) {
    if (e.rateLimited || !(e.status >= 400 && e.status < 500)) throw e;
    if (e.status === 409) return { result: 'refused', ...out, reason: 'head moved since --sha (HTTP 409)' };
    if (e.status === 405 && hasMergeQueue(proj.repo, r.base)) return enqueue(proj, ref.n, opts.sha, out);
    return { result: 'refused', ...out, reason: `GitHub refused the merge (HTTP ${e.status}): ${message(e)}` };
  }
  if (res.merged !== true) return { result: 'refused', ...out, reason: `GitHub did not merge: ${res.message || 'no reason given'}` };
  let oid = null;
  try {
    const mc = prView(proj.repo, ref.n, 'mergeCommit').mergeCommit;
    oid = mc && mc.oid;
  } catch (e) {
    if (!/^[0-9a-f]{40}$/.test(res.sha || '')) throw new HerdError(`merged, but the merge commit is unreadable: ${e.message}`);
  }
  if (!oid && !/^[0-9a-f]{40}$/.test(res.sha || '')) throw new HerdError('merged, but GitHub named no merge commit');
  return { result: 'merged', ...out, merge_commit_sha: oid || res.sha };
}

function rerequest(cfg, opts) {
  if (!opts.user) throw new HerdError('--user is required');
  const ref = parseRef(opts.pr);
  const proj = project(cfg, ref.short);
  const res = ghApi(`repos/${proj.repo}/pulls/${ref.n}/requested_reviewers`, ['-X', 'POST', '-f', `reviewers[]=${opts.user}`]);
  if (!Array.isArray(res.requested_reviewers)) throw new HerdError(`GitHub returned no requested reviewers for ${ref.label}`);
  return { pr: ref.label, reviewers: res.requested_reviewers.map((u) => u.login) };
}

cli(() => {
  const [command, ...rest] = process.argv.slice(2);
  const usage = 'usage: herd-pr.js ready|merge|rerequest --pr <project>#<n> …';
  if (command === 'ready') emit(ready(config(), parseArgs(rest, ['pr', 'approver', 'after'], { lists: ['after'] })));
  else if (command === 'merge') emit(merge(config(), parseArgs(rest, ['pr', 'approver', 'sha', 'after'], { lists: ['after'] })));
  else if (command === 'rerequest') emit(rerequest(config(), parseArgs(rest, ['pr', 'user'])));
  else throw new HerdError(usage);
});
