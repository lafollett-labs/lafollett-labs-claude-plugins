#!/usr/bin/env node
/**
 * The pull-request body sdlc owns: renders it, opens a PR with it, updates it from GitHub, and parses its criteria.
 *
 * Usage (run inside the repository's checkout):
 *   node pr-body.js render   [--root <dir>]                                          < vars.json
 *   node pr-body.js create   --base <b> --head <branch> [--draft] [--reviewers <csv>] [--root <dir>]  < vars.json
 *   node pr-body.js update   --pr <N> [--root <dir>]                                 < vars.json
 *   node pr-body.js criteria                                                          < body.md
 *
 * vars.json (every key optional; title is required by create):
 *   { title, summary: [string], criteria: [{ n, text, status, evidence?, deferred_to? }],
 *     review: { round, verdict, url } | null, advisory: [{ severity, id, title, location }], notes: [string],
 *     test_plan: string | null, issue: number | null, code: string | null, no_criteria: boolean }
 *   status: satisfied | deferred | not-satisfied | not-verifiable | open. evidence: a string or a list; its path:line
 *   citations become the line's evidence. deferred_to: "#<issue>" or a story code (LT-03).
 *
 * Criterion lines (sdlc's format; Gate 2 parses them):
 *   - [x] AC-<n> — <text> — evidence: <path:line>[, <path:line>]
 *   - [ ] AC-<n> — <text> — deferred to <#issue | CODE>
 *   - [ ] AC-<n> — <text>[ — not satisfied: … | — not verifiable: …]       (open: Gate 2 fails it)
 *
 * Regions: sdlc writes only between its markers, <!-- sdlc:NAME --> … <!-- /sdlc:NAME -->, for NAME in
 * summary, criteria, review, test-plan, closes. Every other byte of a body is left as it is.
 *   render   the project's PR template (.github/pull_request_template.md, or pull_request_template.md / docs/ at the
 *            root, any case) with the regions filled; with none, sdlc's own template. Prints { body }.
 *   create   renders the body and runs gh pr create with it on stdin (no file), --assignee @me, --draft, --reviewer.
 *            When gh refuses a reviewer, re-runs without --reviewer and adds each with gh pr edit --add-reviewer.
 *            Prints { url, number, draft, reviewers_failed: [{ login, error }] }.
 *   update   reads the live body (gh pr view <N> --json number,url,headRefOid,body), rewrites the regions whose vars
 *            key is present (summary; criteria; review + advisory; test_plan; issue → closes, which also reads the
 *            criteria and code; a call without code reads a deferral to the story code as a deferral elsewhere), and re-pins this repository's blob links: a link at another commit moves to the PR head when
 *            the file's blob is identical there (git rev-parse <old>:<path> == <head>:<path>); the rest stay for Gate 2
 *            to fail. Writes the body back with gh pr edit <N> --body-file - only when it changed.
 *            A region with no markers: an owned heading's section is replaced by the marked region (heading kept); a
 *            lone "Closes #N" line becomes the closes region; else the region is appended before the footer.
 *            Prints { pr, head, changed, repinned: [{ path, from }], stale: [{ path, ref, reason }] }.
 *   criteria prints { criteria: [{ n, ticked, text, evidence: [{ path, line, end, url }], deferred_to, ok, problem }] }.
 *
 * Closes #<issue> is written only when every criterion is ticked with evidence or deferred; with no criteria, only when
 * vars.no_criteria is true (the ticket states none). A criterion deferred to the PR's own issue or story code (vars.code)
 * writes Refs #<issue> instead: the story continues in a later PR. Gate 1 never settles such a deferral, so it reaches this
 * script only from criteria a caller builds itself or a live body it wrote. A section the template owns by heading runs to the next heading of
 * any level, so its sub-sections stay; a lone "Closes #N" or "Closes #<issue>" placeholder line is the closes region.
 * gh is $SDLC_GH or `gh`. Exit codes: 0 success; 2 any error, { error } on stdout.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const lib = require('./lib/github');

class BodyError extends Error {}

const FOOTER = '🤖 Generated with [Claude Code](https://claude.com/claude-code)';
const GENERIC_TEST_PLAN = '- [ ] Verify the changes locally and in the deployed environment';
const REGIONS = ['summary', 'criteria', 'review', 'test-plan', 'closes'];
const HEADINGS = { summary: 'Summary', criteria: 'Acceptance Criteria', review: 'Code Reviews', 'test-plan': 'Test Plan' };
// A cited path: dotfiles and dot-dirs (.github/…), paths with a / or an extension, or a capitalised bare name (Makefile).
const PATHISH = '[A-Za-z0-9_.][A-Za-z0-9_./-]*';
const CITATION = new RegExp(`(?<![A-Za-z0-9_./-])(${PATHISH}):(\\d+)(?:-(\\d+))?`, 'g');
const isPath = (p) => (p.startsWith('.') ? /[A-Za-z0-9_]/.test(p) : /[/.]/.test(p) || /^[A-Z]/.test(p));
const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const DEFER_TARGET = /^(#[1-9]\d*|[A-Z][A-Z0-9]+-\d+)$/;
const CRITERION = /^\s*[-*] \[( |x|X)\] AC-(\d+) — (.*)$/;
const TEMPLATES = ['.github/pull_request_template.md', 'pull_request_template.md', 'docs/pull_request_template.md'];
const SEP = ' — ';
// A lone closing line, real or a template placeholder ("Closes #<issue>"): the closes region's home.
const CLOSES_LINE = /^\s*(close[sd]?|fix(e[sd])?|resolve[sd]?):? #(\d+|<[^>]*>|\{[^}]*\}|N)\s*$/i;
// The body a reader sees: HTML comments dropped, sdlc's own region markers kept.
const visible = (body) => String(body).replace(/<!--(?!\s*\/?sdlc:)[\s\S]*?-->/g, '');

const oneLine = (s) => String(s ?? '').replace(/\s*\r?\n\s*/g, ' ').trim();
const open = (name) => `<!-- sdlc:${name} -->`;
const close = (name) => `<!-- /sdlc:${name} -->`;

