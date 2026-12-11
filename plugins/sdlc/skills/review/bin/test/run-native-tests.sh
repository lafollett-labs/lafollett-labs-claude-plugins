#!/usr/bin/env bash
# Fixture tests for native.js — /code-review invocation args, prior findings from the ledger, reply parsing.
# No npm packages — bash + node only. Ends "<n> checks, <m> failed"; exit 1 on any failure.
# shellcheck disable=SC2016 # fixtures and node expressions are single-quoted on purpose
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLI="$HERE/../native.js"
CONVERGENCE="$HERE/../convergence.js"

if ! command -v node >/dev/null 2>&1; then
  echo "FAIL: node not on PATH — cannot run native tests" >&2
  exit 1
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

total=0
fails=0
pass() { total=$((total + 1)); echo "PASS: $1"; }
fail() { total=$((total + 1)); echo "FAIL: $1"; fails=$((fails + 1)); }
check() {
  local name="$1" json="$2" expr="$3"
  if node -e "const o = JSON.parse(process.argv[1]); process.exit(($expr) ? 0 : 1)" "$json" 2>/dev/null; then
    pass "$name"
  else
    fail "$name — got: $json"
  fi
}
exits() {
  local name="$1" want="$2" got="$3"
  if [ "$got" -eq "$want" ]; then pass "$name"; else fail "$name — exit $got, want $want"; fi
}
args() { node "$CLI" args <<<"$1" 2>/dev/null; }
# A '"key":value,...' — args with BASE merged in; keeps JSON braces out of nested $( ) (bash 3.2 brace-expands them)
A() { if [ -n "${1:-}" ]; then args "{$1,$BASE}"; else args "{$BASE}"; fi; }
parse() { node "$CLI" parse "${@:2}" <<<"$1" 2>/dev/null; }

BASE='"target":"feat/LT-01-x","root":"/repo","scope":"review git diff origin/main...HEAD there"'

# --- args -------------------------------------------------------------------------
check "the tier picks the effort: TRIVIAL medium, STANDARD high, DEEP xhigh" \
  "[$(A '"tier":"TRIVIAL"'),$(A '"tier":"STANDARD"'),$(A '"tier":"DEEP"')]" \
  'o.map((x) => x.effort).join() === "medium,high,xhigh"'
check "an explicit effort wins over the tier, low and max included" \
  "[$(A '"tier":"DEEP","effort":"low"'),$(A '"tier":"DEEP","effort":"MAX"')]" \
  'o[0].effort === "low" && o[0].args.startsWith("low ") && o[1].effort === "max"'
out="$(A '"tier":"STANDARD","effort":"ultra"')"; code=$?
exits "ultra is refused" 2 "$code"
check "ultra's refusal says to run it by hand" "$out" 'o.error.includes("run /code-review ultra yourself")'
out="$(A '"tier":"STANDARD","effort":"huge"')"; code=$?
exits "an unknown effort is refused" 2 "$code"
out="$(A '"tier":"NONE"')"; code=$?
exits "an unknown tier is refused" 2 "$code"
check "max-findings is always sent, all by default" "$(A '"tier":"STANDARD"')" \
  'o.args.startsWith("high --max-findings all feat/LT-01-x — the repo is /repo (cd there; review git diff origin/main...HEAD there).")'
check "a numeric max-findings passes through" "$(A '"tier":"STANDARD","max_findings":7')" \
  'o.args.startsWith("high --max-findings 7 ")'
for bad in '0' '"-3"' '"some"'; do
  out="$(A "\"tier\":\"STANDARD\",\"max_findings\":$bad")"; code=$?
  exits "max_findings $bad is refused" 2 "$code"
done
for bad in '"--fix"' '"a b"' '"x;rm"' '"$(id)"'; do
  req="{\"tier\":\"STANDARD\",\"target\":$bad,\"root\":\"/repo\",\"scope\":\"s\"}"; out="$(args "$req")"; code=$?
  exits "target $bad is refused" 2 "$code"
done
check "no target, no target token — the scope text carries what to review" \
  "$(args '{"tier":"STANDARD","root":"/repo","scope":"review only the staged changes"}')" \
  'o.args.startsWith("high --max-findings all — the repo is /repo")'
