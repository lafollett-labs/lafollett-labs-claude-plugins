/**
 * Shared GitHub and git plumbing for the sdlc PR scripts (pr-body.js, pr-threads.js, pr-checks.js, review-file.js).
 *
 * gh is $SDLC_GH or `gh`; each call is killed after SDLC_GH_TIMEOUT_MS (default 60000). Every failure throws
 * GhError with a one-line reason; callers turn it into their { error } exit.
 *
 * Markers: sdlc writes machine-readable records into GitHub bodies as hidden HTML comments,
 *   <!-- sdlc:<kind> <json> -->
 * The JSON has <, > and & escaped as \u003c, \u003e and \u0026, so "-->" never appears inside it. Only a marker
 * written by an OWNER, MEMBER or COLLABORATOR (TRUSTED), or by the signed-in user, counts; a drive-by comment cannot forge a record.
 */
'use strict';

const { spawnSync } = require('child_process');

class GhError extends Error {}

const TRUSTED = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const SHA40 = /^[0-9a-f]{40}$/i;
const MARKER = /<!-- sdlc:([a-z0-9-]+) (\{[\s\S]*?\}) -->/g;

const ghBin = () => process.env.SDLC_GH || 'gh';
const ghTimeout = () => Number(process.env.SDLC_GH_TIMEOUT_MS) || 60000;
const firstLine = (s) => String(s || '').trim().split('\n')[0];

// One gh call → { status, stdout, stderr }; input goes to its stdin. A timeout or an unrunnable gh throws.
function gh(args, { input, cwd } = {}) {
  const what = `gh ${args.filter((a) => !String(a).startsWith('query=')).slice(0, 3).join(' ')}`;
  const r = spawnSync(ghBin(), args, {
    cwd, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: ghTimeout(), killSignal: 'SIGKILL',
  });
  if ((r.error && r.error.code === 'ETIMEDOUT') || r.signal) throw new GhError(`${what} timed out`);
  if (r.error) throw new GhError(`gh not runnable: ${r.error.message}`);
  return { what, status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function ghOk(args, opts) {
  const r = gh(args, opts);
  if (r.status !== 0) throw new GhError(`${r.what} failed: ${firstLine(r.stderr) || `exit ${r.status}`}`);
  return r.stdout;
}

// Every top-level JSON value in `text`: gh --paginate prints one value per page.
function jsonValues(text, what) {
  const values = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') {
      if (depth === 0) throw new GhError(`${what} returned non-JSON`);
      inStr = true;
    } else if (c === '{' || c === '[') {
      if (depth === 0) start = i;
      depth++;
    } else if (c === '}' || c === ']') {
      depth--;
      if (depth < 0) throw new GhError(`${what} returned non-JSON`);
      if (depth === 0) {
        try { values.push(JSON.parse(text.slice(start, i + 1))); } catch { throw new GhError(`${what} returned non-JSON`); }
      }
    } else if (depth === 0 && !/\s/.test(c)) {
      throw new GhError(`${what} returned non-JSON`);
    }
  }
  if (depth !== 0 || inStr) throw new GhError(`${what} returned truncated JSON`);
  if (!values.length) throw new GhError(`${what} returned no JSON`);
  return values;
}

const ghJson = (args, opts) => jsonValues(ghOk(args, opts), `gh ${args.slice(0, 3).join(' ')}`)[0];

// A paginated REST list, every page flattened.
function ghList(endpoint, opts) {
  const what = `gh api ${endpoint.split('?')[0]}`;
  const pages = jsonValues(ghOk(['api', '--paginate', endpoint], opts), what);
  if (!pages.every(Array.isArray)) throw new GhError(`${what} did not return a list`);
  return pages.flat();
}

// GraphQL: one data object per page. fields are gh -f/-F pairs.
function graphql(query, fields, opts) {
  const what = 'gh api graphql';
  const pages = jsonValues(ghOk(['api', 'graphql', ...fields, '-f', `query=${query}`], opts), what);
  for (const p of pages) {
    if (p.errors && p.errors.length) throw new GhError(`${what} failed: ${p.errors[0].message || 'GraphQL error'}`);
    if (!p.data) throw new GhError(`${what} returned no data`);
  }
  return pages.map((p) => p.data);
}