// --- criteria lines ----------------------------------------------------------------------

function citations(text) {
  return [...oneLine(text).matchAll(CITATION)].filter((m) => isPath(m[1])).map((m) => `${m[1]}:${m[2]}${m[3] ? `-${m[3]}` : ''}`);
}

function criterionLine(c) {
  const head = `AC-${c.n}${SEP}${oneLine(c.text)}`;
  const evidence = Array.isArray(c.evidence) ? c.evidence.join(', ') : oneLine(c.evidence);
  if (c.status === 'satisfied') {
    const cites = citations(evidence);
    return cites.length ? `- [x] ${head}${SEP}evidence: ${cites.join(', ')}` : `- [ ] ${head}${SEP}not verifiable: ${evidence || 'no path:line evidence'}`;
  }
  if (c.status === 'deferred') {
    const to = oneLine(c.deferred_to);
    return DEFER_TARGET.test(to) ? `- [ ] ${head}${SEP}deferred to ${to}`
      : `- [ ] ${head}${SEP}not verifiable: deferred to "${to}", not an issue or story code`;
  }
  if (c.status === 'not-satisfied') return `- [ ] ${head}${SEP}not satisfied: ${evidence || 'no evidence'}`;
  if (c.status === 'not-verifiable') return `- [ ] ${head}${SEP}not verifiable: ${evidence || 'no evidence'}`;
  return `- [ ] ${head}`;
}

// One cited path:line, as plain text, a code span, or a [path:line](blob url) link.
function parseCite(raw) {
  const s = raw.trim();
  const link = /^\[([^\]]+)\]\((https:\/\/[^)\s]+)\)$/.exec(s);
  const text = (link ? link[1] : s).replace(/^`|`$/g, '');
  const m = new RegExp(`^(${PATHISH}):(\\d+)(?:-(\\d+))?$`).exec(text);
  return m && isPath(m[1]) ? { path: m[1], line: Number(m[2]), end: m[3] ? Number(m[3]) : null, url: link ? link[2] : null } : null;
}

