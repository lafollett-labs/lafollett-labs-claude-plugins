#!/usr/bin/env node
/**
 * Refresh plugins in every Claude Code session herdr runs: one marketplace update through the claude CLI (the plugin
 * cache is shared), then /reload-plugins in each idle session, this one last.
 *
 * Usage:
 *   node herd-refresh.js run  [--marketplace <name>]
 *   node herd-refresh.js self --pane <id>
 *
 * marketplace defaults to the one this script was installed from (.../plugins/cache/<name>/live-stock/...).
 * run   runs `claude plugin marketplace update <name>`; on a non-zero exit it stops and reloads nothing. Then each herdr
 *       claude agent but this pane ($HERDR_PANE_ID) that is idle or done, with an empty prompt line (the last visible
 *       line starting with ❯), gets /reload-plugins. Status and draft are read right before each send; a busy pane or
 *       one holding draft text is never typed into. This pane gets a detached `self` run.
 *       Prints { marketplace, update: { ok, output }, panes: [{ pane, name, reload, reason? }], self: { pane } | null }
 *       reload ∈ sent | skipped | failed.
 * self  waits for the pane to settle, then sends /reload-plugins as run does. Prints { pane, reload, reason? }; one
 *       not sent also posts a herdr notification.
 * Env:  HERD_REFRESH_WAIT_MS (3600000), HERD_REFRESH_SPAWN (1; 0 skips the self run), HERD_HERDR_TIMEOUT_MS (120000),
 *       HERD_CLAUDE_TIMEOUT_MS (180000).
 * Exit codes: 0 — ran (per-pane results are in the result); 2 — { error }, a failed update, or a self reload not sent.
 */
'use strict';

const { spawn, spawnSync } = require('child_process');
const path = require('path');
const { HerdError, parseArgs, emit, cli } = require('./lib/common');

const MARKETPLACE = /^[A-Za-z0-9._-]{1,100}$/;
const READY = new Set(['idle', 'done']);
const num = (name, dflt) => Number(process.env[name]) || dflt;

function herdrRaw(args, timeout = num('HERD_HERDR_TIMEOUT_MS', 120000)) {
  const r = spawnSync('herdr', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout, killSignal: 'SIGKILL' });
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

const status = (pane) => {
  try {
    return herdrJson(['agent', 'get', pane]).agent.agent_status;
  } catch {
    return 'unknown';
  }
};

// The last visible ❯ line is Claude Code's prompt; anything typed after it is someone's draft. No ❯ line counts as one.
function hasDraft(pane) {
  const r = herdrRaw(['agent', 'read', pane, '--source', 'visible', '--lines', '14']);
  const prompts = (r.status === 0 ? r.stdout : '').split('\n').filter((l) => l.trimStart().startsWith('❯'));
  if (!prompts.length) return true;
  return prompts[prompts.length - 1].trimStart().slice(1).replace(/\s/g, '') !== '';
}

// → { reload: sent | skipped | failed, reason? }. Typed only into an idle or done pane with an empty prompt.
function reload(pane) {
  const s = status(pane);
  if (!READY.has(s)) return { reload: 'skipped', reason: `busy (${s})` };
  if (hasDraft(pane)) return { reload: 'skipped', reason: 'draft in prompt' };
  const r = herdrRaw(['agent', 'prompt', pane, '/reload-plugins']);
  return r.status === 0 ? { reload: 'sent' } : { reload: 'failed', reason: (r.stderr || '').trim().split('\n')[0] || `herdr exit ${r.status}` };
}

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
  const u = spawnSync('claude', ['plugin', 'marketplace', 'update', marketplace], {
    encoding: 'utf8', timeout: num('HERD_CLAUDE_TIMEOUT_MS', 180000), killSignal: 'SIGKILL',
  });
  const output = `${u.stdout || ''}${u.stderr || ''}`.trim().split('\n').slice(-2).join(' ') || (u.error ? u.error.message : '');
  const update = { ok: u.status === 0, output };
  if (!update.ok) {
    emit({ marketplace, update, panes: [], self: null }, 2);
    return;
  }
  const self = process.env.HERDR_PANE_ID || null;
  const agents = (herdrJson(['agent', 'list']).agents || []).filter((a) => a.agent === 'claude' && a.pane_id);
  const panes = agents.filter((a) => a.pane_id !== self).map((a) => ({ pane: a.pane_id, name: a.name ?? null, ...reload(a.pane_id) }));
  let selfRun = null;
  if (self && agents.some((a) => a.pane_id === self)) {
    selfRun = { pane: self };
    if (process.env.HERD_REFRESH_SPAWN !== '0') {
      spawn(process.execPath, [__filename, 'self', '--pane', self], { detached: true, stdio: 'ignore' }).unref();
    }
  }
  emit({ marketplace, update, panes, self: selfRun });
}

// Waits for this session's turn to end, then reloads it; detached with no stdout, so a failure is a herdr notification.
function self(opts) {
  if (!opts.pane) throw new HerdError('--pane is required');
  const waitMs = num('HERD_REFRESH_WAIT_MS', 3600000);
  let out;
  try {
    const w = herdrRaw(['agent', 'wait', opts.pane, '--timeout', String(waitMs)], waitMs + 30000);
    out = w.status === 0 ? { pane: opts.pane, ...reload(opts.pane) } : { pane: opts.pane, reload: 'skipped', reason: 'the session never settled' };
  } catch (e) {
    out = { pane: opts.pane, reload: 'failed', reason: e.message };
  }
  if (out.reload !== 'sent') {
    try {
      herdrRaw(['notification', 'show', `herd refresh: ${opts.pane} not reloaded`, '--body', out.reason, '--sound', 'request']);
    } catch { /* herdr itself is gone: nowhere to show it */ }
  }
  emit(out, out.reload === 'sent' ? 0 : 2);
}

const COMMANDS = {
  run: { run, opts: ['marketplace'] },
  self: { run: self, opts: ['pane'] },
};

cli(() => {
  const [command, ...rest] = process.argv.slice(2);
  const c = COMMANDS[command];
  if (!c) throw new HerdError(`unknown command "${command ?? ''}" (expected run | self)`);
  c.run(parseArgs(rest, c.opts));
});
