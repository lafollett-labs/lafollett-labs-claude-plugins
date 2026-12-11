#!/usr/bin/env bash
# Fixture tests for pr-threads.js: a review round becomes one COMMENT review (inline threads at diff lines, the rest
# in the summary, a machine-readable round record); later rounds resolve a thread only when the ledger verified the
# fix, ask for verification otherwise, and never touch another author's threads. gh is the shared stub-gh.sh.
# SDLC_TEST_TMP=<dir> keeps the case dirs there instead of a self-cleaning mktemp dir.
# Exit 0 = all checks pass, 1 = any fail.
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLI="$HERE/../pr-threads.js"
STUB="$HERE/stub-gh.sh"
CONV="$HERE/../../skills/review/bin/convergence.js"

command -v node >/dev/null 2>&1 || { echo "FAIL: node not on PATH" >&2; exit 1; }
command -v jq >/dev/null 2>&1 || { echo "FAIL: jq not on PATH" >&2; exit 1; }
[ -f "$CLI" ] || { echo "FAIL: pr-threads.js not found at $CLI" >&2; exit 1; }

if [ -n "${SDLC_TEST_TMP:-}" ]; then
  W="$(mktemp -d "$SDLC_TEST_TMP/pr-threads.XXXX")"
else
  W="$(mktemp -d)"
  trap 'rm -rf "$W"' EXIT
fi

total=0
fails=0
pass() { total=$((total + 1)); echo "PASS: $1"; }
fail() { total=$((total + 1)); fails=$((fails + 1)); echo "FAIL: $1"; }

HEAD=abcdef1234567890abcdef1234567890abcdef12
N=0
newcase() {
  N=$((N + 1)); CASE="$W/case$N"; mkdir -p "$CASE"; : > "$CASE/routes"
  jq -n --arg h "$HEAD" '{headRefOid: $h, url: "https://github.com/o/r/pull/7"}' > "$CASE/view.json"
  printf '{"login":"me"}' > "$CASE/user.txt"
  printf '%s' '{"data":{"addPullRequestReviewThreadReply":{"comment":{"url":"u"}}}}' > "$CASE/reply.json"
  printf '%s' '{"data":{"resolveReviewThread":{"thread":{"isResolved":true}}}}' > "$CASE/resolve.json"
  printf '%s' '{"id": 99, "html_url": "https://github.com/o/r/pull/7#pullrequestreview-99"}' > "$CASE/created.json"
  # a.js: lines 1-4 are on the diff (2 and 3 added); b.js is not in the PR
  printf '%s' '[{"filename":"a.js","status":"modified","patch":"@@ -1,2 +1,4 @@\n one\n+two\n+three\n four"}]' > "$CASE/files.json"
  route '^pr view 7 --json headRefOid,url$' 0 view.json
  route '^api user --jq \.login$' 0 user.txt
  route '^api --paginate repos/.*/pulls/7/files' 0 files.json
  route 'addPullRequestReviewThreadReply' 0 reply.json
  route 'resolveReviewThread' 0 resolve.json
}
route() { printf '%s\t%s\t%s\n' "$1" "$2" "$3" >> "$CASE/routes"; }
threads_are() { route 'reviewThreads' 0 "$1"; }   # comma-separated responses: before the post, after it
post_is() { route '^api --method POST repos/.*/pulls/7/reviews --input -$' "$1" "$2"; }
run() {
  out="$(cd "$CASE" && SDLC_GH="$STUB" STUB_GH_DIR="$CASE" SDLC_GH_TIMEOUT_MS=5000 SDLC_PUSH_WAIT_S=0 node "$CLI" "$@" 2>"$CASE/stderr")"
  code=$?
}
check() {
  local name="$1" want="$2" expr="$3"
  if [ "$code" -eq "$want" ] && node -e "const o = JSON.parse(process.argv[1]); process.exit(($expr) ? 0 : 1)" "$out" 2>/dev/null; then
    pass "$name"
  else
    fail "$name — exit $code, got: $out $(cat "$CASE/stderr")"
  fi
}
# posted <name> <js over `p`, the review POSTed on stdin>
posted() {
  if node -e '
    const fs = require("fs"); const raw = fs.readFileSync(process.argv[1], "utf8").trim().split("\n");
    const p = JSON.parse(raw[raw.length - 1]); process.exit(('"$2"') ? 0 : 1)' "$CASE/calls.stdin" 2>/dev/null; then
    pass "$1"
  else
    fail "$1 — posted: $(cat "$CASE/calls.stdin" 2>/dev/null)"
  fi
}
calls_match() { if grep -qE -- "$2" "$CASE/calls"; then pass "$1"; else fail "$1 — calls: $(cat "$CASE/calls")"; fi; }
calls_lack() { if grep -qE -- "$2" "$CASE/calls"; then fail "$1 — calls: $(cat "$CASE/calls")"; else pass "$1"; fi; }