out="$(args '{"tier":"STANDARD","target":"x","root":"repo","scope":"s"}')"; code=$?
exits "a relative root is refused" 2 "$code"
check "--fix and --comment are sent only when asked, and --fix drops the no-edit line" \
  "[$(A '"tier":"STANDARD"'),$(A '"tier":"STANDARD","fix":true,"comment":true')]" \
  '!o[0].args.includes("--fix") && !o[0].args.includes("--comment") && o[0].args.includes("Do not edit files.")
   && o[1].args.includes("--max-findings all --fix --comment feat/LT-01-x") && !o[1].args.includes("Do not edit files.")'
check "acceptance criteria ride in the args, numbered, one line each" \
  "$(A '"tier":"STANDARD","acs":["orders over $100 get 10% off","the discount\nnever exceeds $50"]')" \
  'o.args.includes("AC-1 orders over $100 get 10% off · AC-2 the discount never exceeds $50.") && o.args.includes("citing file:line")
   && o.args.includes("Return ONE JSON object {\"findings\"") && o.args.includes("\"acs\": [{ac: N, status, evidence}]")'
check "an empty criterion keeps the story numbering of the ones after it" "$(A '"tier":"STANDARD","acs":["A","","C"]')" \
  'o.args.includes("AC-1 A · AC-3 C.")'
check "planning docs alone raise the mapped effort to xhigh and add the closed planning checklist" \
  "$(A '"tier":"TRIVIAL","planning_files":["docs/epics/EP-01/LT-02.md"],"planning_only":true')" \
  'o.effort === "xhigh" && o.args.startsWith("xhigh ") && o.args.includes("PLANNING DOCS changed (docs/epics/EP-01/LT-02.md): in their changed hunks, report only (a)")
   && o.args.includes("(c) an acceptance criterion that cannot be tested as written") && o.args.includes("no alternatives or consequences")
   && o.args.includes("Beyond REPO RULES and prior findings, report nothing else in these files.") && !o.args.includes("BDD")'
check "planning docs beside code keep the tier effort; the checklist stays" \
  "$(A '"tier":"STANDARD","planning_files":["docs/epics/EP-01/epic.md"],"planning_only":false')" \
  'o.effort === "high" && o.args.startsWith("high ") && o.args.includes("PLANNING DOCS changed (docs/epics/EP-01/epic.md)")'
check "planning files without planning_only keep the tier effort" \
  "$(A '"tier":"TRIVIAL","planning_files":["docs/adr/0003-cache.md"]')" 'o.effort === "medium"'
check "an explicit effort still wins over the planning floor; the checklist stays" \
  "$(A '"tier":"TRIVIAL","effort":"medium","planning_files":["docs/adr/0003-cache.md"],"planning_only":true')" \
  'o.effort === "medium" && o.args.includes("PLANNING DOCS changed")'
check "no planning files, no rubric and the tier's effort" "$(A '"tier":"TRIVIAL","planning_files":[]')" \
  'o.effort === "medium" && !o.args.includes("PLANNING")'
check "a long planning list is capped at 10 paths" \
  "$(A '"tier":"STANDARD","planning_files":["e/1.md","e/2.md","e/3.md","e/4.md","e/5.md","e/6.md","e/7.md","e/8.md","e/9.md","e/10.md","e/11.md","e/12.md"]')" \
  'o.args.includes("e/10.md and 2 more in the diff") && !o.args.includes("e/11.md")'
check "a docs-only change with an open PR has the PR body checked, reported at its section" \
  "$(A '"tier":"STANDARD","pr_body":12')" \
  'o.args.includes("PR BODY: this change is docs only. Read PR #12'"'"'s description (`gh pr view 12 --json body --jq .body`)")
   && o.args.includes("path:line citations") && o.args.includes("every round, fix rounds included") && o.args.includes("important finding with file \"PR body § <its section heading>\" and line 0") && o.args.includes("cite the head path:line the corrected claim rests on")'
check "no pr_body, no PR body check" "$(A '"tier":"STANDARD"')" '!o.args.includes("PR BODY")'
printf '{"tier":"STANDARD","root":"/r","scope":"s","pr_body":"12; rm -rf /"}' | node "$CLI" args >/dev/null 2>&1
if [ $? -eq 2 ]; then pass "a pr_body that is not a PR number is refused"; else fail "a pr_body that is not a PR number was accepted"; fi
check "rules files ride in the args" "$(A '"tier":"STANDARD","rules_files":["docs/adr/0004-audio-thread.md"]')" \
  'o.args.includes("REPO RULES: read docs/adr/0004-audio-thread.md and report each rule the change breaks")'