function prView(pr, fields, opts) {
  const v = ghJson(['pr', 'view', String(pr), '--json', fields], opts);
  if (!v || typeof v !== 'object') throw new GhError(`gh pr view ${pr} returned no object`);
  if (fields.includes('headRefOid') && !SHA40.test(v.headRefOid || '')) throw new GhError(`gh pr view ${pr} returned no head commit`);
  if (v.headRefOid) v.headRefOid = v.headRefOid.toLowerCase();
  return v;
}

const me = (opts) => firstLine(ghOk(['api', 'user', '--jq', '.login'], opts)) || null;

// owner/repo from a pull request URL.
function repoOf(url) {
  const m = /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/\d+/.exec(url || '');
  if (!m) throw new GhError(`cannot read owner/repo from PR url "${url || ''}"`);
  return `${m[1]}/${m[2]}`;
}

const oneLineQuery = (q) => q.replace(/\s+/g, ' ').trim();

const THREADS_QUERY = oneLineQuery(`query($owner: String!, $repo: String!, $number: Int!, $endCursor: String) {
  repository(owner: $owner, name: $repo) { pullRequest(number: $number) {
    reviewThreads(first: 100, after: $endCursor) { pageInfo { hasNextPage endCursor }
      nodes { id isResolved isOutdated path line
        comments(first: 50) { nodes { databaseId body author { login } authorAssociation } } } } } } }`);

// Every review thread on the PR: { id, resolved, outdated, path, line, comments: [{ id, author, association, body }] }.
// A comment sdlc acts on as its own: the signed-in user's, or a trusted author's (the records() rule).
const bySdlc = (c, me) => Boolean(c && (c.author === me || TRUSTED.has(c.association)));

function threads(pr, opts) {
  const pages = graphql(THREADS_QUERY, ['--paginate', '-F', 'owner={owner}', '-F', 'repo={repo}', '-F', `number=${pr}`], opts);
  return pages.flatMap((d) => {
    const rt = d.repository && d.repository.pullRequest && d.repository.pullRequest.reviewThreads;
    if (!rt) throw new GhError(`PR #${pr} not found by GraphQL`);
    return (rt.nodes || []).filter(Boolean).map((t) => ({
      id: t.id,
      resolved: Boolean(t.isResolved),
      outdated: Boolean(t.isOutdated),
      path: t.path || null,
      line: t.line ?? null,
      comments: ((t.comments && t.comments.nodes) || []).filter(Boolean)
        .map((c) => ({ id: c.databaseId ?? null, author: (c.author && c.author.login) || null, association: c.authorAssociation || null, body: c.body || '' })),
    }));
  });
}

const REPLY_MUTATION = oneLineQuery(`mutation($threadId: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $threadId, body: $body }) { comment { url } } }`);
const RESOLVE_MUTATION = oneLineQuery(`mutation($threadId: ID!) {
  resolveReviewThread(input: { threadId: $threadId }) { thread { isResolved } } }`);

function reply(threadId, body, opts) {
  graphql(REPLY_MUTATION, ['-f', `threadId=${threadId}`, '-f', `body=${body}`], opts);
}

function resolve(threadId, opts) {
  const [d] = graphql(RESOLVE_MUTATION, ['-f', `threadId=${threadId}`], opts);
  if (!(d.resolveReviewThread && d.resolveReviewThread.thread && d.resolveReviewThread.thread.isResolved)) {
    throw new GhError('thread was not resolved');
  }
}

// --- markers -------------------------------------------------------------------------

function marker(kind, obj) {
  const json = JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
  return `<!-- sdlc:${kind} ${json} -->`;
}

// Every marker in a body: [{ kind, data }]; one that does not parse is skipped.
function markers(body) {
  const out = [];
  for (const m of String(body || '').matchAll(MARKER)) {
    try { out.push({ kind: m[1], data: JSON.parse(m[2]) }); } catch { /* not ours */ }
  }
  return out;
}

// sdlc writes its marker after any free text, so the last one of a kind is the record; a quoted one before it is not.
const markerOf = (body, kind) => markers(body).filter((m) => m.kind === kind).at(-1)?.data ?? null;

// The PR's reviews carrying a `kind` marker from a trusted author (TRUSTED, or the signed-in user), oldest first:
// [{ ...data, review_id, url, commit_id, author, submitted_at }].
function records(pr, kind, opts) {
  const all = ghList(`repos/{owner}/{repo}/pulls/${pr}/reviews?per_page=100`, opts);
  let self;
  const isSelf = (login) => {
    if (self === undefined) { try { self = me(opts); } catch { self = null; } }
    return Boolean(login && self && login === self);
  };
  return all
    .filter((r) => r && (TRUSTED.has(r.author_association) || isSelf(r.user && r.user.login)))
    .map((r) => {
      const data = markerOf(r.body, kind);
      return data && { ...data, review_id: r.id, url: r.html_url || null, commit_id: r.commit_id || null,
        author: (r.user && r.user.login) || null, submitted_at: r.submitted_at || null };
    })
    .filter(Boolean);
}

