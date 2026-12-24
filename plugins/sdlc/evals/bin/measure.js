#!/usr/bin/env node
'use strict';
// Turns `claude plugin eval --keep-temp` results into the sdlc behaviour baseline.
//   measure.js collect --results <dir> --effort <label>            copy each run's evidence out of its temp directory
//   measure.js report  [--json] --plugin <root> <results-dir>...   tables: scores, cost, files opened, timing, rounds, repeats, invalid runs
// Exit 0 ok, 2 usage or unreadable input.

const fs = require('node:fs');
const path = require('node:path');

class UsageError extends Error {}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const readLines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const unique = (xs) => [...new Set(xs)];
const round2 = (x) => Math.round(x * 100) / 100;

function loadAggregate(dir) {
  const file = path.join(dir, 'aggregate-result.json');
  if (!fs.existsSync(file)) throw new UsageError(`no aggregate-result.json in ${dir}`);
  return readJson(file);
}

function eachRun(aggregate, visit) {
  for (const c of aggregate.cases) {
    for (const [arm, runs] of Object.entries(c.arms)) runs.forEach((run, i) => visit(c.name, arm, i + 1, run));
  }
}

const runDir = (results, name, arm, n) => path.join(results, 'runs', name, `${arm}-${n}`);

// --- collect ---

function findLedger(workspace) {
  const dir = path.join(workspace, 'docs', 'code-reviews');
  const name = fs.existsSync(dir) && fs.readdirSync(dir).find((f) => f.endsWith('-findings-ledger.json'));
  return name ? path.join(dir, name) : null;
}

function collect(results, effort) {
  const missing = [];
  eachRun(loadAggregate(results), (name, arm, n, run) => {
    if (!run.tracePath || !fs.existsSync(run.tracePath)) { missing.push(`${name}/${arm}-${n}`); return; }
    const out = runDir(results, name, arm, n);
    fs.mkdirSync(out, { recursive: true });
    fs.copyFileSync(run.tracePath, path.join(out, 'trace.jsonl'));
    const kept = path.dirname(path.dirname(run.tracePath));
    const sealed = path.join(kept, 'sealed');
    if (!fs.existsSync(sealed)) return;
    fs.chmodSync(sealed, 0o700);
    const workspace = path.join(sealed, 'home', 'cwd');
    const evidence = { 'checks.jsonl': path.join(workspace, '.shims', 'checks.jsonl'), 'ledger.json': findLedger(workspace) };
    for (const [to, from] of Object.entries(evidence)) {
      if (from && fs.existsSync(from)) fs.copyFileSync(from, path.join(out, to));
    }
  });
  fs.writeFileSync(path.join(results, 'label.json'), JSON.stringify({ effort }) + '\n');
  return { results, effort, missing };
}

// --- one run ---

function instructionFiles(root) {
  const files = fs.readdirSync(root, { recursive: true }).map(String);
  return files.filter((f) => /(^|\/)(references|assets)\/[^/]+\.md$/.test(f) || /(^|\/)agents\/[^/]+\.md$/.test(f));
}

// The .md names a command mentions, with `for f in a b; … $f.md` and `{a,b}.md` written out.
function markdownNames(text) {
  const names = text.match(/[\w-]+\.md\b/g) || [];
  for (const [, v, words] of text.matchAll(/\bfor (\w+) in ([^;\n]+)/g)) {
    if (new RegExp(`\\$(${v}|\\{${v}\\})\\.md\\b`).test(text)) names.push(...words.trim().split(/\s+/).map((w) => `${path.basename(w)}.md`));
  }
  for (const [, list] of text.matchAll(/\{([\w,-]+)\}\.md\b/g)) names.push(...list.split(',').map((w) => `${w}.md`));
  return unique(names);
}