# key <location> <category> <title> — the ledger fingerprint
key() { node -e 'const { identity } = require(process.argv[1]); process.stdout.write(identity({ location: process.argv[2], category: process.argv[3], title: process.argv[4] }, "k").fingerprint)' "$CONV" "$1" "$2" "$3"; }
# thread <id> <resolved> <author> <key> [reply body] — one GraphQL thread node
thread() {
  jq -cn --arg id "$1" --argjson res "$2" --arg who "$3" --arg key "$4" --arg reply "${5:-}" '
    {id: $id, isResolved: $res, isOutdated: false, path: "a.js", line: 2, comments: {nodes: (
      [{databaseId: 1, author: {login: $who}, body: ("**x**\n\n<!-- sdlc:finding " + ({source: "review", key: $key} | tojson) + " -->")}]
      + (if $reply == "" then [] else [{databaseId: 2, author: {login: "me"}, body: $reply}] end))}}'
}
page() { printf '{"data":{"repository":{"pullRequest":{"reviewThreads":{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":[%s]}}}}}' "$1"; }

ROUND='{
  "n": 1, "name": "42", "branch": "feat/42-x", "date": "2026-12-02", "head_sha": "'"$HEAD"'", "reviewer": "me",
  "gate_status": "OPEN — need 1 more consecutive clean round(s)", "tier": "STANDARD", "tier_source": "classifier",
  "summary": "Adds x. Two findings.",
  "ac_results": [{"ac": "#1 The widget renders", "verdict": "satisfied", "evidence": "a.js:2"}],
  "findings": [
    {"severity": "HIGH", "in_scope": true, "title": "Null deref on empty input", "location": "a.js:2", "category": "correctness", "description": "Crashes.", "recommendation": "Guard it."},
    {"severity": "MEDIUM", "in_scope": true, "title": "Leaks a handle", "location": "b.js:50", "category": "correctness", "description": "Leak.", "recommendation": "Close it."},
    {"severity": "LOW", "in_scope": true, "title": "Rename tmp", "location": "a.js:3", "category": "maintainability", "description": "Name.", "recommendation": "Rename."},
    {"severity": "HIGH", "in_scope": false, "title": "Old bug", "location": "a.js:1", "category": "correctness", "description": "Old.", "recommendation": "Later."}
  ]
}'
K_HIGH="$(key a.js:2 correctness 'Null deref on empty input')"
K_MED="$(key b.js:50 correctness 'Leaks a handle')"
K_LOW="$(key a.js:3 maintainability 'Rename tmp')"

# --- round 1: one review, inline where the diff allows ----------------------------------------
newcase
page '' > "$CASE/t0.json"; page "$(thread PRRT_low false me "$K_LOW")" > "$CASE/t1.json"
threads_are t0.json,t1.json; post_is 0 created.json
run sync --pr 7 --head "$HEAD" --source review <<< "$ROUND"
check "sync posts one review and reports what went where" 0 \
  'o.review_id === 99 && o.url.endsWith("pullrequestreview-99") && o.posted.length === 2 && o.in_body.length === 1 && o.advisory_resolved.length === 1'