function parseCriteria(body) {
  const out = [];
  for (const raw of String(body || '').split(/\r?\n/)) {
    const m = CRITERION.exec(raw);
    if (!m) continue;
    const ticked = m[1] !== ' ';
    const rest = m[3].trim();
    const c = { n: Number(m[2]), ticked, text: rest, evidence: [], deferred_to: null, ok: false, problem: null };
    if (ticked) {
      const at = rest.lastIndexOf(`${SEP}evidence: `);
      if (at === -1) {
        c.problem = 'ticked without "— evidence: <path:line>"';
      } else {
        c.text = rest.slice(0, at);
        const parts = rest.slice(at + SEP.length + 'evidence: '.length).split(/,\s*/);
        c.evidence = parts.map(parseCite);
        if (c.evidence.some((e) => e === null) || !c.evidence.length) {
          c.evidence = c.evidence.filter(Boolean);
          c.problem = 'evidence must be path:line citations';
        } else {
          c.ok = true;
        }
      }
    } else {
      const d = new RegExp(`^(.*)${SEP}deferred to (\\S+)\\s*$`).exec(rest);
      if (d && DEFER_TARGET.test(d[2])) {
        c.text = d[1];
        c.deferred_to = d[2];
        c.ok = true;
      } else {
        c.problem = 'neither ticked with evidence nor deferred to an issue or story code';
      }
    }
    out.push(c);
  }
  return out;
}

// --- regions ------------------------------------------------------------------------------

function regionText(name, vars, criteriaForCloses) {
  switch (name) {
    case 'summary': return (vars.summary || []).map((b) => `- ${oneLine(b)}`).join('\n');
    case 'criteria': return (vars.criteria || []).map(criterionLine).join('\n');
    case 'review': {
      const r = vars.review;
      const line = r && r.round ? `Local sdlc:review (round ${r.round}): ${oneLine(r.verdict)}${r.url ? ` — see [round ${r.round} summary](${r.url})` : ''}`
        : 'No local code reviews performed';
      const adv = (vars.advisory || []).map((f) => `- [${f.severity}] ${f.id}: ${oneLine(f.title)} — \`${oneLine(f.location)}\``);
      return adv.length ? `${line}\n\n**Advisory findings (LOW/INFO — non-gating, for the reviewer):**\n\n${adv.join('\n')}` : line;
    }
    case 'test-plan': return (vars.test_plan && String(vars.test_plan).trim()) || GENERIC_TEST_PLAN;
    case 'closes': {
      if (!vars.issue) return '';
      const all = criteriaForCloses;
      if (!all.length) return vars.no_criteria === true ? `Closes #${vars.issue}` : '';
      if (!all.every((c) => c.ok)) return '';
      const own = [`#${vars.issue}`, vars.code].filter(Boolean);
      return all.some((c) => own.includes(c.deferred_to)) ? `Refs #${vars.issue}` : `Closes #${vars.issue}`;
    }
    default: throw new BodyError(`unknown region ${name}`);
  }
}

const block = (name, text) => [open(name), ...(text ? text.split('\n') : []), close(name)];

// Writes one region into lines (an array), per the rules in the header.
function placeRegion(lines, name, text) {
  const start = lines.findIndex((l) => l.trim() === open(name));
  const end = start === -1 ? -1 : lines.findIndex((l, i) => i > start && l.trim() === close(name));
  if (start !== -1 && end !== -1) {
    lines.splice(start, end - start + 1, ...block(name, text));
    return lines;
  }
  if (name === 'closes') {
    const at = lines.findIndex((l) => CLOSES_LINE.test(l));
    if (at !== -1) {
      lines.splice(at, 1, ...block(name, text));
      return lines;
    }
  } else {
    const heading = new RegExp(`^(#{1,6})\\s+${HEADINGS[name]}\\s*$`, 'i');
    const h = lines.findIndex((l) => heading.test(l));
    if (h !== -1) {
      // The section runs to the next heading of any level, so a sub-section (### Risk) is never part of it.
      let stop = lines.findIndex((l, i) => i > h && (/^#{1,6}\s/.test(l)
        || REGIONS.some((r) => l.trim() === open(r)) || l.trim() === FOOTER || CLOSES_LINE.test(l)));
      if (stop === -1) stop = lines.length;
      const tail = stop < lines.length ? [''] : [];
      lines.splice(h + 1, stop - h - 1, '', ...block(name, text), ...tail);
      return lines;
    }
  }
  let at = lines.findIndex((l) => l.trim() === FOOTER);
  if (at === -1) {
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
    at = lines.length;
  }
  const add = name === 'closes' ? [...block(name, text), ''] : [`## ${HEADINGS[name]}`, '', ...block(name, text), ''];
  if (at > 0 && lines[at - 1].trim() !== '') add.unshift('');
  lines.splice(at, 0, ...add);
  return lines;
}

