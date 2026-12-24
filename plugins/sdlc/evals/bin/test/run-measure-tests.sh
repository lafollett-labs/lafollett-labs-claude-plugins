#!/usr/bin/env bash
# Tests for measure.js: collect (evidence out of the harness's kept run directories) and report (scores and spread,
# cost, instruction load, review rounds, repeated checks, invalid runs). Offline; every run directory is synthetic.
# Exit 0 = all checks pass, 1 = any fail.
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLI="$HERE/../measure.js"
W="$(mktemp -d)"
trap 'chmod -R u+rwx "$W"; rm -rf "$W"' EXIT

total=0
fails=0
check() { # name, expected, actual
  total=$((total + 1))
  if [ "$2" = "$3" ]; then echo "PASS: $1"; else fails=$((fails + 1)); printf 'FAIL: %s\n  want: %s\n  got:  %s\n' "$1" "$2" "$3"; fi
}

# --- a plugin whose instruction files have known sizes ------------------------------------------------------------
P="$W/plugin"
mkdir -p "$P/skills/review/references" "$P/references"
printf '%400s' '' > "$P/skills/review/SKILL.md"
printf '%200s' '' > "$P/skills/review/references/round-state.md"
printf '%100s' '' > "$P/references/settings.md"
printf '%999s' '' > "$P/skills/review/references/never-read.md"
mkdir -p "$P/skills/plan/references"
printf '%30s' '' > "$P/skills/review/references/publish.md"
printf '%7s' '' > "$P/skills/plan/references/publish.md"

# --- kept run directories, sealed the way the harness seals them --------------------------------------------------
assistant() { # context tokens, content JSON, parent id
  jq -nc --argjson n "$1" --argjson c "$2" --argjson p "${3:-null}" \
    '{type: "assistant", parent_tool_use_id: $p, message: {usage: {input_tokens: 1, cache_read_input_tokens: ($n - 1), cache_creation_input_tokens: 0}, content: $c}}'
}
result() { # output tokens, denials JSON
  jq -nc --argjson o "$1" --argjson d "$2" \
    '{type: "result", permission_denials: $d, modelUsage: {m1: {inputTokens: 10, outputTokens: $o, cacheReadInputTokens: 100, cacheCreationInputTokens: 20}, m2: {inputTokens: 1, outputTokens: 5, cacheReadInputTokens: 0, cacheCreationInputTokens: 0}}}'
}
kept() { # dir name; the trace comes on stdin
  mkdir -p "$W/$1/out" "$W/$1/sealed/home/cwd/.shims" "$W/$1/sealed/home/cwd/docs/code-reviews"
  cat > "$W/$1/out/trace.jsonl"
}
at() { printf '2026-01-01T00:%02d:%02d.000Z' $(($1 / 60)) $(($1 % 60)); }
review_calls() { # code-review from second 30 to 50 and from 80 to 90; the run spans 0 to 100
  jq -nc --arg t "$(at 0)" '{type: "user", timestamp: $t, message: {content: "go"}}'
  for span in "a 30 50" "b 80 90"; do
    read -r id from to <<< "$span"
    jq -nc --arg t "$(at "$from")" --arg id "$id" '{type: "assistant", timestamp: $t, message: {usage: {}, content: [{type: "tool_use", id: $id, name: "Skill", input: {skill: "code-review"}}]}}'
    jq -nc --arg t "$(at "$to")" --arg id "$id" '{type: "user", timestamp: $t, message: {content: [{type: "tool_result", tool_use_id: $id, content: "ok"}]}}'
  done
  jq -nc --arg t "$(at 100)" '{type: "assistant", timestamp: $t, message: {usage: {}, content: []}}'
}
seal() { chmod 000 "$W/$1/sealed"; }

