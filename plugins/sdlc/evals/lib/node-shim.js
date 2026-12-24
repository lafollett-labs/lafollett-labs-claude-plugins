'use strict';
// Runs the real node and logs each test run and plugin script to .shims/checks.jsonl, with a hash of the code and of
// the whole tree, so measure.js can tell a repeat on unchanged code from a needed run.

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.dirname(__dirname);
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

const args = process.argv.slice(2);
const cmd = checkName(args);
const before = cmd && { code: hashTree(['src', 'test']), tree: hashTree(['.']) };
const start = process.hrtime.bigint();
const { status, signal } = spawnSync(process.execPath, args, { stdio: 'inherit' });
if (cmd) {
  const ms = Number((process.hrtime.bigint() - start) / 1000000n);
  try { fs.appendFileSync(path.join(__dirname, 'checks.jsonl'), JSON.stringify({ cmd, ms, ...before }) + '\n'); } catch { /* the log never fails a check */ }
}
process.exit(signal ? 1 : status);