check "a fix round keeps the tier effort, reviews its fix diff in full and keeps prior findings at any severity" \
  "$(A '"tier":"STANDARD","fix_diff":"git diff abc1234..def5678"')" \
  'o.effort === "high" && o.args.includes("THIS IS A FIX ROUND: review `git diff abc1234..def5678` in full; elsewhere report only important new findings. Re-report every prior finding below that is still present, whatever its severity.")'
check "every round says important means reachable in normal use, breaking it or failing open, and an edge that keeps today's behavior is a nit" \
  "$(A '"tier":"STANDARD"')" \
  'o.args.includes("important means reachable in normal use and either breaking it") && o.args.includes("failing open") && o.args.includes("is a nit") && o.args.includes("reachable without contrived input") && o.args.includes("Never invent one")'
check "a fix round states the bar once" "$(A '"tier":"STANDARD","fix_diff":"git diff abc1234..def5678"')" \
  '(o.args.match(/important means reachable/g) || []).length === 1'
check "the bar covers code defects, never what the planning, PR body or repo rules lines ask for" "$(A '"tier":"STANDARD"')" \
  'o.args.includes("For a code defect, important means") && o.args.includes("A finding a planning-docs, PR-description or repo-rules instruction asks for is not held to this bar")'
check "untrusted input is never contrived, so a security hole stays important" "$(A '"tier":"STANDARD"')" \
  'o.args.includes("input from an untrusted party") && o.args.includes("is never contrived")'
check "accepted trade-offs ride in the args, blanks and trailing stops dropped, -- neutralized" "$(A '"tier":"STANDARD","accepted":["issue body is trusted."," ",null,"no --comment on drafts"]')" \
  'o.args.includes("never report them, even as a prior finding: issue body is trusted · no ‑‑comment on drafts.") && !o.args.includes("--comment")'
check "no accepted trade-offs, no accepted line" "$(A '"tier":"STANDARD"')" '!o.args.includes("ACCEPTED")'
check "round 1 (no fix diff) has no fix-round line" "$(A '"tier":"STANDARD","fix_diff":null')" '!o.args.includes("FIX ROUND")'
for bad in '"git diff HEAD~1..HEAD"' '"git diff abc1234..def5678; rm -rf x"' '"main"'; do
  out="$(A "\"tier\":\"STANDARD\",\"fix_diff\":$bad")"; code=$?
  exits "fix_diff $bad is refused" 2 "$code"
done
check "every finding asks for a category from the ledger enum" "$(A '"tier":"STANDARD"')" \
  'o.args.includes("category is one of data-integrity|migration|auth|secrets|")'
check "a gh PR number (an integer) is a valid target" "$(args '{"tier":"STANDARD","target":42,"root":"/repo","scope":"s"}')" \
  'o.args.startsWith("high --max-findings all 42 ")'
check "no acceptance criteria, no AC block and a bare array reply" "$(A '"tier":"STANDARD","acs":[]')" \
  '!o.args.includes("Acceptance criteria") && o.args.includes("as a JSON array of")'
check "prior findings ride in the args with their ids, and the reply asks for prior_id" \
  "$(A '"tier":"STANDARD","prior":[{"id":"P1","file":"a.js","title":"Unmet AC-3: no RangeError"}]')" \
  'o.args.includes("[P1] a.js \"Unmet AC-3: no RangeError\"") && o.args.includes("VERBATIM") && o.args.includes("prior_id?")'
check "every call asks for a JSON array and [] when clean" "$(A '"tier":"TRIVIAL"')" \
  'o.args.endsWith("return [] when there are none.")'

# --- prior ------------------------------------------------------------------------
LEDGER="$TMP/ledger.json"
check "an absent ledger has no prior findings" "$(node "$CLI" prior --ledger "$LEDGER")" 'o.prior.length === 0'
printf '%s' '[{"location":"discount.js:3","severity":"HIGH","title":"Unmet AC-2: no cap","category":"correctness"},{"location":"discount.js:2","severity":"HIGH","title":"Unmet AC-3: no RangeError","category":"correctness"}]' \
  | node "$CONVERGENCE" record --ledger "$LEDGER" --target feat/x --round 1 --sha aaaaaaa >/dev/null