function wanted(vars) {
  const names = [];
  if ('summary' in vars) names.push('summary');
  if ('criteria' in vars && (vars.criteria || []).length) names.push('criteria');
  if ('review' in vars || 'advisory' in vars) names.push('review');
  if ('test_plan' in vars) names.push('test-plan');
  if ('issue' in vars) names.push('closes');
  return names;
}

// Fills the regions vars names into body text; criteria for the Closes line come from vars, else the body.
function fill(body, vars, names) {
  const lines = body.split('\n');
  const crlf = lines.length > 1 && lines.slice(0, -1).every((l) => l.endsWith('\r'));
  const plain = crlf ? lines.map((l) => l.replace(/\r$/, '')) : lines;
  const known = (vars.criteria || []).length || names.includes('criteria')
    ? parseCriteria((vars.criteria || []).map(criterionLine).join('\n')) : parseCriteria(visible(body));
  for (const name of names) placeRegion(plain, name, regionText(name, vars, known));
  return crlf ? plain.join('\r\n') : plain.join('\n');
}

function ownTemplate(vars) {
  const notes = (vars.notes || []).map((b) => `- ${oneLine(b)}`);
  const parts = ['## Summary', '', open('summary'), close('summary'), ''];
  if ((vars.criteria || []).length) parts.push('## Acceptance Criteria', '', open('criteria'), close('criteria'), '');
  parts.push('## Code Reviews', '', open('review'), close('review'), '');
  if (notes.length) parts.push('## Notes', '', ...notes, '');
  parts.push('## Test Plan', '', open('test-plan'), close('test-plan'), '');
  if (vars.issue) parts.push(open('closes'), close('closes'), '');
  parts.push(FOOTER, '');
  return parts.join('\n');
}

function projectTemplate(root) {
  for (const rel of TEMPLATES) {
    const dir = path.join(root, path.dirname(rel));
    let names;
    try { names = fs.readdirSync(dir); } catch { continue; }
    const hit = names.find((n) => n.toLowerCase() === path.basename(rel));
    if (hit) return fs.readFileSync(path.join(dir, hit), 'utf8');
  }
  return null;
}

function render(vars, root) {
  const tpl = projectTemplate(root);
  const tplLines = tpl === null ? [] : tpl.split(/\r?\n/);
  const hasCriteria = (vars.criteria || []).length || tplLines.some((l) => new RegExp(`^#{1,6}\\s+${HEADINGS.criteria}\\s*$`, 'i').test(l) || l.trim() === open('criteria'));
  const hasCloses = vars.issue || tplLines.some((l) => CLOSES_LINE.test(l));   // a template's placeholder section is filled, or emptied
  const all = ['summary', ...(hasCriteria ? ['criteria'] : []), 'review', 'test-plan', ...(hasCloses ? ['closes'] : [])];
  if (tpl === null) return fill(ownTemplate(vars), vars, all);
  let body = fill(tpl, vars, all);
  if (!body.includes(FOOTER)) body = `${body.replace(/\s+$/, '')}\n\n${FOOTER}\n`;
  return body;
}

// --- blob links ---------------------------------------------------------------------------

function repin(body, repo, head, root) {
  const re = new RegExp(`https://github\\.com/${repo.replace(/[.]/g, '\\.')}/blob/([^/\\s)]+)/([^\\s)#?]+)`, 'g');
  const repinned = [];
  const stale = [];
  const links = [...visible(body).matchAll(re)].filter((m) => !lib.sameSha(m[1], head));
  if (!links.length) return { body, repinned, stale };
  if (!lib.hasCommit(head, root)) return { body, repinned, stale: links.map((m) => ({ path: m[2], ref: m[1], reason: 'PR head not in this clone' })) };
  const comments = [...body.matchAll(/<!--(?!\s*\/?sdlc:)[\s\S]*?-->/g)].map((m) => [m.index, m.index + m[0].length]);
  const out = body.replace(re, (whole, ref, file, at) => {
    if (lib.sameSha(ref, head) || comments.some(([a, b]) => at >= a && at < b)) return whole;
    const p = decode(file);
    const before = lib.blobId(ref, p, root);
    const after = lib.blobId(head, p, root);
    if (before && after && before === after) {
      repinned.push({ path: p, from: ref });
      return whole.replace(`/blob/${ref}/`, `/blob/${head}/`);
    }
    stale.push({ path: p, ref, reason: !before ? `${ref} is not readable here` : !after ? 'gone at the head' : 'changed at the head' });
    return whole;
  });
  return { body: out, repinned, stale };
}

