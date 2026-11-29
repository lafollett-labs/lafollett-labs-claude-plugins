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
 *       This pane gets a detached `self` run: it waits for this session to settle, then sends the update when no
 *       other pane made it, and /reload-plugins.
 *       Prints { marketplace, updated_in, panes: [{ pane, name, update, reload, reason? }], self: { pane, update } | null }
 *       update ∈ ok | failed | not-needed | skipped; reload ∈ ok | failed | skipped.
 * self  waits for the pane to settle, refuses a draft, then sends the update (with --update) and /reload-plugins.
 * Env:  HERD_REFRESH_VERIFY_MS (60000), HERD_REFRESH_POLL_MS (1000), HERD_REFRESH_SPAWN (1; 0 skips the self run),
 *       HERD_HERDR_TIMEOUT_MS (120000).
 * Exit codes: 0 — ran (per-pane failures are in the result); 2 — { error }.
 */
'use strict';

const { spawn, spawnSync } = require('child_process');
const path = require('path');
const { HerdError, parseArgs, emit, cli } = require('./lib/common');

const MARKETPLACE = /^[A-Za-z0-9._-]{1,100}$/;
const READY = new Set(['idle', 'done']);
const num = (name, dflt) => Number(process.env[name]) || dflt;
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function herdrRaw(args) {
  const r = spawnSync('herdr', args, {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: num('HERD_HERDR_TIMEOUT_MS', 120000), killSignal: 'SIGKILL',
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

// A stalled or timed-out prompt may still have landed, so the pane is read either way.
function send(pane, text, done) {
  herdrRaw(['agent', 'prompt', pane, text, '--wait', '--timeout', String(num('HERD_REFRESH_VERIFY_MS', 60000))]);
  const deadline = Date.now() + num('HERD_REFRESH_VERIFY_MS', 60000);
  for (;;) {
    // The newest submitted ❯ line (the last ❯ line is the input box) must be this command, confirmed below it.
    const lines = read(pane, 'recent-unwrapped', 40).split('\n');
    const prompts = lines.map((l, i) => [l.trimStart(), i]).filter(([l]) => l.startsWith('❯'));
    const last = prompts.length > 1 ? prompts[prompts.length - 2] : null;
    if (last && last[0].startsWith(`❯ ${text}`) && lines.slice(last[1] + 1).some((l) => done.test(l))) return true;
    if (Date.now() >= deadline) return false;
    sleep(num('HERD_REFRESH_POLL_MS', 1000));
  }
}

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
  for (const a of agents) {
    if (a.pane_id === self) continue;
    const row = { pane: a.pane_id, name: a.name ?? null, update: 'skipped', reload: 'skipped' };
    panes.push(row);
    if (!READY.has(a.agent_status)) { row.reason = `busy (${a.agent_status})`; continue; }
    if (hasDraft(a.pane_id)) { row.reason = 'draft in prompt'; continue; }
    if (updatedIn) row.update = 'not-needed';
    else if (send(a.pane_id, `/plugin marketplace update ${marketplace}`, UPDATED)) { row.update = 'ok'; updatedIn = a.pane_id; }
    else row.update = 'failed';
    row.reload = send(a.pane_id, '/reload-plugins', RELOADED) ? 'ok' : 'failed';
    if (row.update === 'failed' || row.reload === 'failed') row.reason = 'no confirmation in the pane';
  }
  let selfRun = null;
  if (self && agents.some((a) => a.pane_id === self)) {
    selfRun = { pane: self, update: !updatedIn };
    if (process.env.HERD_REFRESH_SPAWN !== '0') {
      const args = [__filename, 'self', '--pane', self, '--marketplace', marketplace, ...(updatedIn ? [] : ['--update'])];
      spawn(process.execPath, args, { detached: true, stdio: 'ignore' }).unref();
    }
  }
  emit({ marketplace, updated_in: updatedIn, panes, self: selfRun });
}

function self(opts) {
  if (!opts.pane) throw new HerdError('--pane is required');
  const marketplace = marketplaceOf(opts);
  herdrRaw(['agent', 'wait', opts.pane, '--timeout', '3600000']);
  if (hasDraft(opts.pane)) throw new HerdError(`${opts.pane} holds draft text; not typing into it`);
  if (opts.update && !send(opts.pane, `/plugin marketplace update ${marketplace}`, UPDATED)) {
    throw new HerdError(`no marketplace update confirmed in ${opts.pane}`);
  }
  emit({ pane: opts.pane, reloaded: send(opts.pane, '/reload-plugins', RELOADED) });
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