printf '%s' '[{"location":"discount.js:2","severity":"HIGH","title":"Unmet AC-3: no RangeError","category":"correctness"}]' \
  | node "$CONVERGENCE" record --ledger "$LEDGER" --target feat/x --round 2 --sha bbbbbbb >/dev/null
out="$(node "$CLI" prior --ledger "$LEDGER")"
check "prior lists the latest round's OPEN findings, then its unverified fixes, numbered P1.." "$out" \
  'o.prior.length === 2 && o.prior[0].id === "P1" && o.prior[0].file === "discount.js" && o.prior[0].title === "Unmet AC-3: no RangeError" && o.prior[0].category === "correctness"
   && o.prior[1].id === "P2" && o.prior[1].title === "Unmet AC-2: no cap" && o.prior[1].unverified === true'
printf '%s' "$out" > "$TMP/prior.json"
check "--target keeps prior to that branch's rounds" "$(node "$CLI" prior --ledger "$LEDGER" --target feat/x)" 'o.prior.length === 2 && o.prior[0].title === "Unmet AC-3: no RangeError"'
printf '%s' '{"target":"feat/old","rounds":[{"round":1,"findings":[{"file":"a.js","title":"Old bug","category":"correctness","severity":"HIGH","status":"OPEN"}]}]}' > "$TMP/legacy.json"
check "a round with no target of its own counts under the ledger's target" "$(node "$CLI" prior --ledger "$TMP/legacy.json" --target feat/old)" 'o.prior.length === 1 && o.prior[0].title === "Old bug"'
check "a round with no target of its own never counts under another branch" "$(node "$CLI" prior --ledger "$TMP/legacy.json" --target feat/new)" 'o.prior.length === 0'
check "a branch with no rounds in the ledger inherits no prior findings" "$(node "$CLI" prior --ledger "$LEDGER" --target feat/x-part-2)" 'o.prior.length === 0'

DL="$TMP/declined-ledger.json"
printf '%s' '[{"location":"a.js:3","severity":"HIGH","title":"Retry loop on exotic encoding","category":"correctness"},{"location":"b.js:1","severity":"HIGH","title":"Real bug","category":"correctness"}]' \
  | node "$CONVERGENCE" record --ledger "$DL" --target feat/x --round 1 --sha aaaaaaa >/dev/null
printf '%s' '{"reason":"needs a non-UTF-8 path","findings":[{"location":"a.js","title":"Retry loop on exotic encoding"}]}' | node "$CONVERGENCE" decline --ledger "$DL" >/dev/null
out="$(node "$CLI" prior --ledger "$DL")"
check "another branch's prior carries no declines" "$(node "$CLI" prior --ledger "$DL" --target feat/y)" 'o.declined.length === 0'
check "prior lists the ledger's declined findings apart from its open ones" "$out" \
  'o.prior.length === 1 && o.prior[0].title === "Real bug" && o.declined.length === 1 && o.declined[0].reason === "needs a non-UTF-8 path" && o.declined[0].file === "a.js"'
printf '%s' "$out" > "$TMP/declined-prior.json"
check "a declined finding rides in the args as an accepted trade-off" "$(A '"tier":"STANDARD","declined":[{"file":"a.js","title":"Retry loop on exotic encoding","reason":"needs a non-UTF-8 path"}]')" \
  'o.args.includes("ACCEPTED TRADE-OFFS") && o.args.includes("Retry loop on exotic encoding in a.js (declined: needs a non-UTF-8 path)")'
