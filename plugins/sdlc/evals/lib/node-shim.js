'use strict';
// Runs the real node and logs each test run and plugin script to the run's .shims/checks.jsonl: a hash of the code, of
// the whole tree and of what the script was given, and how it ended, so measure.js can tell a repeat from a needed run.

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = process.env.SDLC_EVAL_ROOT;
const IGNORED = new Set(['.git', '.origin.git', '.shims', '.claude']);

function hashTree(dirs) {
  const hash = createHash('sha256');
  const visit = (p) => {
    if (!fs.existsSync(p)) return;
    if (!fs.statSync(p).isDirectory()) { hash.update(path.relative(ROOT, p)).update(fs.readFileSync(p)); return; }
    for (const name of fs.readdirSync(p).sort()) if (!IGNORED.has(name)) visit(path.join(p, name));
  };
  dirs.forEach((d) => visit(path.join(ROOT, d)));
  return hash.digest('hex').slice(0, 12);
}

function checkName(args) {
  if (args.includes('--test')) return 'node --test';
  const script = args.findIndex((a) => /\/(bin|skills)\/.*\.js$/.test(a));
  if (script === -1) return null;
  const words = args.slice(script + 1).filter((a) => /^[a-z][\w-]*$/.test(a)).slice(0, 1);
  return ['node', path.basename(args[script]), ...words].join(' ');
}

// Only a pipe or a file ends by itself; reading anything else could wait forever.
function pipedInput() {
  try { const s = fs.fstatSync(0); return s.isFIFO() || s.isFile() ? fs.readFileSync(0) : null; } catch { return null; }
}

const args = process.argv.slice(2);
const cmd = checkName(args);
const before = cmd && { code: hashTree(['src', 'test']), tree: hashTree(['.']) };
const input = cmd && cmd !== 'node --test' ? pipedInput() : null;
const start = process.hrtime.bigint();
const { status, signal } = spawnSync(process.execPath, args, input === null ? { stdio: 'inherit' } : { input, stdio: ['pipe', 'inherit', 'inherit'] });
if (cmd) {
  const given = createHash('sha256').update(JSON.stringify(args.map((a) => path.basename(a)))).update(input ?? '').digest('hex').slice(0, 12);
  const ms = Number((process.hrtime.bigint() - start) / 1000000n);
  try { fs.appendFileSync(path.join(ROOT, '.shims', 'checks.jsonl'), JSON.stringify({ cmd, ms, ...before, input: given, status }) + '\n'); } catch { /* the log never fails a check */ }
}
process.exit(signal ? 1 : status);