// The path may sit behind a shell variable or a `cd`, so a file matches on its name. Two files with one name are told
// apart by a full path in the command, else by which of their skills was launched. A partial read counts as the whole file.
function instructionsLoaded(events, root) {
  const known = instructionFiles(root);
  const calls = toolCalls(events);
  const skills = calls.map(({ name, input }) => name === 'Skill' && /^sdlc:([\w-]+)$/.exec(input.skill || '')).filter(Boolean).map((m) => `skills/${m[1]}/`);
  const loaded = skills.map((dir) => `${dir}SKILL.md`);
  for (const { name, input } of calls) {
    if (name !== 'Read' && name !== 'Bash') continue;
    const text = String(input.file_path || input.command || '');
    for (const word of markdownNames(text)) {
      const named = known.filter((f) => path.basename(f) === word);
      const exact = named.filter((f) => text.includes(f));
      const launched = named.filter((f) => skills.some((dir) => f.startsWith(dir)));
      loaded.push(...(named.length < 2 ? named : exact.length ? exact : launched));
    }
  }
  const files = unique(loaded).filter((f) => fs.existsSync(path.join(root, f))).sort();
  return { files, bytes: files.reduce((sum, f) => sum + fs.statSync(path.join(root, f)).size, 0) };
}

const mainThread = (events) => events.filter((e) => e.type === 'assistant' && !e.parent_tool_use_id);
const toolCalls = (events) => mainThread(events).flatMap((e) => (e.message.content || []).filter((c) => c.type === 'tool_use'));

function peakContext(events) {
  const sizes = mainThread(events).map(({ message: { usage: u = {} } }) => (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0));
  return Math.max(0, ...sizes);
}

const GATING = new Set(['CRITICAL', 'HIGH', 'MEDIUM']);

function reviewRounds(ledger) {
  return ledger.rounds.map((r, i) => {
    const fresh = r.findings.filter((f) => f.first_seen_round === r.round);
    return {
      round: r.round,
      decision: r.decision,
      sameCode: i > 0 && r.sha === ledger.rounds[i - 1].sha,
      new: fresh.length,
      gating: fresh.filter((f) => GATING.has(f.severity)).length,
      titles: fresh.map((f) => f.title),
    };
  });
}

// Seconds before the first /code-review call, and in each call. Null when the run made none.
function reviewTiming(events) {
  const at = (e) => Date.parse(e.timestamp) / 1000;
  const timed = events.filter((e) => e.timestamp);
  const calls = mainThread(timed).flatMap((e) => (e.message.content || [])
    .filter((c) => c.type === 'tool_use' && c.name === 'Skill' && c.input.skill === 'code-review')
    .map((c) => ({ id: c.id, start: at(e) })));
  if (!calls.length) return null;
  const answered = (id) => timed.find((e) => e.type === 'user' && Array.isArray(e.message.content) && e.message.content.some((c) => c.tool_use_id === id));
  const start = at(timed[0]);
  return {
    total: round2(at(timed.at(-1)) - start),
    before: round2(calls[0].start - start),
    rounds: calls.filter((c) => answered(c.id)).map((c) => round2(at(answered(c.id)) - c.start)),
  };
}

// A call repeats an earlier one when nothing it depends on has changed. For tests that is the code, and the earlier run
// covered the same tests or the whole suite. For a plugin script it is the tree, the commit, the arguments and stdin.
// Same call but a stdin the log could not read: unclear, not a guess. Exit 2 or above means the script never answered, so
// a retry after it is needed.
function sameCall(now, before) {
  if (/--test\b/.test(now.cmd)) return now.code === before.code && (!before.targets || before.targets === now.targets) ? 'repeat' : null;
  if (now.tree !== before.tree || now.input !== before.input) return null;
  if (now.stdin === 'unread' || before.stdin === 'unread') return 'unclear';
  return now.stdin === before.stdin ? 'repeat' : null;
}

function repeatedChecks(records) {
  const byCmd = new Map();
  for (const r of records) {
    const c = byCmd.get(r.cmd) || { cmd: r.cmd, runs: 0, failed: 0, unclear: 0, repeats: 0, repeatMs: 0, answered: [] };
    byCmd.set(r.cmd, c);
    c.runs += 1;
    if (r.status >= 2 && !/--test\b/.test(r.cmd)) { c.failed += 1; continue; }
    const verdicts = c.answered.map((before) => sameCall(r, before));
    if (verdicts.includes('repeat')) { c.repeats += 1; c.repeatMs += r.ms; } else if (verdicts.includes('unclear')) c.unclear += 1;
    c.answered.push(r);
  }
  return [...byCmd.values()].map(({ answered, ...c }) => c);
}