posted "the review is a COMMENT at the head commit" 'p.event === "COMMENT" && p.commit_id === "'"$HEAD"'"'
posted "in-scope findings on diff lines become inline comments with severity, id, title and recommendation" \
  'p.comments.length === 2 && p.comments[0].path === "a.js" && p.comments[0].line === 2 && p.comments[0].side === "RIGHT"
   && p.comments[0].body.includes("[HIGH] HIGH-001: Null deref on empty input") && p.comments[0].body.includes("Guard it.")
   && p.comments[0].body.includes("'"$K_HIGH"'")'
posted "a finding off the diff goes in the summary, not a thread" 'p.body.includes("MEDIUM-001: Leaks a handle") && p.comments.every((c) => c.path !== "b.js")'
posted "an out-of-scope finding is never posted" '!p.body.includes("Old bug") && p.comments.every((c) => !c.body.includes("Old bug"))'
posted "the summary carries round, verdict, gate status, counts and the advisory list" \
  'p.body.includes("round 1") && p.body.includes("🚫 BLOCKED") && p.body.includes("OPEN — need 1 more") && p.body.includes("LOW-001: Rename tmp")'
posted "the summary carries the machine-readable round record" \
  '(() => { const m = /<!-- sdlc:review-round (\{[\s\S]*?\}) -->/.exec(p.body); const r = JSON.parse(m[1]);
     return r.n === 1 && r.verdict === "🚫 BLOCKED" && r.reviewed_sha === "'"$HEAD"'" && r.in_scope_findings.length === 3
       && r.advisory.length === 1 && r.ac_results[0].n === 1 && r.ac_results[0].verdict === "satisfied"; })()'
calls_match "with advisoryThreads resolve, the new LOW thread gets the advisory reply" 'threadId=PRRT_low -f body=Leaving as is \(LOW, below the fix threshold\)'
calls_match "and is resolved" 'threadId=PRRT_low -f query=mutation.*resolveReviewThread'

newcase
page '' > "$CASE/t0.json"; threads_are t0.json; post_is 0 created.json
run sync --pr 7 --head "$HEAD" --source review --advisory open <<< "$ROUND"
check "with advisoryThreads open, a LOW thread stays open" 0 'o.posted.length === 2 && o.advisory_resolved.length === 0'
calls_lack "and gets no reply" 'addPullRequestReviewThreadReply|resolveReviewThread'

# --- round 2: resolve only on a verified fix --------------------------------------------------
newcase
jq -n --arg h "$K_HIGH" --arg m "$K_MED" '{schema_version: 1, target: "feat/42-x", rounds: [
  {round: 1, gate: "Gate 1", clean: false, findings: [{fingerprint: $h, status: "OPEN"}, {fingerprint: $m, status: "OPEN"}]},
  {round: 2, gate: "Gate 1", clean: true, verified: [$h], findings: [
    {fingerprint: $h, status: "RESOLVED", verified: true}, {fingerprint: $m, status: "RESOLVED", verified: false}]}]}' > "$CASE/ledger.json"
page "$(thread PRRT_high false me "$K_HIGH"),$(thread PRRT_med false me "$K_MED"),$(thread PRRT_other false someone "$K_MED")" > "$CASE/t0.json"
threads_are t0.json; post_is 0 created.json
run sync --pr 7 --head "$HEAD" --source review --ledger "$CASE/ledger.json" <<< "$(printf '%s' "$ROUND" | jq '.n = 2 | .findings = [] | .gate_status = "LOCKED — ready for Gate 2 (PR peer review)"')"
check "a verified fix resolves its thread; an unverified one stays open" 0 \
  'o.resolved.length === 1 && o.resolved[0] === "PRRT_high" && o.unverified.length === 1 && o.unverified[0] === "PRRT_med"'
calls_match "the verified thread is answered 'Fixed in <sha>.'" 'threadId=PRRT_high -f body=Fixed in abcdef12\.'
calls_match "and resolved" 'threadId=PRRT_high -f query=mutation.*resolveReviewThread'
calls_match "once Gate 1 locks, the unverified thread asks the author to check and resolve it" 'threadId=PRRT_med -f body=Gate 1 locked at abcdef12 without a round verifying this fix'
calls_lack "the unverified thread is never resolved" 'threadId=PRRT_med -f query=mutation.*resolveReviewThread'
calls_lack "another author's thread is never touched" 'PRRT_other'
posted "a clean round still posts its record" 'p.comments.length === 0 && /<!-- sdlc:review-round /.test(p.body)'

