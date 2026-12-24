'use strict';
// Runs the real node and logs each `node --test` to the run's .shims/checks.jsonl: the command with its directory, its
// time, and a hash of the code. measure.js counts a repeat from those.

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = process.env.SDLC_EVAL_ROOT;

function hashCode() {
  const hash = createHash('sha256');
  const visit = (p) => {
    if (!fs.existsSync(p)) return;
    if (!fs.statSync(p).isDirectory()) { hash.update(path.relative(ROOT, p)).update(fs.readFileSync(p)); return; }
    for (const name of fs.readdirSync(p).sort()) visit(path.join(p, name));
  };
  for (const dir of ['src', 'test']) visit(path.join(ROOT, dir));
  return hash.digest('hex').slice(0, 12);
}

const args = process.argv.slice(2);
const isTest = args.includes('--test');
const code = isTest && hashCode();
const start = process.hrtime.bigint();
const { status, signal } = spawnSync(process.execPath, args, { stdio: 'inherit' });
if (isTest) {
  const ms = Number((process.hrtime.bigint() - start) / 1000000n);
  const command = `${process.cwd()}: node ${args.join(' ')}`;
  try { fs.appendFileSync(path.join(ROOT, '.shims', 'checks.jsonl'), JSON.stringify({ command, ms, code }) + '\n'); } catch { /* the log never fails a check */ }
}
process.exit(signal ? 1 : status);