function sumModels(result, key) {
  return Object.values(result.modelUsage || {}).reduce((sum, m) => sum + (m[key] || 0), 0);
}

function measureRun(dir, run, root) {
  const events = readLines(path.join(dir, 'trace.jsonl'));
  const result = events.findLast((e) => e.type === 'result');
  if (run.error || !result) return { problem: run.error || 'no result event', score: null };
  const ledger = path.join(dir, 'ledger.json');
  const denied = result.permission_denials || [];
  return {
    problem: denied.length ? `denied ${unique(denied.map((d) => d.tool_name)).join(', ')} (${denied.length})` : null,
    score: run.score,
    seconds: run.durationSeconds,
    costUsd: run.costUsd,
    turns: run.turns,
    outputTokens: sumModels(result, 'outputTokens'),
    inputTokens: sumModels(result, 'inputTokens') + sumModels(result, 'cacheReadInputTokens') + sumModels(result, 'cacheCreationInputTokens'),
    peakContext: peakContext(events),
    failedGraders: (run.graders || []).filter((g) => g.passed === false).map((g) => g.name),
    instructions: instructionsLoaded(events, root),
    rounds: fs.existsSync(ledger) ? reviewRounds(readJson(ledger)) : [],
    timing: reviewTiming(events),
    checks: repeatedChecks(readLines(path.join(dir, 'checks.jsonl'))),
  };
}

// --- report ---

function spread(values) {
  const n = values.length;
  if (n === 0) return { mean: null, min: null, max: null, sd: null, n };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1)) : 0;
  return { mean: round2(mean), min: Math.min(...values), max: Math.max(...values), sd: round2(sd), n };
}

const MEASURES = ['score', 'seconds', 'costUsd', 'turns', 'outputTokens', 'inputTokens', 'peakContext'];

function report(root, resultDirs) {
  const cells = new Map();
  const versions = [];
  for (const results of resultDirs) {
    const aggregate = loadAggregate(results);
    const { effort } = readJson(path.join(results, 'label.json'));
    versions.push(`Claude Code ${aggregate.claudeVersion}, model ${aggregate.suite.modelOverride || 'default'}`);
    eachRun(aggregate, (name, arm, n, run) => {
      const key = `${name}|${effort}|${arm}`;
      const cell = cells.get(key) || { case: name, effort, arm, invalid: [], runs: [] };
      const m = measureRun(runDir(results, name, arm, n), run, root);
      if (m.problem) cell.invalid.push(`${path.basename(results)}/${arm}-${n}: ${m.problem}`);
      if (m.score !== null) cell.runs.push(m);
      cells.set(key, cell);
    });
  }
  const out = [...cells.values()].map((cell) => ({ ...cell, ...Object.fromEntries(MEASURES.map((k) => [k, spread(cell.runs.map((r) => r[k]))])) }));
  return { versions: unique(versions), cells: out };
}