newcase
jq -n --arg m "$K_MED" '{schema_version: 1, target: "feat/42-x", rounds: [
  {round: 1, gate: "Gate 1", clean: false, findings: [{fingerprint: $m, status: "DECLINED"}]},
  {round: 2, gate: "Gate 1", clean: true, verified: [], findings: []}],
  declined: [{fingerprint: $m, file: "b.js", category: "general", title: "Leaks a handle", reason: "needs two writers at once", round: 1}]}' > "$CASE/ledger.json"
page "$(thread PRRT_med false me "$K_MED")" > "$CASE/t0.json"
threads_are t0.json; post_is 0 created.json
run sync --pr 7 --head "$HEAD" --source review --ledger "$CASE/ledger.json" <<< "$(printf '%s' "$ROUND" | jq '.n = 2 | .findings = []')"
check "a declined finding's thread is resolved as declined, never as fixed" 0 \
  'o.declined.length === 1 && o.declined[0] === "PRRT_med" && o.resolved.length === 0 && o.unverified.length === 0'
calls_match "the declined thread is answered with the reason" 'threadId=PRRT_med -f body=Declined: not reachable in normal use \(needs two writers at once\)\.'
calls_match "and resolved" 'threadId=PRRT_med -f query=mutation.*resolveReviewThread'
posted "the summary counts it as declined" 'p.body.includes("1 declined")'

newcase
jq -n --arg m "$K_MED" '{schema_version: 1, target: "feat/42-x-part-2", rounds: [
  {round: 1, target: "feat/42-x-part-2", gate: "Gate 1", clean: false, findings: [{fingerprint: $m, status: "OPEN"}]},
  {round: 2, target: "feat/42-x-part-2", gate: "Gate 1", clean: true, verified: [], findings: [{fingerprint: $m, status: "RESOLVED", verified: false}]}],
  declined: [{fingerprint: $m, file: "b.js", category: "general", title: "Leaks a handle", reason: "part 1 reason", round: 1, target: "feat/42-x"}]}' > "$CASE/ledger.json"
page "$(thread PRRT_med false me "$K_MED")" > "$CASE/t0.json"
threads_are t0.json; post_is 0 created.json
run sync --pr 7 --head "$HEAD" --source review --ledger "$CASE/ledger.json" <<< "$(printf '%s' "$ROUND" | jq '.n = 2 | .findings = []')"
check "a decline on another branch never resolves this branch's thread" 0 'o.declined.length === 0 && o.unverified.length === 1'

newcase
jq -n --arg h "$K_HIGH" '{schema_version: 1, target: "feat/42-x", rounds: [{round: 2, gate: "Gate 1", clean: true, verified: [$h], findings: [{fingerprint: $h, status: "RESOLVED", verified: true}]}]}' > "$CASE/ledger.json"
page "$(thread PRRT_lead false lead "$K_HIGH" | jq -c '.comments.nodes[0].authorAssociation = "MEMBER"')" > "$CASE/t0.json"
threads_are t0.json; post_is 0 created.json
run sync --pr 7 --head "$HEAD" --source review --ledger "$CASE/ledger.json" <<< "$(printf '%s' "$ROUND" | jq '.n = 2 | .findings = []')"
check "a verified fix resolves the thread a trusted teammate's sdlc run started" 0 'o.resolved.length === 1 && o.resolved[0] === "PRRT_lead"'

newcase
page "$(thread PRRT_med false me "$K_MED" 'Not reported in round 2 <!-- sdlc:unverified {"round":2} -->')" > "$CASE/t0.json"
threads_are t0.json; post_is 0 created.json
printf '%s' '{"schema_version":1,"rounds":[]}' > "$CASE/ledger.json"
run sync --pr 7 --head "$HEAD" --source review --ledger "$CASE/ledger.json" <<< "$(printf '%s' "$ROUND" | jq '.n = 3 | .findings = []')"
check "a thread already asked for verification is not asked again" 0 'o.unverified.length === 1'
calls_lack "no second verification reply" 'addPullRequestReviewThreadReply'

