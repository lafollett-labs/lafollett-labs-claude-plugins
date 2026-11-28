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
check "the tier picks the effort: TRIVIAL low, STANDARD medium, DEEP high" \
  "[$(A '"tier":"TRIVIAL"'),$(A '"tier":"STANDARD"'),$(A '"tier":"DEEP"')]" \
  'o.map((x) => x.effort).join() === "low,medium,high"'
check "an explicit effort wins over the tier, xhigh and max included" \
  "[$(A '"tier":"TRIVIAL","effort":"xhigh"'),$(A '"tier":"DEEP","effort":"MAX"')]" \
  'o[0].effort === "xhigh" && o[0].args.startsWith("xhigh ") && o[1].effort === "max"'
out="$(A '"tier":"STANDARD","effort":"ultra"')"; code=$?
exits "ultra is refused" 2 "$code"
check "ultra's refusal says to run it by hand" "$out" 'o.error.includes("run /code-review ultra yourself")'
out="$(A '"tier":"STANDARD","effort":"huge"')"; code=$?
exits "an unknown effort is refused" 2 "$code"
out="$(A '"tier":"NONE"')"; code=$?
exits "an unknown tier is refused" 2 "$code"
check "max-findings is always sent, all by default" "$(A '"tier":"STANDARD"')" \
  'o.args.startsWith("medium --max-findings all feat/LT-01-x — the repo is /repo (cd there; review git diff origin/main...HEAD there).")'
check "a numeric max-findings passes through" "$(A '"tier":"STANDARD","max_findings":7')" \
  'o.args.startsWith("medium --max-findings 7 ")'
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
  'o.args.startsWith("medium --max-findings all — the repo is /repo")'
out="$(args '{"tier":"STANDARD","target":"x","root":"repo","scope":"s"}')"; code=$?
exits "a relative root is refused" 2 "$code"
check "--fix and --comment are sent only when asked, and --fix drops the no-edit line" \
  "[$(A '"tier":"STANDARD"'),$(A '"tier":"STANDARD","fix":true,"comment":true')]" \
  '!o[0].args.includes("--fix") && !o[0].args.includes("--comment") && o[0].args.includes("Do not edit files.")
   && o[1].args.includes("--max-findings all --fix --comment feat/LT-01-x") && !o[1].args.includes("Do not edit files.")'
check "acceptance criteria ride in the args, numbered, one line each" \
  "$(A '"tier":"STANDARD","acs":["orders over $100 get 10% off","the discount\nnever exceeds $50"]')" \
  'o.args.includes("\"Unmet AC-N:\"") && o.args.includes("AC-1 orders over $100 get 10% off · AC-2 the discount never exceeds $50.")'
check "no acceptance criteria, no AC block" "$(A '"tier":"STANDARD","acs":[]')" '!o.args.includes("Unmet AC")'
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
check "prior lists the latest round's OPEN findings only, numbered P1.." "$out" \
  'o.prior.length === 1 && o.prior[0].id === "P1" && o.prior[0].file === "discount.js" && o.prior[0].title === "Unmet AC-3: no RangeError" && o.prior[0].category === "correctness"'
printf '%s' "$out" > "$TMP/prior.json"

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
out="$(parse 'Looks good to me overall, nothing stood out.')"; code=$?
exits "prose with no findings shape exits 3" 3 "$code"
out="$(parse '[{"line":2,"summary":"no file"}]')"; code=$?
exits "a finding with no file exits 3" 3 "$code"
check "a prior_id keeps the prior title and category even when the summary drifts" \
  "$(parse '```json
[{"file":"discount.js","line":7,"summary":"Unmet AC-3: negative totals are not rejected","failure_scenario":"","severity":"important","prior_id":"P1"},
 {"file":"discount.js","line":1,"summary":"Brand new bug","failure_scenario":"","severity":"important","prior_id":"P9"}]
```' --prior "$TMP/prior.json")" \
  'o.findings[0].title === "Unmet AC-3: no RangeError" && o.findings[0].category === "correctness" && o.findings[0].prior_id === "P1"
   && o.findings[1].title === "Brand new bug" && !("prior_id" in o.findings[1])'
out="$(parse '```json
[{"file":"discount.js","line":3,"summary":"Unmet AC-2: no $50 cap","failure_scenario":"","severity":"nit"},
 {"file":"src/x.js","line":1,"summary":"Unmet AC-9: out of range","failure_scenario":"","severity":"pre_existing"}]
```' --acs 3)"
check "an Unmet AC finding is in-scope HIGH correctness whatever severity came back" "$out" \
  'o.findings.every((f) => f.severity === "HIGH" && f.in_scope === true && f.category === "correctness")'
check "--acs lists every criterion, unmet ones not-satisfied with the finding as evidence" "$out" \
  'o.ac_results.map((a) => a.index + "=" + a.status).join() === "1=satisfied,2=not-satisfied,3=satisfied"
   && o.ac_results[1].evidence === "discount.js:3 — Unmet AC-2: no $50 cap"'
check "without --acs there is no ac_results" "$(parse '[]')" '!("ac_results" in o)'
out="$(parse '[]' --acs two)"; code=$?
exits "a non-count --acs exits 2" 2 "$code"
out="$(node "$CLI" bogus 2>/dev/null)"; code=$?
exits "an unknown command exits 2" 2 "$code"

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