SKILL='[{"type":"tool_use","name":"Skill","input":{"skill":"sdlc:review","args":"--auto"}}]'
READ='[{"type":"tool_use","name":"Read","input":{"file_path":"/x/skills/review/references/round-state.md"}}]'
# shellcheck disable=SC2016  # literal text: a command as the trace records it
CAT='[{"type":"tool_use","name":"Bash","input":{"command":"S=/x; cat $S/references/settings.md; cat $S/references/settings.md docs/epics/story.md"}}]'
{ assistant 1000 "$SKILL"; assistant 5000 "$READ"; assistant 3000 "$CAT"; assistant 90000 '[]' '"toolu_sub"'; review_calls; result 50 '[]'; } | kept r1
cat > "$W/r1/sealed/home/cwd/.shims/checks.jsonl" <<'J'
{"cmd":"node --test","ms":100,"code":"aaa","tree":"t1"}
{"cmd":"node --test","ms":110,"code":"aaa","tree":"t2"}
{"cmd":"node --test","ms":120,"code":"bbb","tree":"t3"}
{"cmd":"node --test","ms":130,"code":"aaa","tree":"t1"}
{"cmd":"node review-file.js parse","ms":40,"code":"aaa","tree":"t1"}
{"cmd":"node review-file.js parse","ms":41,"code":"aaa","tree":"t2"}
{"cmd":"node native.js args","ms":10,"code":"aaa","tree":"t1","input":"i1","status":2}
{"cmd":"node native.js args","ms":11,"code":"aaa","tree":"t1","input":"i1","status":0}
{"cmd":"node native.js args","ms":12,"code":"aaa","tree":"t1","input":"i2","status":0}
{"cmd":"node native.js args","ms":13,"code":"aaa","tree":"t1","input":"i2","status":0}
{"cmd":"node native.js parse","ms":14,"code":"aaa","tree":"t1","input":"i4","stdin":"unread","status":0}
{"cmd":"node native.js parse","ms":15,"code":"aaa","tree":"t1","input":"i4","stdin":"unread","status":0}
{"cmd":"node scope.js classify","ms":16,"code":"aaa","tree":"t1","input":"i3","status":2}
J
cat > "$W/r1/sealed/home/cwd/docs/code-reviews/LT-03-findings-ledger.json" <<'J'
{"rounds":[
 {"round":1,"sha":"s1","decision":"CONTINUE","findings":[{"severity":"HIGH","title":"one","first_seen_round":1},{"severity":"LOW","title":"two","first_seen_round":1}]},
 {"round":2,"sha":"s2","decision":"CONTINUE","findings":[{"severity":"HIGH","title":"one","first_seen_round":1},{"severity":"MEDIUM","title":"three","first_seen_round":2}]},
 {"round":3,"sha":"s2","decision":"LOCKED","findings":[{"severity":"LOW","title":"four","first_seen_round":3}]}]}
J
# shellcheck disable=SC2016  # literal text, as above
CD='[{"type":"tool_use","name":"Bash","input":{"command":"cd $S/skills/review/references && cat publish.md round-state.md"}}]'
{ assistant 2000 "$SKILL"; assistant 2000 "$CD"; result 70 '[{"tool_name":"Read"}]'; } | kept r2
# shellcheck disable=SC2016
LOOP='[{"type":"tool_use","name":"Bash","input":{"command":"R=/x/skills/review/references; for f in publish round-state; do echo $f; cat $R/$f.md; done; cat /x/references/{settings,none}.md; for d in never-read; do echo $d; done"}}]'
{ assistant 500 "$SKILL"; assistant 500 "$LOOP"; result 20 '[]'; } | kept r3
for r in r1 r2 r3; do seal "$r"; done

run() { jq -nc --argjson s "$1" --arg t "$2" --argjson sec "$3" --argjson e "${4:-null}" '{score: $s, costUsd: 0.5, turns: 4, durationSeconds: $sec, error: $e, tracePath: $t, graders: []}'; }
mkdir -p "$W/res"
jq -n --argjson a "$(run 1 "$W/r1/out/trace.jsonl" 60)" --argjson b "$(run 0.5 "$W/r2/out/trace.jsonl" 80)" \
  --argjson c "$(run 0 "$W/r3/out/trace.jsonl" 10)" --argjson d "$(run 0 "" 0 '"timed out"')" \
  '{claudeVersion: "9.9.9", suite: {modelOverride: "m1"}, cases: [{name: "review-defect", arms: {with: [$a, $b], without: [$c, $d]}}]}' > "$W/res/aggregate-result.json"

# --- collect -------------------------------------------------------------------------------------------------------
node "$CLI" collect --results "$W/res" --effort default >/dev/null; check "collect exits 0" 0 $?
check "collect copies the trace" yes "$([ -s "$W/res/runs/review-defect/with-1/trace.jsonl" ] && echo yes)"
check "collect reads through the seal" yes "$([ -s "$W/res/runs/review-defect/with-1/checks.jsonl" ] && echo yes)"
check "collect takes the ledger" 3 "$(jq '.rounds | length' "$W/res/runs/review-defect/with-1/ledger.json" 2>/dev/null)"
check "a run with no trace is skipped, not fatal" no "$([ -e "$W/res/runs/review-defect/without-2/trace.jsonl" ] && echo yes || echo no)"