newcase
page "$(thread PRRT_high false me "$K_HIGH")" > "$CASE/t0.json"
threads_are t0.json; post_is 0 created.json
run sync --pr 7 --head "$HEAD" --source review <<< "$(printf '%s' "$ROUND" | jq '.n = 2 | .findings = [.findings[0]]')"
check "a finding still open keeps its thread and is not posted again" 0 'o.posted.length === 0 && o.kept.length === 1 && o.kept[0] === "PRRT_high"'
posted "the kept finding is not re-commented" 'p.comments.length === 0'

newcase
page "$(thread PRRT_high true me "$K_HIGH")" > "$CASE/t0.json"
threads_are t0.json; post_is 0 created.json
run sync --pr 7 --head "$HEAD" --source review <<< "$(printf '%s' "$ROUND" | jq '.n = 3 | .findings = [.findings[0]]')"
check "a finding back after its thread was resolved gets a new thread" 0 'o.posted.length === 1'

# --- failure modes ---------------------------------------------------------------------------
newcase
page '' > "$CASE/t0.json"; threads_are t0.json; post_is 0 created.json
run sync --pr 7 --head 0000000000000000000000000000000000000000 --source review <<< "$ROUND"
check "a --head that is not the PR head is refused" 2 '/not the PR head/.test(o.error)'
calls_lack "and nothing is posted" 'POST'

newcase
printf '%s\n' 'gh: Unprocessable Entity (HTTP 422): pull_request_review_thread.line must be part of the diff' > "$CASE/422.stderr"
page '' > "$CASE/t0.json"; threads_are t0.json
route '^api --method POST repos/.*/pulls/7/reviews --input -$' 1 422.stderr,created.json@0
run sync --pr 7 --head "$HEAD" --source review --advisory open <<< "$ROUND"
check "a 422 on the inline comments re-posts with every finding in the summary" 0 'o.posted.length === 0 && o.in_body.length === 3 && o.review_id === 99'
posted "the retry carries no inline comments" 'p.comments.length === 0 && p.body.includes("HIGH-001: Null deref on empty input")'

# big <count> <file> <line|off> <title chars> <recommendation chars> — a round of MEDIUM findings
big() {
  # shellcheck disable=SC2016  # the single-quoted program is JavaScript; its template literals are not shell
  node -e '
    const [n, where, tl, rl] = process.argv.slice(1); const pad = (s, k) => (s + " " + "x".repeat(k)).slice(0, Math.max(k, s.length));
    const findings = Array.from({ length: Number(n) }, (_, i) => ({ severity: "MEDIUM", in_scope: true, category: "correctness",
      title: pad(`Finding ${i}`, Number(tl)), location: where === "off" ? `b.js:${i + 10}` : `a.js:${where}`,
      description: "d", recommendation: "r".repeat(Number(rl)) }));
    process.stdout.write(JSON.stringify({ n: 1, name: "42", branch: "feat/42-x", date: "2026-12-02", head_sha: process.argv[5],
      reviewer: "me", gate_status: "OPEN — big", tier: "STANDARD", tier_source: "classifier", findings }));' "$1" "$2" "$3" "$4" "$HEAD"
}
record_of() { printf '%s' 'JSON.parse(/<!-- sdlc:review-round (\{[\s\S]*\}) -->/.exec(p.body)[1])'; }

newcase
page '' > "$CASE/t0.json"; threads_are t0.json; post_is 0 created.json
run sync --pr 7 --head "$HEAD" --source review --advisory open <<< "$(big 105 2 20 10)"
check "at most 100 findings become threads; the rest are listed in the summary" 0 'o.posted.length === 100 && o.in_body.length === 5'
posted "the review carries 100 inline comments" 'p.comments.length === 100 && /Finding 104/.test(p.body)'

newcase
page '' > "$CASE/t0.json"; threads_are t0.json; post_is 0 created.json
run sync --pr 7 --head "$HEAD" --source review <<< "$(big 120 off 20 600)"
check "a round too big for one body still posts" 0 'o.in_body.length === 120 && o.review_id === 99'
posted "the summary drops recommendations but lists every finding, and the record keeps all 120 without them" \
  'p.body.length <= 60000 && /Finding 0 /.test(p.body) && /Finding 119/.test(p.body) && !/rrrrrrrrrr/.test(p.body)
   && (() => { const r = '"$(record_of)"'; return r.in_scope_findings.length === 120 && r.in_scope_findings.every((f) => f.key && !("recommendation" in f)); })()'