// --- commands -----------------------------------------------------------------------------

const PR_URL = /https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/(\d+)/;
const REVIEWER_REFUSED = /reviewer|not a collaborator|could not resolve to a user|not found/i;

function create(opts, vars) {
  const title = oneLine(vars.title);
  if (!title) throw new BodyError('create needs vars.title');
  if (!opts.base || !opts.head) throw new BodyError('create needs --base and --head');
  const reviewers = (opts.reviewers || '').split(',').map((s) => s.trim()).filter(Boolean);
  const body = render(vars, opts.root);
  const args = ['pr', 'create', '--base', opts.base, '--head', opts.head, '--title', title, '--body-file', '-', '--assignee', '@me'];
  if (opts.draft) args.push('--draft');
  let r = lib.gh(reviewers.length ? [...args, '--reviewer', reviewers.join(',')] : args, { input: body });
  let url = (PR_URL.exec(r.stdout) || [])[0] || null;
  let add = [];
  if (url && r.status !== 0) add = reviewers;                      // the PR is open; the reviewer step failed
  else if (!url && reviewers.length && REVIEWER_REFUSED.test(r.stderr)) {
    r = lib.gh(args, { input: body });
    url = (PR_URL.exec(r.stdout) || [])[0] || null;
    add = reviewers;
  }
  if (!url) throw new BodyError(`gh pr create failed: ${lib.firstLine(r.stderr) || `exit ${r.status}`}`);
  const number = Number(PR_URL.exec(url)[1]);
  const failed = [];
  for (const login of add) {
    const e = lib.gh(['pr', 'edit', String(number), '--add-reviewer', login]);
    if (e.status !== 0) failed.push({ login, error: lib.firstLine(e.stderr) || `exit ${e.status}` });
  }
  return { url, number, draft: Boolean(opts.draft), reviewers_failed: failed };
}

function update(opts, vars) {
  if (!/^[1-9]\d*$/.test(opts.pr || '')) throw new BodyError('update needs --pr <N>');
  const view = lib.prView(opts.pr, 'number,url,headRefOid,body');
  const live = view.body || '';
  const filled = fill(live, vars, wanted(vars));
  const { body, repinned, stale } = repin(filled, lib.repoOf(view.url), view.headRefOid, opts.root);
  const changed = body !== live;
  if (changed) lib.ghOk(['pr', 'edit', String(view.number || opts.pr), '--body-file', '-'], { input: body });
  return { pr: Number(view.number || opts.pr), head: view.headRefOid, changed, repinned, stale };
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    if (flag === '--draft') { opts.draft = true; continue; }
    if (!['--root', '--base', '--head', '--reviewers', '--pr'].includes(flag)) throw new BodyError(`unknown option '${flag}'`);
    if (rest[i + 1] === undefined) throw new BodyError(`missing value for ${flag}`);
    opts[flag.slice(2)] = rest[++i];
  }
  if (!opts.root) {
    const top = lib.git(['rev-parse', '--show-toplevel']);
    opts.root = top.status === 0 ? top.stdout.trim() : process.cwd();
  }
  return { cmd, opts };
}

function readVars() {
  const text = fs.readFileSync(0, 'utf8');
  let v;
  try { v = JSON.parse(text); } catch (e) { throw new BodyError(`stdin is not valid JSON: ${e.message}`); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new BodyError('stdin must be a JSON object');
  return v;
}

function main() {
  try {
    const { cmd, opts } = parseArgs(process.argv.slice(2));
    let out;
    if (cmd === 'render') out = { body: render(readVars(), opts.root) };
    else if (cmd === 'create') out = create(opts, readVars());
    else if (cmd === 'update') out = update(opts, readVars());
    else if (cmd === 'criteria') out = { criteria: parseCriteria(fs.readFileSync(0, 'utf8')) };
    else throw new BodyError(`unknown command '${cmd || ''}'; expected render | create | update | criteria`);
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  } catch (e) {
    const message = e instanceof BodyError || e instanceof lib.GhError ? e.message : `unexpected failure: ${e.message}`;
    process.stderr.write(`pr-body: ${message}\n`);
    process.stdout.write(`${JSON.stringify({ error: message })}\n`);
    process.exit(2);
  }
}

module.exports = { parseCriteria, criterionLine, citations, visible, FOOTER };

if (require.main === module) main();
