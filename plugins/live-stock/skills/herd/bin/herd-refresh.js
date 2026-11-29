#!/usr/bin/env node
/**
 * Refresh plugins in every Claude Code session herdr runs: one marketplace update (the plugin cache is shared), then
 * /reload-plugins in each session, this one last.
 *
 * Usage:
 *   node herd-refresh.js run  [--marketplace <name>]
 *   node herd-refresh.js self --pane <id> --marketplace <name> [--update]
 *
 * marketplace defaults to the one this script was installed from (~/.claude/plugins/cache/<name>/live-stock/...).
 * run   lists herdr's claude agents. Each one but this pane ($HERDR_PANE_ID) that is idle or done, with an empty prompt
 *       line (the last visible line starting with ❯), gets `/plugin marketplace update <name>` (only until one
 *       succeeds) and then `/reload-plugins`. An update is confirmed by the marketplace's lastUpdated in
 *       known_marketplaces.json changing; a reload by a new `❯ /reload-plugins` line in the pane with "Reloaded:" below
 *       it, before the next submitted line. A busy pane or one holding draft text is skipped, never typed into.
 *       Status and draft are checked again right before every send. An unconfirmed update may still be running, so no
 *       later pane (or the self run) starts another.
 *       This pane gets a detached `self` run: it waits for this session to settle, then sends the update when no
 *       other pane made or started it, and /reload-plugins.
 *       After an unconfirmed update no pane reloads, that pane and the self run included (it would load the old plugins).
 *       Prints { marketplace, updated_in, panes: [{ pane, name, update, reload, reason? }],
 *                self: { pane, update, status: "pending" } | { pane, status: "skipped", reason } | null }
 *       update ∈ ok | failed | not-needed | skipped; reload ∈ ok | failed | skipped.
 * self  waits for the pane to settle, then sends as run does. Prints { pane, status: ok | failed, reason? }; a failure
 *       also posts a herdr notification.
 * Env:  HERD_KNOWN_MARKETPLACES (~/.claude/plugins/known_marketplaces.json), HERD_REFRESH_VERIFY_MS (60000), HERD_REFRESH_POLL_MS (1000), HERD_REFRESH_WAIT_MS (3600000),
 *       HERD_REFRESH_SPAWN (1; 0 skips the self run), HERD_HERDR_TIMEOUT_MS (120000).
 * Exit codes: 0 — ran (per-pane failures are in the result); 2 — { error }, or self's { status: "failed", reason }.
 */
'use strict';

const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { HerdError, parseArgs, emit, cli } = require('./lib/common');

const MARKETPLACE = /^[A-Za-z0-9._-]{1,100}$/;
const READY = new Set(['idle', 'done']);
const num = (name, dflt) => Number(process.env[name]) || dflt;
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function herdrRaw(args, timeout = num('HERD_HERDR_TIMEOUT_MS', 120000)) {
  const r = spawnSync('herdr', args, {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout, killSignal: 'SIGKILL',
  });
  if (r.error) throw new HerdError(`herdr not runnable: ${r.error.message}`);
  return r;
}

function herdrJson(args) {
  const r = herdrRaw(args);
  if (r.status !== 0) throw new HerdError(`herdr ${args.slice(0, 2).join(' ')} failed: ${(r.stderr || '').trim().split('\n')[0]}`);
  try {
    return JSON.parse(r.stdout).result;
  } catch {
    throw new HerdError(`herdr ${args.slice(0, 2).join(' ')} returned non-JSON`);
  }
}

const read = (pane, source, lines) => {
  const r = herdrRaw(['agent', 'read', pane, '--source', source, '--lines', String(lines)]);
  return r.status === 0 ? r.stdout : '';
};

// The last visible ❯ line is Claude Code's prompt; anything typed after it is someone's draft.
function hasDraft(pane) {
  const prompts = read(pane, 'visible', 14).split('\n').filter((l) => l.trimStart().startsWith('❯'));
  if (!prompts.length) return true;
  return prompts[prompts.length - 1].trimStart().slice(1).replace(/\s/g, '') !== '';
}