newcase
page '' > "$CASE/t0.json"; threads_are t0.json; post_is 0 created.json
run sync --pr 7 --head "$HEAD" --source review <<< "$(big 170 off 100 600)"
check "past the limit even compact, the summary lists what fits" 0 'o.in_body.length === 170'
posted "and points to the record, which keeps every finding" \
  'p.body.length <= 60000 && /more, each in this round.s record/.test(p.body) && '"$(record_of)"'.in_scope_findings.length === 170'

newcase
printf '%s\n' 'gh: Body is too long (maximum is 65536 characters) (HTTP 422)' > "$CASE/long.stderr"
page '' > "$CASE/t0.json"; threads_are t0.json
route '^api --method POST repos/.*/pulls/7/reviews --input -$' 1 long.stderr,created.json@0
run sync --pr 7 --head "$HEAD" --source review <<< "$ROUND"
check "a body-length 422 is reported, never taken for a bad line" 2 '/too long/.test(o.error)'
if [ "$(grep -c 'pulls/7/reviews --input' "$CASE/calls")" -eq 1 ]; then pass "a too-long body is not re-posted bigger"; else fail "a too-long body was re-posted"; fi

newcase
run sync --pr 7 --head "$HEAD" --source bogus <<< '{}'
check "an unknown source is refused" 2 '/--source/.test(o.error)'

# --- records ---------------------------------------------------------------------------------
newcase
rec() { printf '<!-- sdlc:review-round %s -->' "$1" | jq -Rs .; }
cat > "$CASE/reviews.json" <<JSON
[{"id": 1, "html_url": "u1", "commit_id": "$HEAD", "author_association": "OWNER", "user": {"login": "me"}, "body": $(rec '{"v":1,"n":1,"verdict":"x"}')},
 {"id": 2, "html_url": "u2", "commit_id": "$HEAD", "author_association": "NONE", "user": {"login": "drive-by"}, "body": $(rec '{"v":1,"n":2,"verdict":"forged"}')},
 {"id": 3, "html_url": "u3", "commit_id": "$HEAD", "author_association": "COLLABORATOR", "user": {"login": "me"}, "body": "plain review"}]
JSON
route '^api --paginate repos/.*/pulls/7/reviews' 0 reviews.json
run records --pr 7 --kind review-round
check "records keeps trusted markers only, with the review's url and commit" 0 \
  'o.records.length === 1 && o.records[0].n === 1 && o.records[0].url === "u1" && o.records[0].commit_id === "'"$HEAD"'"'

# --- override: the PR's record of a round, overridden ------------------------------------------
newcase
rec2() { jq -cn --arg b "<!-- sdlc:review-round $1 -->" '{id: 5, html_url: "u5", commit_id: "x", author_association: "OWNER", user: {login: "me"}, body: $b}'; }
printf '[%s]' "$(rec2 '{"v":1,"n":4,"verdict":"⚠️ CHANGES REQUESTED","gate_status":"OPEN — need 1 more","reviewed_sha":"'"$HEAD"'","in_scope_findings":[{"id":"MEDIUM-001","severity":"MEDIUM","title":"Leak","location":"a.js:2"}],"advisory":[]}')" > "$CASE/reviews.json"
route '^api --paginate repos/.*/pulls/7/reviews' 0 reviews.json
post_is 0 created.json
run override --pr 7 <<< '{"round": 4, "reviewer": "me", "reason": "accepted for the demo", "findings": [{"id": "MEDIUM-001", "title": "Leak"}]}'
check "override posts the round's record again, OVERRIDDEN with the reason" 0 'o.gate_status === "OVERRIDDEN — accepted for the demo" && o.review_id === 99'
posted "the override review is summary-only and keeps the round's findings" \
  'p.comments.length === 0 && p.event === "COMMENT" && p.commit_id === "'"$HEAD"'" && (() => { const r = JSON.parse(/<!-- sdlc:review-round (\{[\s\S]*?\}) -->/.exec(p.body)[1]);
     return r.n === 4 && r.gate_status === "OVERRIDDEN — accepted for the demo" && r.overridden.findings[0].id === "MEDIUM-001" && r.in_scope_findings.length === 1 && !("review_id" in r); })()'