// --- git -----------------------------------------------------------------------------

function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

const hasCommit = (sha, cwd) => git(['cat-file', '-e', `${sha}^{commit}`], cwd).status === 0;

// The git remote for a GitHub owner/repo (a fork checkout names it upstream), else origin.
function remoteFor(repo, cwd) {
  const want = String(repo || '').toLowerCase();
  for (const l of git(['remote', '-v'], cwd).stdout.split('\n')) {
    const m = /^(\S+)\s+(\S+)\s+\(fetch\)$/.exec(l);
    const r = m && /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(m[2]);
    if (r && r[1].toLowerCase() === want) return m[1];
  }
  return 'origin';
}

// Makes the PR head's objects local: fetches refs/pull/<N>/head when the commit is missing.
function ensureHead(pr, head, cwd, remote = 'origin') {
  if (hasCommit(head, cwd)) return;
  git(['fetch', '--quiet', remote, `+refs/pull/${pr}/head`], cwd);
  if (!hasCommit(head, cwd)) throw new GhError(`PR #${pr} head ${head.slice(0, 8)} is not in this clone and could not be fetched`);
}

const sameSha = (a, b) => Boolean(a && b) && a.length >= 7 && b.length >= 7
  && (a.toLowerCase().startsWith(b.toLowerCase()) || b.toLowerCase().startsWith(a.toLowerCase()));

// The same review target: the same SHA, or no difference outside docs/code-reviews/.
function sameCode(a, b, cwd) {
  if (sameSha(a, b)) return true;
  if (!/^[0-9a-f]{7,40}$/i.test(a || '') || !/^[0-9a-f]{7,40}$/i.test(b || '')) return false;
  return git(['diff', '--quiet', a, b, '--', '.', ':!docs/code-reviews/'], cwd).status === 0;
}

// The patch-id of x's own change: its raw diff (no textconv, full blob ids, binary included) from its merge-base with
// base, outside docs/code-reviews/, whitespace kept (--verbatim; a git without it fails, which is a difference).
function patchId(x, base, cwd) {
  const mb = git(['merge-base', x, base], cwd);
  if (mb.status !== 0) return null;
  // Raw bytes end to end: decoding a non-UTF-8 diff would make different edits hash alike.
  const diff = spawnSync('git', ['diff', '--no-color', '--no-textconv', '--no-ext-diff', '--full-index', '--binary', mb.stdout.trim(), x,
    '--', '.', ':!docs/code-reviews/'], { cwd, maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
  if (diff.status !== 0 || !diff.stdout || !diff.stdout.length) return null;
  const r = spawnSync('git', ['patch-id', '--verbatim'], { cwd, input: diff.stdout, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
  return r.status === 0 ? r.stdout.split(/\s/)[0] || null : null;
}

// The same change: the same code, or the same patch against base (a rebase or base merge that left the change alone).
function sameChange(a, b, base, cwd) {
  if (sameCode(a, b, cwd)) return true;
  if (!base || !/^[0-9a-f]{7,40}$/i.test(a || '') || !/^[0-9a-f]{7,40}$/i.test(b || '')) return false;
  const pa = patchId(a, base, cwd);
  return Boolean(pa) && pa === patchId(b, base, cwd);
}

// The file at a commit, or null when it is not there.
function showFile(sha, file, cwd) {
  const r = git(['show', `${sha}:${file}`], cwd);
  return r.status === 0 ? r.stdout : null;
}

const blobId = (ref, file, cwd) => {
  const r = git(['rev-parse', '--verify', '--quiet', `${ref}:${file}`], cwd);
  return r.status === 0 ? r.stdout.trim() : null;
};

module.exports = {
  GhError, TRUSTED, SHA40, gh, ghOk, ghJson, ghList, graphql, prView, me, repoOf, threads, bySdlc, reply, resolve,
  marker, markers, markerOf, records, git, hasCommit, remoteFor, ensureHead, sameSha, sameCode, sameChange, showFile, blobId, firstLine,
};