# --- report --------------------------------------------------------------------------------------------------------
R="$(node "$CLI" report --json --plugin "$P" "$W/res")"; check "report exits 0" 0 $?
q() { printf '%s' "$R" | jq -c "$1"; }
WITH='.cells[] | select(.arm == "with")'
check "cell is keyed by case, effort and arm" '["review-defect","default","with"]' "$(q "$WITH | [.case, .effort, .arm]")"
check "score spread" '{"mean":0.75,"min":0.5,"max":1,"sd":0.35,"n":2}' "$(q "$WITH | .score")"
check "seconds spread" '{"mean":70,"min":60,"max":80,"sd":14.14,"n":2}' "$(q "$WITH | .seconds")"
check "output tokens sum every model" '{"mean":65,"min":55,"max":75,"sd":14.14,"n":2}' "$(q "$WITH | .outputTokens")"
check "peak context ignores subagents" 5000 "$(q "$WITH | .peakContext.max")"
check "a denied call marks the run invalid" 1 "$(q "$WITH | .invalid | length")"
check "an errored run is invalid" '["res/without-2: timed out"]' "$(q '.cells[] | select(.arm == "without") | .invalid')"
check "an errored run leaves the spread" 1 "$(q '.cells[] | select(.arm == "without") | .score.n')"
check "instructions: skill plus each reference once" '{"files":["references/settings.md","skills/review/SKILL.md","skills/review/references/round-state.md"],"bytes":700}' "$(q "$WITH | .runs[0].instructions")"
check "instructions: a bare name after cd, from the launched skill's directory" '{"files":["skills/review/SKILL.md","skills/review/references/publish.md","skills/review/references/round-state.md"],"bytes":630}' "$(q "$WITH | .runs[1].instructions")"
check "instructions: names from a loop or braces, only when .md follows" '["references/settings.md","skills/review/SKILL.md","skills/review/references/publish.md","skills/review/references/round-state.md"]' "$(q '.cells[] | select(.arm == "without") | .runs[0].instructions.files')"
check "rounds: new findings per round" '[{"round":1,"new":2,"gating":1},{"round":2,"new":1,"gating":1},{"round":3,"new":1,"gating":0}]' "$(q "$WITH"' | .runs[0].rounds | map({round: .round, new: .new, gating: .gating})')"
check "a round on the previous round's sha" '[false,false,true]' "$(q "$WITH | .runs[0].rounds | map(.sameCode)")"
check "titles are kept for every round" '["four"]' "$(q "$WITH | .runs[0].rounds[2].titles")"
check "tests repeat on unchanged code, even when not adjacent" '{"cmd":"node --test","runs":4,"failed":0,"unclear":0,"repeats":2,"repeatMs":240}' "$(q "$WITH | .runs[0].checks[] | select(.cmd == \"node --test\")")"
check "a script repeats only when the whole tree is unchanged" 0 "$(q "$WITH | .runs[0].checks[] | select(.cmd == \"node review-file.js parse\") | .repeats")"

check "a failed call or a different input is not a repeat" '{"cmd":"node native.js args","runs":4,"failed":1,"unclear":0,"repeats":1,"repeatMs":13}' "$(q "$WITH | .runs[0].checks[] | select(.cmd == \"node native.js args\")")"
check "a call with unread stdin is unclear, not a repeat" '[0,1]' "$(q "$WITH | .runs[0].checks[] | select(.cmd == \"node native.js parse\") | [.repeats, .unclear]")"
check "review timing: before, and each round" '{"total":100,"before":30,"rounds":[20,10]}' "$(q "$WITH | .runs[0].timing")"
check "no code review leaves no timing" null "$(q "$WITH | .runs[1].timing")"

MD="$(node "$CLI" report --plugin "$P" "$W/res")"
# shellcheck disable=SC2016  # literal backticks
check "markdown counts the runs that opened each instruction file" 1 "$(printf '%s\n' "$MD" | grep -c '^| review-defect | default | with | `skills/review/references/round-state.md` | 2 of 2 |$')"
check "markdown has one table per question" 7 "$(printf '%s\n' "$MD" | grep -c '^## ')"
check "a check that only failed still has a row" 1 "$(printf '%s\n' "$MD" | grep -c 'node scope.js classify. | 1 | 1 | 0 | 0 | 0 |$')"
check "separators use the house form" 0 "$(printf '%s\n' "$MD" | grep -c -- '---')"
node "$CLI" report --plugin "$P" "$W/nowhere" >/dev/null 2>&1; check "a missing results directory exits 2" 2 $?
node "$CLI" bogus >/dev/null 2>&1; check "an unknown command exits 2" 2 $?

echo "measure.js: $total checks, $fails failed"
[ "$fails" -eq 0 ]