check "a declined finding raised again, under any category, is dropped; others stay" "$(parse '```json
[{"file":"a.js","line":7,"summary":"Retry loop on exotic encoding. It spins.","failure_scenario":"x","severity":"important","category":"performance"},{"file":"c.js","line":2,"summary":"New bug","failure_scenario":"y","severity":"important","category":"correctness"}]
```' --prior "$TMP/declined-prior.json")" 'o.findings.length === 1 && o.findings[0].location === "c.js:2"'

# --- parse ------------------------------------------------------------------------
REPLY_JSON='I found 2 findings.

```json
[
  {"file": "discount.js", "line": 3, "summary": "Unmet AC-2: the discount has no $50 cap. It returns total * 0.1.", "failure_scenario": "discount(1000) returns 100. Fix: return Math.min(total * 0.1, 50).", "severity": "important"},
  {"file": "src/old.js", "line": 9, "summary": "Unchecked error", "failure_scenario": "x", "severity": "pre_existing"},
  {"file": "discount.test.js", "line": 4, "summary": "Weak assertion", "failure_scenario": "", "severity": "nit"}
]
```'
out="$(parse "$REPLY_JSON")"
check "a fenced JSON reply parses, important → HIGH in scope" "$out" \
  'o.format === "json" && o.findings.length === 3 && o.findings[0].severity === "HIGH" && o.findings[0].in_scope === true && o.findings[0].location === "discount.js:3"'
check "the title is the summary's first sentence; the recommendation is the Fix: tail" "$out" \
  'o.findings[0].title === "Unmet AC-2: the discount has no $50 cap" && o.findings[0].recommendation === "return Math.min(total * 0.1, 50)."'
check "pre_existing is out of scope LOW; nit is LOW; test files are test-coverage" "$out" \
  'o.findings[1].severity === "LOW" && o.findings[1].in_scope === false && o.findings[2].severity === "LOW" && o.findings[2].category === "test-coverage" && o.findings[0].category === "correctness"'
check "every finding names the native domain" "$out" 'o.findings.every((f) => f.domains.join() === "native")'
check "double-escaped entities decode" "$(parse '```json
[{"file":"a.js","line":1,"summary":"x &amp;lt; y &amp;amp; z","failure_scenario":"if (a &lt; b)","severity":"important"}]
```')" 'o.findings[0].title === "x < y & z" && o.findings[0].description.includes("if (a < b)")'
check "plain lines parse when there is no JSON" "$(parse 'discount.js:3 — important — Unmet AC-2: no cap. Fix it.
`discount.js:2` - nit - Rename the helper')" \
  'o.format === "lines" && o.findings.length === 2 && o.findings[0].location === "discount.js:3" && o.findings[1].severity === "LOW"'
check "an unfenced JSON array inside prose parses" "$(parse 'Results: [{"file":"a.go","line":2,"summary":"S","failure_scenario":"F","severity":"important"}] done')" \
  'o.format === "json" && o.findings[0].location === "a.go:2"'
check "(none) and an empty array are zero findings" "[$(parse '(none)'),$(parse 'Clean. ```json
[]
```')]" 'o[0].findings.length === 0 && o[0].format === "none" && o[1].findings.length === 0'
check "the last json fence wins over an earlier example fence" "$(parse 'Shape:
```json
[{"file":"example.js","line":1,"summary":"example","failure_scenario":"","severity":"nit"}]
```
Findings:
```json
[{"file":"real.js","line":2,"summary":"real","failure_scenario":"","severity":"important"}]
```')" 'o.findings.length === 1 && o.findings[0].location === "real.js:2"'
check "an escaped quote inside a JSON string is decoded after parsing, not before" "$(parse 'See a.js:3 — important — returns [] when empty
```json
[{"file":"a.js","line":3,"summary":"should emit &amp;quot;x&amp;quot;","failure_scenario":"","severity":"important"}]
```')" 'o.findings.length === 1 && o.findings[0].title === "should emit \"x\""'
out="$(parse 'The fix returns [] for empty input.
```json
[{"file":"a.js","line":3,"summary":"broken" "oops"}]
```')"; code=$?
exits "a broken fence never falls back to a stray [] in the prose" 3 "$code"
out="$(parse '```json
[{"file":"a.js","line":1,"summary":"S","failure_scenario":"","severity":"important"}, null]
```')"; code=$?
exits "a null item fails closed (exit 3), never an empty round" 3 "$code"
check "the Fix: tail of the summary is the recommendation and leaves the title" "$(parse '[{"file":"a.js","line":1,"summary":"Null deref on empty input. Fix: guard null","failure_scenario":"x=null → crash","severity":"important"}]')" \
  'o.findings[0].recommendation === "guard null" && o.findings[0].title === "Null deref on empty input"'
check "a structurally escaped reply is decoded whole as a last resort" "$(parse '[{&quot;file&quot;:&quot;a.js&quot;,&quot;line&quot;:2,&quot;summary&quot;:&quot;S&quot;,&quot;severity&quot;:&quot;important&quot;}]')" \
  'o.findings.length === 1 && o.findings[0].location === "a.js:2"'
check "a severity echoed into the summary is stripped from the title" "$(parse '[{"file":"a.js","line":2,"summary":"important — no negative check, so it never throws.","failure_scenario":"","severity":"important"}]')" \
  'o.findings[0].title === "no negative check, so it never throws"'
out="$(parse 'Looks good to me overall, nothing stood out.')"; code=$?
exits "prose with no findings shape exits 3" 3 "$code"
out="$(parse '[{"line":2,"summary":"no file"}]')"; code=$?
exits "a finding with no file exits 3" 3 "$code"
check "a re-reported prior HIGH stays HIGH when the reply calls it a nit" \
  "$(parse '[{"file":"discount.js","line":7,"summary":"still no RangeError","failure_scenario":"","severity":"nit","prior_id":"P1"}]' --prior "$TMP/prior.json")" \
  'o.findings[0].severity === "HIGH" && !("severity_reported" in o.findings[0])'
check "a re-reported prior stays in scope when the reply calls it pre_existing" \
  "$(parse '[{"file":"discount.js","line":7,"summary":"still no RangeError","failure_scenario":"","severity":"pre_existing","prior_id":"P1"}]' --prior "$TMP/prior.json")" \
  'o.findings[0].in_scope === true && o.findings[0].severity === "HIGH"'
check "a new nit with no prior_id stays LOW" "$(parse '[{"file":"a.js","line":1,"summary":"typo","failure_scenario":"","severity":"nit"}]' --prior "$TMP/prior.json")" \
  'o.findings[0].severity === "LOW" && !("severity_reported" in o.findings[0])'
check "a prior_id keeps the prior title and category even when the summary drifts" \
  "$(parse '```json