const status = (pane) => {
  try {
    return herdrJson(['agent', 'get', pane]).agent.agent_status;
  } catch {
    return 'unknown';
  }
};
// Lines above the input box: before the last ❯ line, minus the box's top border (a ─ rule, maybe labeled) and blanks,
// so neither the border nor the footer's clock counts as output.
const history = (lines) => {
  let box = -1;
  lines.forEach((l, i) => { if (l.trim().startsWith('❯')) box = i; });
  const h = lines.slice(0, Math.max(box, 0));
  while (h.length && (h[h.length - 1].trim() === '' || h[h.length - 1].trim().startsWith('─'))) h.pop();
  return h;
};

// The lines after the send: everything past the first place the history's final lines (as one block) reappear —
// the first, since a new reload prints the same lines as the old one. A block that scrolled away entirely leaves the
// whole read as new.
function newLines(before, after) {
  const k = Math.min(5, before.length);
  if (!k) return after;
  const block = before.slice(-k).join('\n');
  for (let i = 0; i + k <= after.length; i++) {
    if (after.slice(i, i + k).join('\n') === block) return after.slice(i + k);
  }
  return after;
}

// The marketplace's lastUpdated stamp: Claude Code rewrites it on every successful update.
function stamp(marketplace) {
  const file = process.env.HERD_KNOWN_MARKETPLACES || path.join(os.homedir(), '.claude', 'plugins', 'known_marketplaces.json');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))[marketplace]?.lastUpdated ?? null;
  } catch {
    return null;
  }
}

// Typed only into an idle or done pane with an empty prompt, checked right before each send.
// confirmed() reads what changed since the send. → ok | busy | draft | unconfirmed.
// A stalled or timed-out prompt may still have landed, so the confirmation is polled either way.
function send(pane, text, confirmed) {
  const s = status(pane);
  if (!READY.has(s)) return 'busy';
  if (hasDraft(pane)) return 'draft';
  const before = { history: history(read(pane, 'recent-unwrapped', 200).split('\n')), stamp: confirmed.stamp?.() };
  herdrRaw(['agent', 'prompt', pane, text, '--wait', '--timeout', String(num('HERD_REFRESH_VERIFY_MS', 60000))]);
  const deadline = Date.now() + num('HERD_REFRESH_VERIFY_MS', 60000);
  for (;;) {
    if (confirmed(pane, before)) return 'ok';
    if (Date.now() >= deadline) return 'unconfirmed';
    sleep(num('HERD_REFRESH_POLL_MS', 1000));
  }
}

// An update is confirmed by its stamp changing, never by the screen.
const updated = (marketplace) => {
  const c = (_pane, before) => { const now = stamp(marketplace); return now !== null && now !== before.stamp; };
  c.stamp = () => stamp(marketplace);
  return c;
};

// A reload is confirmed by a new `❯ /reload-plugins` line with `Reloaded:` below it, before the next submitted line.
const reloaded = (pane, before) => {
  const fresh = newLines(before.history, read(pane, 'recent-unwrapped', 200).split('\n'));
  const at = fresh.findIndex((l) => l.trim() === '❯ /reload-plugins');
  if (at < 0) return false;
  const next = fresh.findIndex((l, i) => i > at && l.trim().startsWith('❯'));
  return fresh.slice(at + 1, next < 0 ? undefined : next).some((l) => /Reloaded:/.test(l));
};

function defaultMarketplace() {
  const parts = path.resolve(__dirname).split(path.sep);
  const i = parts.lastIndexOf('cache');
  return i >= 0 && parts[i - 1] === 'plugins' && parts[i + 2] === 'live-stock' ? parts[i + 1] : null;
}

function marketplaceOf(opts) {
  const m = opts.marketplace ?? defaultMarketplace();
  if (!m) throw new HerdError('--marketplace is required outside an installed plugin');
  if (!MARKETPLACE.test(m)) throw new HerdError(`--marketplace must match ${MARKETPLACE}, got "${m}"`);
  return m;
}

