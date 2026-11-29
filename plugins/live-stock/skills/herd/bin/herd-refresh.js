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
 *       succeeds) and then `/reload-plugins`; each is confirmed when the newest submitted ❯ line is that command and
 *       "Updated" / "Reloaded:" follows it. A busy pane or one holding draft text is skipped, never typed into.
 *       Status and draft are checked again right before every send. An unconfirmed update may still be running, so no
 *       later pane (or the self run) starts another.
 *       This pane gets a detached `self` run: it waits for this session to settle, then sends the update when no
 *       other pane made or started it, and /reload-plugins; its result lands in the result file.
 *       After an unconfirmed update no pane reloads (it would load the old plugins), the self run included.
 *       Prints { marketplace, updated_in, panes: [{ pane, name, update, reload, reason? }],
 *                self: { pane, update, status: "pending", result_file } | { pane, status: "skipped", reason } | null,
 *                previous_self: the last self run's result file | null }
 *       update ∈ ok | failed | not-needed | skipped; reload ∈ ok | failed | skipped.
 * self  waits for the pane to settle, then sends as run does. Writes and prints { pane, status: ok | failed, reason? }.
 * Env:  HERD_REFRESH_VERIFY_MS (60000), HERD_REFRESH_POLL_MS (1000), HERD_REFRESH_WAIT_MS (3600000),
 *       HERD_REFRESH_RESULT (~/.claude/herd/refresh-self.json), HERD_REFRESH_SPAWN (1; 0 skips the self run and its
 *       file), HERD_HERDR_TIMEOUT_MS (120000).
 * Exit codes: 0 — ran (per-pane failures are in the result); 2 — { error }, or self's { status: "failed", reason }.
 */
'use strict';

const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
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
const submitted = (lines, text) => lines.filter((l) => l.trim() === `❯ ${text}`).length;

// Typed only into an idle or done pane with an empty prompt, checked right before each send. Confirmed when a new
// submitted line equal to the command is the newest one (the last ❯ line is the input box) and done follows it.
// → ok | busy | draft | unconfirmed. A stalled or timed-out prompt may still have landed, so the pane is read either way.
function send(pane, text, done) {
  const s = status(pane);
  if (!READY.has(s)) return 'busy';
  if (hasDraft(pane)) return 'draft';
  const before = submitted(read(pane, 'recent-unwrapped', 200).split('\n'), text);
  herdrRaw(['agent', 'prompt', pane, text, '--wait', '--timeout', String(num('HERD_REFRESH_VERIFY_MS', 60000))]);
  const deadline = Date.now() + num('HERD_REFRESH_VERIFY_MS', 60000);
  for (;;) {
    const lines = read(pane, 'recent-unwrapped', 200).split('\n');
    const prompts = lines.map((l, i) => [l.trim(), i]).filter(([l]) => l.startsWith('❯'));
    const last = prompts.length > 1 ? prompts[prompts.length - 2] : null;
    if (submitted(lines, text) > before && last && last[0] === `❯ ${text}` && lines.slice(last[1] + 1).some((l) => done.test(l))) return 'ok';
    if (Date.now() >= deadline) return 'unconfirmed';
    sleep(num('HERD_REFRESH_POLL_MS', 1000));
  }
}

const resultFile = () => process.env.HERD_REFRESH_RESULT || path.join(os.homedir(), '.claude', 'herd', 'refresh-self.json');
const UPDATED = /Updated \d+ marketplace/;
const RELOADED = /Reloaded:/;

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
      const u = send(a.pane_id, `/plugin marketplace update ${marketplace}`, UPDATED);
      if (u === 'busy' || u === 'draft') { row.reason = u === 'busy' ? 'busy' : 'draft in prompt'; continue; }
      row.update = u === 'ok' ? 'ok' : 'failed';
      if (u === 'ok') updatedIn = a.pane_id; else updateRunning = true;
    } else if (updatedIn) row.update = 'not-needed';
    else { row.reason = 'marketplace update unconfirmed'; continue; }   // a reload now would load the old plugins
    const r = send(a.pane_id, '/reload-plugins', RELOADED);
    row.reload = r === 'ok' ? 'ok' : r === 'unconfirmed' ? 'failed' : 'skipped';
    if (row.update === 'failed' || row.reload === 'failed') row.reason = 'no confirmation in the pane';
    else if (r === 'busy' || r === 'draft') row.reason = r === 'busy' ? 'busy' : 'draft in prompt';
  }
  let previousSelf = null;
  try {
    previousSelf = JSON.parse(fs.readFileSync(resultFile(), 'utf8'));
  } catch { /* no earlier self run */ }
  let selfRun = null;
  if (updateRunning) selfRun = { pane: self, status: 'skipped', reason: 'marketplace update unconfirmed' };
  else if (self && agents.some((a) => a.pane_id === self)) {
    const update = !updatedIn && !updateRunning;
    selfRun = { pane: self, update, status: 'pending', result_file: resultFile() };
    if (process.env.HERD_REFRESH_SPAWN !== '0') {
      fs.mkdirSync(path.dirname(resultFile()), { recursive: true });
      fs.writeFileSync(resultFile(), `${JSON.stringify({ pane: self, status: 'pending' })}\n`);
      const args = [__filename, 'self', '--pane', self, '--marketplace', marketplace, ...(update ? ['--update'] : [])];
      spawn(process.execPath, args, { detached: true, stdio: 'ignore' }).unref();
    }
  }
  emit({ marketplace, updated_in: updatedIn, panes, self: selfRun, previous_self: previousSelf });
}

// Waits for this session's turn to end, then sends as run does; the result goes to resultFile() for the next turn.
function self(opts) {
  if (!opts.pane) throw new HerdError('--pane is required');
  const marketplace = marketplaceOf(opts);
  const out = { pane: opts.pane, status: 'failed' };
  try {
    const waitMs = num('HERD_REFRESH_WAIT_MS', 3600000);
    const w = herdrRaw(['agent', 'wait', opts.pane, '--timeout', String(waitMs)], waitMs + 30000);
    if (w.status !== 0) out.reason = 'the session never settled';
    else {
      const u = opts.update ? send(opts.pane, `/plugin marketplace update ${marketplace}`, UPDATED) : 'ok';
      const r = u === 'ok' ? send(opts.pane, '/reload-plugins', RELOADED) : u;
      if (r === 'ok') out.status = 'ok';
      else out.reason = { busy: 'busy', draft: 'draft in prompt', unconfirmed: 'no confirmation in the pane' }[r];
    }
  } catch (e) {
    out.reason = e.message;
  }
  if (process.env.HERD_REFRESH_SPAWN !== '0') fs.writeFileSync(resultFile(), `${JSON.stringify(out)}\n`);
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