newcase
printf '[%s]' "$(rec2 '{"v":1,"n":4,"gate_status":"OPEN","in_scope_findings":[{"id":"MEDIUM-001"}]}')" > "$CASE/reviews.json"
route '^api --paginate repos/.*/pulls/7/reviews' 0 reviews.json
run override --pr 7 <<< '{"round": 4, "reviewer": "me", "reason": "x", "findings": [{"id": "HIGH-009", "title": "?"}]}'
check "override refuses a finding id the round does not have" 2 '/HIGH-009/.test(o.error)'
run override --pr 7 <<< '{"round": 5, "reviewer": "me", "reason": "x", "findings": []}'
check "override refuses a round the PR has no record of" 2 '/round 5/.test(o.error)'

newcase
page "$(thread PRRT_med false me "$K_MED")" > "$CASE/t0.json"
threads_are t0.json; post_is 0 created.json
run sync --pr 7 --head "$HEAD" --source review <<< "$(printf '%s' "$ROUND" | jq '.n = 2 | .findings = []')"
calls_match "before the lock, an unverified thread is told the next round re-checks it" 'threadId=PRRT_med -f body=Not reported in round 2, but no round has verified the fix yet'
newcase
page "$(thread PRRT_med false me "$K_MED" 'Not reported in round 2 <!-- sdlc:unverified {"round":2} -->')" > "$CASE/t0.json"
threads_are t0.json; post_is 0 created.json
run sync --pr 7 --head "$HEAD" --source review <<< "$(printf '%s' "$ROUND" | jq '.n = 3 | .findings = [] | .gate_status = "LOCKED — ready"')"
calls_match "an unverified thread asked before the lock is asked once more at the lock" 'threadId=PRRT_med -f body=Gate 1 locked at'

newcase
printf '%s\n' 'gh: Bad Gateway (HTTP 502)' > "$CASE/502.stderr"
page '' > "$CASE/t0.json"; threads_are t0.json
route '^api --method POST repos/.*/pulls/7/reviews --input -$' 1 502.stderr,created.json@0
run sync --pr 7 --head "$HEAD" --source review <<< "$ROUND"
check "a failure other than a 422 is reported, not re-posted" 2 '/HTTP 502/.test(o.error)'
if [ "$(grep -c 'pulls/7/reviews --input' "$CASE/calls")" -eq 1 ]; then pass "only one POST was made"; else fail "the review was posted twice"; fi

newcase
printf '[%s]' "$(rec2 '{"v":1,"n":4,"gate_status":"OPEN — need 1 more","reviewed_sha":"'"$HEAD"'","in_scope_findings":[{"id":"MEDIUM-001","key":"'"$K_MED"'","severity":"MEDIUM","title":"Leak","location":"b.js:50"}],"advisory":[]}')" > "$CASE/reviews.json"
route '^api --paginate repos/.*/pulls/7/reviews' 0 reviews.json
page "$(thread PRRT_med false me "$K_MED"),$(thread PRRT_high false me "$K_HIGH")" > "$CASE/t0.json"; threads_are t0.json
post_is 0 created.json
run override --pr 7 <<< '{"round": 4, "reviewer": "lead", "reason": "accepted for the demo", "findings": [{"id": "MEDIUM-001", "title": "Leak"}]}'
check "override resolves the overridden finding's thread with the reason" 0 'o.resolved.length === 1 && o.resolved[0] === "PRRT_med"'
calls_match "the thread is told who overrode it and why" 'threadId=PRRT_med -f body=Overridden by @lead: accepted for the demo\.'
calls_lack "another finding's thread is left alone" 'threadId=PRRT_high'

echo
echo "pr-threads: $((total - fails))/$total passed"
[ "$fails" -eq 0 ]