function run(opts) {
  const marketplace = marketplaceOf(opts);
  const self = process.env.HERDR_PANE_ID || null;
  const agents = (herdrJson(['agent', 'list']).agents || []).filter((a) => a.agent === 'claude' && a.pane_id);
  const panes = [];
  let updatedIn = null;
  let updateRunning = false;   // an unconfirmed update may still be running: never start a second one
  for (const a of agents) {
    if (a.pane_id === self) continue;
    const row = { pane: a.pane_id, name: a.name ?? null, update: 'skipped', reload: 'skipped' };
    panes.push(row);
    if (!updatedIn && !updateRunning) {
      const u = send(a.pane_id, `/plugin marketplace update ${marketplace}`, updated(marketplace));
      if (u === 'busy' || u === 'draft') { row.reason = u === 'busy' ? 'busy' : 'draft in prompt'; continue; }
      row.update = u === 'ok' ? 'ok' : 'failed';
      if (u !== 'ok') { updateRunning = true; row.reason = 'no confirmation in the pane'; continue; }
      updatedIn = a.pane_id;
    } else if (updatedIn) row.update = 'not-needed';
    else { row.reason = 'marketplace update unconfirmed'; continue; }   // a reload now would load the old plugins
    const r = send(a.pane_id, '/reload-plugins', reloaded);
    row.reload = r === 'ok' ? 'ok' : r === 'unconfirmed' ? 'failed' : 'skipped';
    if (row.reload === 'failed') row.reason = 'no confirmation in the pane';
    else if (r === 'busy' || r === 'draft') row.reason = r === 'busy' ? 'busy' : 'draft in prompt';
  }
  let selfRun = null;
  if (updateRunning) selfRun = { pane: self, status: 'skipped', reason: 'marketplace update unconfirmed' };
  else if (self && agents.some((a) => a.pane_id === self)) {
    const update = !updatedIn && !updateRunning;
    selfRun = { pane: self, update, status: 'pending' };
    if (process.env.HERD_REFRESH_SPAWN !== '0') {
      const args = [__filename, 'self', '--pane', self, '--marketplace', marketplace, ...(update ? ['--update'] : [])];
      spawn(process.execPath, args, { detached: true, stdio: 'ignore' }).unref();
    }
  }
  emit({ marketplace, updated_in: updatedIn, panes, self: selfRun });
}

// Waits for this session's turn to end, then sends as run does; the pane itself shows the reload's output.
function self(opts) {
  if (!opts.pane) throw new HerdError('--pane is required');
  const marketplace = marketplaceOf(opts);
  const out = { pane: opts.pane, status: 'failed' };
  try {
    const waitMs = num('HERD_REFRESH_WAIT_MS', 3600000);
    const w = herdrRaw(['agent', 'wait', opts.pane, '--timeout', String(waitMs)], waitMs + 30000);
    if (w.status !== 0) out.reason = 'the session never settled';
    else {
      const u = opts.update ? send(opts.pane, `/plugin marketplace update ${marketplace}`, updated(marketplace)) : 'ok';
      const r = u === 'ok' ? send(opts.pane, '/reload-plugins', reloaded) : u;
      if (r === 'ok') out.status = 'ok';
      else out.reason = { busy: 'busy', draft: 'draft in prompt', unconfirmed: 'no confirmation in the pane' }[r];
    }
  } catch (e) {
    out.reason = e.message;
  }
  // Detached with no stdout: a failure is shown as a herdr notification, or nowhere.
  if (out.status !== 'ok') {
    herdrRaw(['notification', 'show', `herd refresh: ${opts.pane} not reloaded`, '--body', out.reason, '--sound', 'request']);
  }
  emit(out, out.status === 'ok' ? 0 : 2);
}

const COMMANDS = {
  run: { run, opts: ['marketplace'], booleans: [] },
  self: { run: self, opts: ['pane', 'marketplace', 'update'], booleans: ['update'] },
};

cli(() => {
  const [command, ...rest] = process.argv.slice(2);
  const c = COMMANDS[command];
  if (!c) throw new HerdError(`unknown command "${command ?? ''}" (expected run | self)`);
  c.run(parseArgs(rest, c.opts, { booleans: c.booleans }));
});