const table = (head, rows) => [head, head.map(() => '-'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const range = (s, digits = 0) => (s.n === 0 ? 'none' : `${s.mean.toFixed(digits)} (${s.min.toFixed(digits)}–${s.max.toFixed(digits)})`);
const thousands = (s) => (s.n === 0 ? 'none' : range({ n: s.n, mean: s.mean / 1000, min: s.min / 1000, max: s.max / 1000 }, 1));
const label = (c) => [c.case, c.effort, c.arm];

function markdown({ versions, cells }) {
  const scores = cells.map((c) => [...label(c), c.score.n, range(c.score, 2), c.score.n ? c.score.sd.toFixed(2) : '-', unique(c.runs.flatMap((r) => r.failedGraders)).join(', ') || '-']);
  const cost = cells.map((c) => [...label(c), range(c.seconds), range(c.costUsd, 2), range(c.turns), thousands(c.outputTokens), thousands(c.inputTokens), thousands(c.peakContext), thousands(spread(c.runs.map((r) => r.instructions.bytes)))]);
  const rounds = cells.flatMap((c) => c.runs.flatMap((r, i) => (r.rounds.length === 0 ? [] : [[...label(c), i + 1, r.rounds.length, r.rounds.map((x) => `${x.new} (${x.gating})`).join(', '), r.rounds.slice(2).flatMap((x) => x.titles).join('; ') || '-']])));
  const opened = cells.flatMap((c) => unique(c.runs.flatMap((r) => r.instructions.files)).sort()
    .map((f) => [...label(c), `\`${f}\``, `${c.runs.filter((r) => r.instructions.files.includes(f)).length} of ${c.runs.length}`]));
  const timing = cells.flatMap((c) => {
    const t = c.runs.map((r) => r.timing).filter(Boolean);
    if (!t.length) return [];
    const round = (n) => range(spread(t.filter((x) => x.rounds.length > n).map((x) => x.rounds[n])));
    return [[...label(c), range(spread(t.map((x) => x.total))), range(spread(t.map((x) => x.before))), round(0), round(1)]];
  });
  const repeats = cells.flatMap((c) => {
    const checks = c.runs.flatMap((r) => r.checks);
    return unique(checks.filter((k) => k.repeats || k.failed || k.unclear).map((k) => k.cmd)).map((cmd) => {
      const mine = checks.filter((k) => k.cmd === cmd);
      const sum = (key) => mine.reduce((a, k) => a + k[key], 0);
      return [...label(c), `\`${cmd}\``, sum('runs'), sum('failed'), sum('unclear'), sum('repeats'), sum('repeatMs')];
    });
  });
  const invalid = cells.flatMap((c) => c.invalid.map((why) => [...label(c), why]));
  const key = ['Case', 'Effort', 'Arm'];
  return [
    versions.join('; '),
    '## Scores', table([...key, 'Runs', 'Score, mean (range)', 'SD', 'Graders failed'], scores),
    '## Cost', table([...key, 'Seconds', 'USD', 'Turns', 'Output tokens, k', 'Input tokens incl. cache, k', 'Peak context, k tokens', 'Instructions loaded, kB'], cost),
    '## Instruction files opened', table([...key, 'File', 'Runs'], opened),
    '## Review timing', table([...key, 'Whole run, s', 'Before /code-review, s', 'Round 1, s', 'Round 2, s'], timing),
    '## Review rounds', table([...key, 'Run', 'Rounds', 'New findings per round (gating)', 'Found after round 2'], rounds),
    '## Checks repeated on unchanged code', table([...key, 'Check', 'Runs', 'Failed calls', 'Unclear', 'Repeats', 'Repeat ms'], repeats),
    '## Invalid or suspect runs', invalid.length ? table([...key, 'Why'], invalid) : 'None.',
  ].join('\n\n');
}

// --- command line ---

function parseArgs(argv) {
  const opts = { json: false, dirs: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') opts.json = true;
    else if (['--results', '--effort', '--plugin'].includes(argv[i])) opts[argv[i].slice(2)] = argv[++i];
    else opts.dirs.push(argv[i]);
  }
  return opts;
}

function main([command, ...rest]) {
  const opts = parseArgs(rest);
  if (command === 'collect' && opts.results && opts.effort) return JSON.stringify(collect(opts.results, opts.effort));
  if (command === 'report' && opts.plugin && opts.dirs.length) {
    const data = report(opts.plugin, opts.dirs);
    return opts.json ? JSON.stringify(data) : markdown(data);
  }
  throw new UsageError('usage: measure.js collect --results <dir> --effort <label> | report [--json] --plugin <root> <results-dir>...');
}

try {
  console.log(main(process.argv.slice(2)));
} catch (err) {
  console.error(`measure: ${err.message}`);
  process.exitCode = err instanceof UsageError ? 2 : 1;
}