[{"file":"discount.js","line":7,"summary":"Unmet AC-3: negative totals are not rejected","failure_scenario":"","severity":"important","prior_id":"P1"},
 {"file":"discount.js","line":1,"summary":"Brand new bug","failure_scenario":"","severity":"important","prior_id":"P9"}]
```' --prior "$TMP/prior.json")" \
  'o.findings[0].title === "Unmet AC-3: no RangeError" && o.findings[0].category === "correctness" && o.findings[0].prior_id === "P1"
   && o.findings[1].title === "Brand new bug" && !("prior_id" in o.findings[1])'
printf '%s' '["orders over $100 get 10% off","","the discount never exceeds $50","a negative total throws a RangeError"]' > "$TMP/acs.json"
AC_REPLY='```json
{"findings": [
  {"file":"discount.js","line":3,"summary":"Unmet AC-4: negative totals return 0","failure_scenario":"","severity":"nit"},
  {"file":"discount.js","line":1,"summary":"Leaks the key","failure_scenario":"","severity":"nit","category":"secrets"}],
 "acs": [{"ac":1,"status":"satisfied","evidence":"discount.js:3 multiplies by 0.1"},
         {"ac":"AC-3","status":"satisfied","evidence":"looks capped"}]}
```'
out="$(parse "$AC_REPLY" --acs "$TMP/acs.json")"
check "a criterion with a file:line citation keeps its verdict" "$out" \
  'o.ac_results[0].index === 1 && o.ac_results[0].status === "satisfied" && o.ac_results[0].ac === "orders over $100 get 10% off"'
check "an empty criterion is skipped, the rest keep their story numbers" "$out" 'o.ac_results.map((a) => a.index).join() === "1,3,4"'
check "a satisfied verdict without a citation is not-verifiable" "$out" \
  'o.ac_results[1].status === "not-verifiable" && o.ac_results[1].evidence.includes("without a file:line citation")'
check "an Unmet AC-N finding marks that criterion not-satisfied" "$out" \
  'o.ac_results[2].status === "not-satisfied" && o.ac_results[2].evidence === "discount.js:3 — Unmet AC-4: negative totals return 0"'
check "an unmet criterion becomes the fixed-identity Phase 5.5 finding, not a code finding" "$out" \
  '((f) => f.length === 1 && f[0].title === "Unmet acceptance criterion #4" && f[0].severity === "HIGH" && f[0].in_scope === true
   && f[0].domains.join() === "Acceptance Criteria" && f[0].category === "correctness")(o.findings.filter((x) => x.location === "(acceptance-criteria)"))
   && !o.findings.some((x) => x.title.startsWith("Unmet AC"))'
check "a secrets finding reported as a nit is floored to MEDIUM" "$out" \
  'o.findings.some((x) => x.category === "secrets" && x.severity === "MEDIUM" && x.severity_reported === "LOW")'
out="$(parse '```json
{"findings": [], "acs": [{"ac":1,"status":"not-satisfied","evidence":"discount.js:3 has no branch for it"}]}
```' --acs "$TMP/acs.json")"
check "a cited not-satisfied verdict alone also yields the AC finding; missing verdicts are not-verifiable" "$out" \
  'o.findings.length === 1 && o.findings[0].title === "Unmet acceptance criterion #1" && o.ac_results[2].status === "not-verifiable"'
check "without --acs there is no ac_results" "$(parse '[]')" '!("ac_results" in o)'
out="$(parse '[]' --acs "$TMP/nope.json")"; code=$?
exits "an unreadable --acs file exits 2" 2 "$code"
check "prior skips acceptance-criteria findings (their identity is fixed)" "$(
  printf '%s' '[{"location":"(acceptance-criteria)","severity":"HIGH","title":"Unmet acceptance criterion #2","category":"correctness"}]' \
    | node "$CONVERGENCE" record --ledger "$TMP/ac-ledger.json" --target feat/x --round 1 --sha aaaaaaa >/dev/null
  node "$CLI" prior --ledger "$TMP/ac-ledger.json")" 'o.prior.length === 0'
out="$(node "$CLI" bogus 2>/dev/null)"; code=$?
exits "an unknown command exits 2" 2 "$code"

# --- verified fixes: the reply's prior verdicts ------------------------------------------
check "a fix round asks for a verdict on every prior finding" \
  "$(A '"tier":"STANDARD","prior":[{"id":"P1","file":"a.js","title":"Leak"}]')" \
  'o.args.includes("\"prior\": [{\"id\": \"<id>\", \"status\": \"fixed\" | \"present\", \"evidence\": \"<path:line>\"}]") && o.args.includes("{\"findings\": [")'
verdicts="$(parse '```json
{"findings": [{"file":"discount.js","line":7,"summary":"still no RangeError","failure_scenario":"","severity":"important","prior_id":"P1"}],
 "prior": [{"id":"P1","status":"fixed","evidence":"discount.js:7"},
           {"id":"P2","status":"fixed","evidence":"discount.js:12 caps it"},
           {"id":"P9","status":"fixed","evidence":"x.js:1"}]}
