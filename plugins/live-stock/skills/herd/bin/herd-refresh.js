#!/usr/bin/env node
/**
 * Refresh plugins in every Claude Code session herdr runs: one marketplace update through the claude CLI (the plugin
 * cache is shared), then /reload-plugins in each session, this one last.
 *
 * Usage:
 *   node herd-refresh.js run [--marketplace <name>]
 *
 * marketplace defaults to the one this script was installed from (.../plugins/cache/<name>/live-stock/...).
 * Runs `claude plugin marketplace update <name>`; on a non-zero exit it stops and reloads nothing. That refreshes only
 * the catalog, so each installed plugin from the marketplace (`claude plugin list --json`) gets `claude plugin update
 * <id> --scope <its scope> --json`, run in its projectPath when it has one; a failed one is reported, the rest go on. Then each herdr
 * claude agent that is idle, done or working (a working one queues the command for its next turn), with an empty
 * prompt line (the last visible line starting with ❯), gets /reload-plugins, this pane ($HERDR_PANE_ID) last. Status
 * and draft are read right before each send; a blocked or unknown pane (an approval or question dialog would take the
 * keys) or one holding draft text is never typed into.
 * Prints { marketplace, update: { ok, output }, plugins: [{ id, from, to, ok, output? }],
 *          panes: [{ pane, name, self, reload, reason? }] }
 * reload ∈ sent | skipped | failed.
 * Env:  HERD_HERDR_TIMEOUT_MS (120000), HERD_CLAUDE_TIMEOUT_MS (180000).
 * Exit codes: 0 — ran (per-pane results are in the result); 2 — { error } or a failed update.
 */
'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { HerdError, parseArgs, emit, cli } = require('./lib/common');

const MARKETPLACE = /^[A-Za-z0-9._-]{1,100}$/;
const READY = new Set(['idle', 'done', 'working']);   // a working session queues the command for its next turn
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

// → { reload: sent | skipped | failed, reason? }. Typed only into an idle, done or working pane with an empty prompt.
function reload(pane) {
  const s = status(pane);
  if (!READY.has(s)) return { reload: 'skipped', reason: `not ready (${s})` };
  if (hasDraft(pane)) return { reload: 'skipped', reason: 'draft in prompt' };
  // herdr itself refuses (agent_blocked) a pane at an approval or question dialog before sending any input, so a
  // dialog that opens after the status read still gets no keys; that refusal reports as failed.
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

function claude(args, cwd) {
  return spawnSync('claude', args, { cwd, encoding: 'utf8', timeout: num('HERD_CLAUDE_TIMEOUT_MS', 180000), killSignal: 'SIGKILL' });
}
const tail = (r) => `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(-2).join(' ') || (r.error ? r.error.message : '');

function run(opts) {
  const marketplace = marketplaceOf(opts);
  const u = claude(['plugin', 'marketplace', 'update', marketplace]);
  const update = { ok: u.status === 0, output: tail(u) };
  if (!update.ok) {
    emit({ marketplace, update, plugins: [], panes: [] }, 2);
    return;
  }
  // The marketplace update only refreshes the catalog: each installed plugin from it is updated on its own.
  const listed = claude(['plugin', 'list', '--json']);
  let installed;
  try {
    installed = JSON.parse(listed.stdout).filter((p) => typeof p.id === 'string' && p.id.endsWith(`@${marketplace}`));
  } catch {
    throw new HerdError(`claude plugin list --json gave no JSON: ${tail(listed)}`);
  }
  const plugins = installed.map((p) => {
    // A project or local install resolves against its own project, so it updates from there.
    if (p.projectPath && !fs.existsSync(p.projectPath)) return { id: p.id, from: p.version ?? null, to: null, ok: false, output: `project ${p.projectPath} not found` };
    const r = claude(['plugin', 'update', p.id, '--scope', p.scope || 'user', '--json'], p.projectPath || undefined);
    let res = {};
    try {
      res = JSON.parse((r.stdout || '').trim().split('\n').pop());
    } catch { /* no JSON line: the exit code decides */ }
    return { id: p.id, from: res.oldVersion ?? p.version ?? null, to: res.newVersion ?? null, ok: r.status === 0, ...(r.status === 0 ? {} : { output: tail(r) }) };
  });
  const self = process.env.HERDR_PANE_ID || null;
  const agents = (herdrJson(['agent', 'list']).agents || []).filter((a) => a.agent === 'claude' && a.pane_id);
  // This pane last: mid-turn, its reload queues behind the turn that ran this script.
  const ordered = [...agents.filter((a) => a.pane_id !== self), ...agents.filter((a) => a.pane_id === self)];
  const panes = ordered.map((a) => ({ pane: a.pane_id, name: a.name ?? null, self: a.pane_id === self, ...reload(a.pane_id) }));
  emit({ marketplace, update, plugins, panes });
}

const COMMANDS = {
  run: { run, opts: ['marketplace'] },
};

cli(() => {
  const [command, ...rest] = process.argv.slice(2);
  const c = COMMANDS[command];
  if (!c) throw new HerdError(`unknown command "${command ?? ''}" (expected run)`);
  c.run(parseArgs(rest, c.opts));
});
