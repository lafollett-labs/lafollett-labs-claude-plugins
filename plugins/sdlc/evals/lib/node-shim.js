'use strict';
// Runs the real node and logs each test run and plugin script to the run's .shims/checks.jsonl: a hash of the code, of
// the whole tree and of what the call was given, and how it ended, so measure.js can tell a repeat from a needed run.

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
  const script = args.findIndex((a) => !a.startsWith('-'));   // what node runs; a later .js is only an argument
  if (script === -1 || !/\/(bin|skills)\/.*\.js$/.test(args[script])) return null;
  const words = args.slice(script + 1).filter((a) => /^[a-z][\w-]*$/.test(a)).slice(0, 1);
  return ['node', path.basename(args[script]), ...words].join(' ');
}

// The call's arguments, the files among them and the commit. A temp path differs on every call, so a file counts by name
// and content.
function givenTo(args) {
  const hash = createHash('sha256');
  for (const a of args) {
    hash.update(`\0${path.basename(a)}\0`);
    if (fs.statSync(a, { throwIfNoEntry: false })?.isFile()) hash.update(fs.readFileSync(a));
  }
  hash.update(String(spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).stdout));
  return hash.digest('hex').slice(0, 12);
}

// "unread" for a pipe or socket: reading it would take it from the script, or from the shell loop around the call.
function stdinHash() {
  const stdin = fs.fstatSync(0);
  if (stdin.isCharacterDevice()) return 'none';
  if (!stdin.isFile()) return 'unread';
  const buf = Buffer.alloc(stdin.size);
  fs.readSync(0, buf, 0, stdin.size, 0);   // a positioned read leaves the offset where the script expects it
  return createHash('sha256').update(buf).digest('hex').slice(0, 12);
}

// Which tests a run covers; empty is the whole suite.
const testTargets = (args) => args.filter((a) => a !== '--test' && !a.startsWith('--test-reporter')).join(' ');

const or = (fallback, fn) => { try { return fn(); } catch { return fallback; } };

const args = process.argv.slice(2);
const cmd = checkName(args);
const before = cmd && { code: hashTree(['src', 'test']), tree: hashTree(['.']) };
const given = cmd === 'node --test'
  ? { targets: testTargets(args) }
  : cmd && { input: or(null, () => givenTo(args)), stdin: or('unread', stdinHash) };
const missing = cmd && cmd !== 'node --test' && !fs.existsSync(args.find((a) => !a.startsWith('-')));
const start = process.hrtime.bigint();
const { status, signal } = spawnSync(process.execPath, args, { stdio: 'inherit' });
if (cmd) {
  const ms = Number((process.hrtime.bigint() - start) / 1000000n);
  try { fs.appendFileSync(path.join(ROOT, '.shims', 'checks.jsonl'), JSON.stringify({ cmd, ms, ...before, ...given, status: missing ? 127 : status }) + '\n'); } catch { /* the log never fails a check */ }
}
process.exit(signal ? 1 : status);