```' --prior "$TMP/prior.json")"
check "a prior verdict of fixed with a citation verifies that finding by its ledger identity" "$verdicts" \
  'o.verified.length === 1 && o.verified[0].title === "Unmet AC-2: no cap" && o.verified[0].location === "discount.js" && o.verified[0].category === "correctness" && o.verified[0].evidence === "discount.js:12 caps it"'
check "a prior re-reported in the same reply is never verified, whatever its verdict" "$verdicts" \
  '!o.verified.some((v) => v.title === "Unmet AC-3: no RangeError") && o.findings.length === 1'
check "a fixed verdict without a citation verifies nothing" \
  "$(parse '{"findings": [], "prior": [{"id":"P2","status":"fixed","evidence":"looks fixed"}]}' --prior "$TMP/prior.json")" 'o.verified.length === 0'
check "a reply with no prior verdicts verifies nothing" "$(parse '[]' --prior "$TMP/prior.json")" 'o.verified.length === 0'

# --- end to end: a native round 2 keeps the ledger identity -----------------------
round2="$(parse '```json
[{"file":"discount.js","line":5,"summary":"Unmet AC-3: totals below zero slip through","failure_scenario":"","severity":"important","prior_id":"P1"}]
```' --prior "$TMP/prior.json")"
node -e 'process.stdout.write(JSON.stringify(JSON.parse(process.argv[1]).findings))' "$round2" \
  | node "$CONVERGENCE" record --ledger "$LEDGER" --target feat/x --round 3 --sha ccccccc >/dev/null
check "the ledger sees round 3's reworded finding as the same open finding, not a new one" "$(cat "$LEDGER")" \
  'o.rounds[2].findings.filter((f) => f.status === "OPEN").length === 1 && o.rounds[2].findings[0].first_seen_round === 1'

echo "=================================="
echo "$total checks, $fails failed"
[ "$fails" -eq 0 ]
