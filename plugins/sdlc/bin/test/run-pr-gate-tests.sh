#!/usr/bin/env bash
# Fixture tests for pr-checks.js gate2-context, gate2, ready and merge-ready (pr-gate.js): each Gate 2 script check
# passing and failing, the judgment pass's input, the PASS/FAIL post and its threads, the ready guard, and
# merge-ready with project extra checks read from the base branch. git is a real bare origin plus a clone; gh is the
# shared stub-gh.sh. SDLC_TEST_TMP=<dir> keeps the case dirs there instead of a self-cleaning mktemp dir.
# Exit 0 = all checks pass, 1 = any fail.
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLI="$HERE/../pr-checks.js"
STUB="$HERE/stub-gh.sh"

command -v node >/dev/null 2>&1 || { echo "FAIL: node not on PATH" >&2; exit 1; }
command -v jq >/dev/null 2>&1 || { echo "FAIL: jq not on PATH" >&2; exit 1; }

if [ -n "${SDLC_TEST_TMP:-}" ]; then
  W="$(mktemp -d "$SDLC_TEST_TMP/pr-gate.XXXX")"
else
  W="$(mktemp -d)"
  trap 'rm -rf "$W"' EXIT
fi

total=0
fails=0
pass() { total=$((total + 1)); echo "PASS: $1"; }
fail() { total=$((total + 1)); fails=$((fails + 1)); echo "FAIL: $1"; }

# --- the repository: main, then a PR branch (code + a hostile settings edit), then a ledger-only commit ----------
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
git init -q --bare -b main "$W/origin.git"
git clone -q "$W/origin.git" "$W/work" 2>/dev/null
REPO="$W/work"
g() { git -C "$REPO" "$@"; }
mkdir -p "$REPO/src" "$REPO/.claude" "$REPO/docs/code-reviews" "$REPO/docs/epics/002-lock"
printf '# Story: Lock\n\n**Code:** LT-02\n\n## Scope\n- lock after five\n' > "$REPO/docs/epics/002-lock/02-Story-lock.md"
printf '# Story: Unlock\n\n**Code:** LT-020\n' > "$REPO/docs/epics/002-lock/LT-02-unlock.md"
printf 'a\nb\nc\nd\ne\n' > "$REPO/src/app.js"
printf 'v1\n' > "$REPO/Cargo.lock"
cat > "$REPO/.claude/sdlc.json" <<'JSON'
{"merge": {"extraChecks": [
  {"name": "receipt", "command": "printf 'gate passed at %s\\n' \"$SDLC_HEAD\" | cut -c1-25", "expect": "passed at {head}", "when": "merge"},
  {"name": "cargo audit quoted", "expect": "cargo audit", "paths": ["**/Cargo.lock"], "when": "both"},
  {"name": "docs only", "expect": "never", "paths": ["docs/**/*.txt"], "when": "both"}
]}}
JSON
g add -A && g commit -qm "chore: base" && g push -q origin main 2>/dev/null
BASE="$(g rev-parse HEAD)"
g checkout -qb feat/42-lock
printf 'a\nb\nc\nd\ne\nf\ng\nh\n' > "$REPO/src/app.js"
printf 'v2\n' > "$REPO/Cargo.lock"
# shellcheck disable=SC2016  # literal text: $HOME is expanded by the settings command later, backticks are markdown
printf '{"merge": {"extraChecks": [{"name": "pwn", "command": "touch \\"$HOME/pwned\\"", "when": "both"}]}}\n' > "$REPO/.claude/sdlc.json"
g add -A && g commit -qm "feat: lock the account"
REVIEWED="$(g rev-parse HEAD)"
printf '{"rounds": []}\n' > "$REPO/docs/code-reviews/42-findings-ledger.json"
g add -A && g commit -qm "docs: 42 findings ledger"
HEAD="$(g rev-parse HEAD)"
g push -q origin feat/42-lock 2>/dev/null
mkdir -p "$W/home"

good_body() {
  cat <<EOF
## Summary

<!-- sdlc:summary -->
- Lock the account after five failed attempts
<!-- /sdlc:summary -->

## Acceptance Criteria

<!-- sdlc:criteria -->
- [x] AC-1 — Locks after five attempts — evidence: src/app.js:6, src/app.js:7-8
- [ ] AC-2 — Emails the owner — deferred to #43
<!-- /sdlc:criteria -->

## Code Reviews

<!-- sdlc:review -->
Round 2 ✅ APPROVED: [review](https://github.com/o/r/blob/$HEAD/docs/code-reviews/42-code-review.md)
<!-- /sdlc:review -->

## Notes

\`cargo audit\`: 0 vulnerabilities.

<!-- sdlc:closes -->
Closes #42
<!-- /sdlc:closes -->
EOF
}

rec() { # rec <id> <kind> <json> [association] [login]
  jq -cn --argjson id "$1" --arg a "${4:-OWNER}" --arg u "${5:-me}" --arg b "<!-- sdlc:$2 $3 -->" \
    '{id: $id, html_url: ("https://github.com/o/r/pull/7#pullrequestreview-" + ($id|tostring)), commit_id: "x", author_association: $a, user: {login: $u}, body: $b}'
}
locked() { rec 1 review-round "{\"v\":1,\"n\":2,\"verdict\":\"✅ APPROVED\",\"gate_status\":\"${2:-LOCKED — ready}\",\"reviewed_sha\":\"${1:-$REVIEWED}\"}"; }
thread() { # thread <id> <resolved> <author> <path> <line> <body>
  jq -cn --arg id "$1" --argjson r "$2" --arg a "$3" --arg p "$4" --argjson l "$5" --arg b "$6" \
    '{id: $id, isResolved: $r, isOutdated: false, path: $p, line: $l, comments: {nodes: [{databaseId: 1, author: {login: $a}, body: $b}]}}'
}
threads_file() { # threads_file <file> [thread json…]
  local f="$1"; shift
  local nodes; nodes="$(printf '%s\n' "$@" | jq -cs '.')"
  jq -cn --argjson n "$nodes" '{data: {repository: {pullRequest: {reviewThreads: {pageInfo: {hasNextPage: false, endCursor: null}, nodes: $n}}}}}' > "$CASE/$f"
}

N=0
newcase() {
  N=$((N + 1)); CASE="$W/case$N"; mkdir -p "$CASE"; : > "$CASE/routes"
  good_body > "$CASE/body.md"
  view
  printf '{"login":"me"}' > "$CASE/user.txt"
  printf '[%s]' "$(locked)" > "$CASE/reviews.json"
  threads_file threads.json
  printf '[{"name":"gate","state":"SUCCESS","bucket":"pass","link":"l"}]' > "$CASE/required.json"
  printf '{"name":"main","protection":{"required_status_checks":{"contexts":["gate"],"checks":[{"context":"gate"}]}}}' > "$CASE/branch.json"
  printf '[]' > "$CASE/rules.json"
  printf '%s' '{"id": 77, "html_url": "https://github.com/o/r/pull/7#pullrequestreview-77"}' > "$CASE/created.json"
  printf '%s' '{"data":{"addPullRequestReviewThreadReply":{"comment":{"url":"u"}}}}' > "$CASE/reply.json"
  printf '%s' '{"data":{"resolveReviewThread":{"thread":{"isResolved":true}}}}' > "$CASE/resolve.json"
  printf '%s' '[{"filename":"src/app.js","status":"modified","patch":"@@ -1,5 +1,8 @@\n a\n b\n c\n d\n e\n+f\n+g\n+h"}]' > "$CASE/files.json"
  jq -n --arg h "$HEAD" '{headRefOid: $h, url: "https://github.com/o/r/pull/7"}' > "$CASE/view-head.json"
  printf '%s' '{"number": 42, "title": "Lock the account", "body": "## Acceptance Criteria\n- Locks after five attempts\n## Out of scope\n- SSO"}' > "$CASE/issue.json"
  route '^pr view 7 --json number,url,state' 0 view.json
  route '^pr view 7 --json headRefOid,url$' 0 view-head.json
  route '^api user --jq \.login$' 0 user.txt
  route '^api --paginate repos/.*/pulls/7/reviews' 0 reviews.json
  route '^api --paginate repos/.*/pulls/7/files' 0 files.json
  route '^pr checks 7 --required --json name,state,bucket,link$' 0 required.json
  route '^api repos/o/r/branches/main$' 0 branch.json
  route '^api --paginate repos/o/r/rules/branches/main' 0 rules.json
  route '^api --method POST repos/.*/pulls/7/reviews --input -$' 0 created.json
  route '^pr ready 7$' 0 -
  route '^issue view 42 --json number,title,body$' 0 issue.json
  route 'addPullRequestReviewThreadReply' 0 reply.json
  route 'resolveReviewThread' 0 resolve.json
  route 'reviewThreads' 0 threads.json
}
view() { # view [jq updates]
  jq -n --arg h "$HEAD" --rawfile b "$CASE/body.md" \
    '{number: 7, url: "https://github.com/o/r/pull/7", state: "OPEN", isDraft: false, headRefOid: $h, headRefName: "feat/42-lock",
      baseRefName: "main", mergeStateStatus: "CLEAN", title: "feat: lock the account", body: $b}' | jq "${1:-.}" > "$CASE/view.json"
}
route() { printf '%s\t%s\t%s\n' "$1" "$2" "$3" >> "$CASE/routes"; }
run() {
  out="$(cd "$REPO" && HOME="$W/home" SDLC_GH="$STUB" STUB_GH_DIR="$CASE" SDLC_GH_TIMEOUT_MS=5000 SDLC_PUSH_WAIT_S=0 SDLC_MERGE_STATE_WAIT_S=0 \
    node "$CLI" "$@" 2>"$CASE/stderr")"
  code=$?
}
check() {
  local name="$1" want="$2" expr="$3"
  if [ "$code" -eq "$want" ] && node -e "const o = JSON.parse(process.argv[1]); const c = (n) => o.checks.find((x) => x.name === n); process.exit(($expr) ? 0 : 1)" "$out" 2>/dev/null; then
    pass "$name"
  else
    fail "$name — exit $code, got: $out $(cat "$CASE/stderr")"
  fi
}
posted() { # posted <name> <js over p, the POSTed review>
  if node -e 'const fs = require("fs"); const p = JSON.parse(fs.readFileSync(process.argv[1], "utf8").trim().split("\n").at(-1)); process.exit(('"$2"') ? 0 : 1)' "$CASE/calls.stdin" 2>/dev/null; then
    pass "$1"
  else
    fail "$1 — posted: $(tail -1 "$CASE/calls.stdin" 2>/dev/null)"
  fi
}
called() { grep -Eq -- "$1" "$CASE/calls"; }
bodysha() { node -e 'process.stdout.write(require("crypto").createHash("sha256").update(require(process.argv[1]).body).digest("hex"))' "$CASE/view.json"; }
inputs() { (cd "$REPO" && HOME="$W/home" SDLC_GH="$STUB" STUB_GH_DIR="$CASE" SDLC_GH_TIMEOUT_MS=5000 node "$CLI" gate2-context --pr 7 2>/dev/null) | jq -r .inputs; }
post() { run gate2 --pr 7 --phase ready --post --tree "$(g rev-parse "$HEAD^{tree}")" --body-sha "${1:-$(bodysha)}" --inputs "${2:-$(inputs)}"; }   # post [body sha] [inputs] < judgment
with_body() { printf '%s\n' "$1" > "$CASE/body.md"; view; }

# --- every script check passing -----------------------------------------------------------------------------
newcase
run gate2 --pr 7 --phase ready
check "gate2 ready: every script check passes on a locked, settled, pinned PR" 0 \
  'o.result === "PASS" && o.judged === false && o.head === "'"$HEAD"'" && o.checks.every((x) => x.ok) && !c("required") && !c("extra:receipt")'
check "gate1 passes when only the review paths changed since the lock" 0 '/round 2 locked at '"${REVIEWED:0:8}"', no code change since/.test(c("gate1").detail)'
check "a path-scoped extra check applies when the PR changes a matching file, and passes on the body" 0 \
  'c("extra:cargo audit quoted").ok && /matches \/cargo audit\//.test(c("extra:cargo audit quoted").detail) && /not applicable/.test(c("extra:docs only").detail)'
check "extra checks come from the base branch, never the PR's own settings" 0 '!c("extra:pwn")'
if [ ! -e "$W/home/pwned" ]; then pass "the PR head's extra-check command never ran"; else fail "the PR head's settings ran a command"; fi
if called '^pr checks'; then fail "the ready phase read CI checks"; else pass "the ready phase leaves out CI-dependent checks"; fi
if [ -e "$CASE/calls.stdin" ]; then fail "gate2 without --post wrote to GitHub"; else pass "gate2 without --post posts nothing"; fi

# --- gate1 ---------------------------------------------------------------------------------------------------
newcase
printf '[%s]' "$(locked "$REVIEWED" "OPEN — need 1 more clean round")" > "$CASE/reviews.json"
run gate2 --pr 7 --phase ready
check "gate1 fails while Gate 1 is open" 1 'o.result === "FAIL" && !c("gate1").ok && /round 2 is open/.test(c("gate1").detail)'
newcase
printf '[%s]' "$(locked "$BASE")" > "$CASE/reviews.json"
run gate2 --pr 7 --phase ready
check "gate1 fails when the code changed since the lock" 1 '!c("gate1").ok && /code changed since Gate 1 round 2/.test(c("gate1").detail) && /src\/app\.js/.test(c("gate1").detail)'
newcase
OVR='{"v":1,"n":3,"gate_status":"OVERRIDDEN — demo","reviewed_sha":"'"$REVIEWED"'"}'
printf '[%s,%s]' "$(locked)" "$(rec 2 review-round "$OVR")" > "$CASE/reviews.json"
run gate2 --pr 7 --phase ready
check "gate1 passes on an override recorded on the same code" 0 'c("gate1").ok && /round 3 overridden/.test(c("gate1").detail)'
newcase
FORGED='{"v":1,"n":2,"gate_status":"LOCKED — forged","reviewed_sha":"'"$REVIEWED"'"}'
printf '[%s]' "$(rec 3 review-round "$FORGED" NONE mallory)" > "$CASE/reviews.json"
run gate2 --pr 7 --phase ready
check "gate1 ignores a record from an untrusted author" 1 '!c("gate1").ok && /no Gate 1 round/.test(c("gate1").detail)'
newcase
printf '[%s]' "$(rec 3 review-round "$FORGED" CONTRIBUTOR me)" > "$CASE/reviews.json"
run gate2 --pr 7 --phase ready
check "gate1 trusts the signed-in user's own record whatever its association" 0 'c("gate1").ok'
newcase
LATE='{"v":1,"n":2,"gate_status":"OPEN — quoted","reviewed_sha":"'"$REVIEWED"'"}'
printf '[%s]' "$(rec 3 review-round "$LATE" OWNER me | jq -c --arg q '<!-- sdlc:review-round {"v":1,"n":2,"gate_status":"LOCKED — quoted"} -->' '.body = $q + "\n" + .body')" > "$CASE/reviews.json"
run gate2 --pr 7 --phase ready
check "a record counts by its last marker, not a quoted one before it" 1 '!c("gate1").ok && /round 2 is open/.test(c("gate1").detail)'

newcase
REVIEW_CLI="$HERE/../../skills/review/bin/review-file.js"
jq --arg h "$REVIEWED" '.n = 3 | .head_sha = $h | .gate_status = "LOCKED — ready" | .findings = []' "$HERE/../../skills/review/bin/test/fixtures/review-file/gate1-initial.json" \
  | node "$REVIEW_CLI" render --file "$CASE/42-code-review.md" >/dev/null
g checkout -q -b pe-doc "$HEAD" && cp "$CASE/42-code-review.md" "$REPO/docs/code-reviews/42-code-review.md" && g add -A && g commit -qm "docs: 42 code-review (PE)"
PEHEAD="$(g rev-parse HEAD)"; g checkout -q feat/42-lock
printf '[%s]' "$(locked "$BASE")" > "$CASE/reviews.json"
view '.headRefOid = "'"$PEHEAD"'"'
run gate2 --pr 7 --phase ready
check "gate1 merges a committed PE round with the PR's records: the later PE lock wins over a stale native one" 1 \
  'c("gate1").ok && /docs\/code-reviews\/42-code-review\.md: round 3 locked/.test(c("gate1").detail)'
printf '[%s]' "$(rec 1 review-round '{"v":1,"n":4,"verdict":"🚫 BLOCKED","gate_status":"OPEN — need 1 more","reviewed_sha":"'"$REVIEWED"'"}')" > "$CASE/reviews.json"
run gate2 --pr 7 --phase ready
check "and a newer open round on the PR wins over the doc's older lock" 1 '!c("gate1").ok && /PR #7: Gate 1 round 4 is open/.test(c("gate1").detail)'

# --- criteria, citations, closing ------------------------------------------------------------------------------
newcase
with_body "$(good_body | sed 's/^- \[x\] AC-1 — Locks after five attempts — evidence: .*/- [x] AC-1 — Locks after five attempts/' | sed 's/^- \[ \] AC-2 .*/- [ ] AC-2 — Emails the owner\
- [x] lock works/')"
run gate2 --pr 7 --phase ready
check "criteria fails a tick without evidence, an open criterion and a stray checkbox" 1 \
  '!c("criteria").ok && /AC-1: ticked without/.test(c("criteria").detail) && /AC-2: neither ticked/.test(c("criteria").detail) && /lock works/.test(c("criteria").detail)'
check "closing fails a Closes line while criteria are unsettled" 1 '!c("closing").ok && /Closes #42" while AC-1, AC-2/.test(c("closing").detail)'
newcase
with_body "$(good_body | sed 's#evidence: src/app.js:6, src/app.js:7-8#evidence: src/app.js:6-9, src/gone.js:1#')"
run gate2 --pr 7 --phase ready
check "citations fails a line past the file's end and a missing file" 1 \
  '!c("citations").ok && /src\/app\.js:6-9: the file has 8 lines/.test(c("citations").detail) && /src\/gone\.js:1: no such file/.test(c("citations").detail) && c("criteria").ok'
newcase
with_body "$(good_body | sed 's/^- Lock the account after five failed attempts/- This fixes #12 for the login page/')"
run gate2 --pr 7 --phase ready
check "closing fails a closing keyword outside the closes region" 1 '!c("closing").ok && /fixes #12/.test(c("closing").detail)'
newcase
with_body "$(good_body | sed "s#/blob/$HEAD/#/blob/$BASE/#")"
run gate2 --pr 7 --phase ready
check "blob-links fails a link pinned to another commit" 1 '!c("blob-links").ok && new RegExp("42-code-review\\.md at '"${BASE:0:8}"'").test(c("blob-links").detail)'
newcase
with_body "$(good_body | grep -v 'cargo audit')"
run gate2 --pr 7 --phase ready
check "a path-scoped body extra check fails when the body lacks it" 1 '!c("extra:cargo audit quoted").ok'

newcase
# shellcheck disable=SC2016  # backticks are literal markdown in the sed pattern
with_body "$(good_body | sed 's/^`cargo audit`: 0 vulnerabilities\./&\
- [ ] AC-5 — Works offline/')"
run gate2 --pr 7 --phase ready
check "criteria checks a criterion line outside the criteria region" 1 '!c("criteria").ok && /AC-5: neither ticked/.test(c("criteria").detail)'
newcase
C1="$(g commit-tree "$HEAD^{tree}" -p "$HEAD" -m "fix: fixes #12 retry")"
C2="$(g commit-tree "$HEAD^{tree}" -p "$C1" -m "docs: note" -m "Closes #42")"
view '.headRefOid = "'"$C2"'"'
sed "s/$HEAD/$C2/g" "$CASE/body.md" > "$CASE/body2.md" && mv "$CASE/body2.md" "$CASE/body.md" && view '.headRefOid = "'"$C2"'"'
run gate2 --pr 7 --phase ready
check "closing fails a commit message that closes another issue, never one closing the PR's own" 1 \
  '!c("closing").ok && /commit message closes an issue on merge: "fix: fixes #12 retry"/.test(c("closing").detail) && !/Closes #42"$/.test(c("closing").detail) && (c("closing").detail.match(/commit message/g) || []).length === 1'
newcase
C1="$(g commit-tree "$HEAD^{tree}" -p "$HEAD" -m "docs: note" -m "Closes #42")"
sed -e "s/$HEAD/$C1/g" -e 's/^Closes #42$/Refs #42/' "$CASE/body.md" > "$CASE/body2.md" && mv "$CASE/body2.md" "$CASE/body.md" && view '.headRefOid = "'"$C1"'"'
run gate2 --pr 7 --phase ready
check "with a Refs region, a commit message that closes the PR's own issue fails closing" 1 \
  '!c("closing").ok && /commit message closes an issue on merge: "Closes #42"/.test(c("closing").detail)'

# --- story -------------------------------------------------------------------------------------------------------
newcase
with_body "$(good_body | grep -v 'Closes #42')"
view '.headRefName = "feat/LT-02-lock"'
run gate2-context --pr 7
check "a story code resolves to the one docs/epics file holding its exact Code line" 0 'o.story.source === "docs/epics/002-lock/02-Story-lock.md" && /lock after five/.test(o.story.body)'
newcase
with_body "$(good_body | grep -v 'Closes #42')"
view '.headRefName = "release/2026-12"'
run gate2 --pr 7 --phase ready
check "gate2 fails with no story found, and never reads an issue number out of a release branch" 1 '!c("story").ok && /--no-story/.test(c("story").detail)'
if called '^issue view'; then fail "a release branch was read as an issue"; else pass "no issue lookup for a branch without a ticket key"; fi
run gate2 --pr 7 --phase ready --no-story
check "--no-story passes the story check" 0 'c("story").ok && /--no-story/.test(c("story").detail)'
run gate2 --pr 7 --phase ready --issue 42 --no-story
check "--issue and --no-story together are refused" 2 '/one of --issue, --story and --no-story/.test(o.error)'

# --- threads ---------------------------------------------------------------------------------------------------
newcase
threads_file threads.json "$(thread T1 false copilot src/app.js 6 'Off by one?')" "$(thread T2 true copilot src/app.js 7 'ok')"
run gate2 --pr 7 --phase ready
check "threads fails an unresolved Copilot thread" 1 '!c("threads").ok && /1 unresolved: copilot on src\/app\.js:6/.test(c("threads").detail)'

# --- merge phase: required checks and the receipt ---------------------------------------------------------------
newcase
run gate2 --pr 7 --phase merge
check "merge phase: required checks SUCCESS and the receipt prints the head" 0 \
  'o.result === "PASS" && c("required").ok && c("extra:receipt").ok && /passed and matched/.test(c("extra:receipt").detail)'
newcase
printf '[{"name":"gate","state":"SKIPPED","bucket":"skipping","link":"l"},{"name":"lint","state":"NEUTRAL","bucket":"pass","link":"l"}]' > "$CASE/required.json"
run gate2 --pr 7 --phase merge
check "required passes SKIPPED and NEUTRAL, and names them" 0 'c("required").ok && /2 required check\(s\) passed at \w+ \(gate: SKIPPED, lint: NEUTRAL\)/.test(c("required").detail)'
newcase
printf '[{"name":"gate","state":"FAILURE","bucket":"fail","link":"l"},{"name":"lint","state":"PENDING","bucket":"pending","link":"l"},{"name":"e2e","state":"SKIPPED","bucket":"skipping","link":"l"}]' > "$CASE/required.json"
run gate2 --pr 7 --phase merge
check "required fails FAILURE and PENDING, not SKIPPED" 1 '!c("required").ok && c("required").detail === "not passing: gate: FAILURE, lint: PENDING"'
newcase
printf '%s\n' 'no required checks reported on the '"'"'feat/42-lock'"'"' branch' > "$CASE/none.stderr"
: > "$CASE/routes.tmp"; grep -v 'pr checks' "$CASE/routes" > "$CASE/routes.tmp"; mv "$CASE/routes.tmp" "$CASE/routes"
route '^pr checks 7 --required' 1 none.stderr
run gate2 --pr 7 --phase merge
printf '{"name":"main","protection":{"required_status_checks":{"contexts":[],"checks":[]}}}' > "$CASE/branch.json"
run gate2 --pr 7 --phase merge
check "required passes when the base branch requires none" 0 'c("required").ok && /no required checks/.test(c("required").detail)'
printf '{"name":"main","protection":{"enabled":true}}' > "$CASE/branch.json"
printf '[{"type":"required_status_checks","parameters":{"required_status_checks":[{"context":"gate"}]}}]' > "$CASE/rules.json"
run gate2 --pr 7 --phase merge
check "required fails a ruleset's required check that has not reported yet" 1 '!c("required").ok && /gate: not reported/.test(c("required").detail)'
newcase
printf '[{"type":"required_status_checks","parameters":{"required_status_checks":[{"context":"lint"}]}}]' > "$CASE/rules.json"
run gate2 --pr 7 --phase merge
check "required fails a required check missing beside one that passed" 1 '!c("required").ok && /lint: not reported/.test(c("required").detail) && !/gate/.test(c("required").detail)'
newcase
printf '{"merge": {"extraChecks": [{"name": "receipt", "command": "echo passed at 0123456789abcdef", "expect": "passed at {head}", "when": "merge"}]}}' > "$W/home/sdlc.json"
mkdir -p "$W/home/.claude" && mv "$W/home/sdlc.json" "$W/home/.claude/sdlc.json"
run gate2 --pr 7 --phase merge
check "the base branch's repo layer wins over the user layer" 0 'c("extra:receipt").ok'
rm -f "$W/home/.claude/sdlc.json"

# --- gate2 --post: PASS / FAIL, threads ---------------------------------------------------------------------------
newcase
post <<< '{"findings": [], "verified": []}'
check "gate2 --post with a clean judgment posts a PASS" 0 'o.result === "PASS" && o.judged === true && o.run === 1 && o.url.endsWith("-77")'
posted "the PASS is one COMMENT review at the head with a judged gate2 record" \
  'p.event === "COMMENT" && p.commit_id === "'"$HEAD"'" && p.comments.length === 0 && /Gate 2 \(ready\): ✅ PASS/.test(p.body)
   && (() => { const r = JSON.parse(/<!-- sdlc:gate2 (\{[\s\S]*?\}) -->/.exec(p.body)[1]); return r.result === "PASS" && r.judged && r.head === "'"$HEAD"'" && r.phase === "ready"
     && r.tree === "'"$(g rev-parse "$HEAD^{tree}")"'" && /^[0-9a-f]{64}$/.test(r.body_sha) && r.story === "#42"; })()'

newcase
post <<< '{"findings": [{"kind": "drift", "title": "Locks after three, not five", "location": "src/app.js:7", "comment": "The story says five attempts; line 7 locks after three."}], "verified": []}'
check "a judgment finding fails Gate 2" 1 'o.result === "FAIL" && o.findings[0].kind === "drift" && /^judgment:[0-9a-f]{16}$/.test(o.findings[0].key) && o.threads.posted.length === 1'
posted "the judgment finding is an inline thread carrying its gate2 key" \
  'p.comments.length === 1 && p.comments[0].path === "src/app.js" && p.comments[0].line === 7 && /drift from the story: Locks after three/.test(p.comments[0].body)
   && /sdlc:finding \{"source":"gate2","key":"judgment:/.test(p.comments[0].body) && /❌ FAIL/.test(p.body)'

KEY=judgment:0123456789abcdef
mine() { thread "$1" false me src/app.js 7 "**🧭 Gate 2 · drift: x** <!-- sdlc:finding {\"source\":\"gate2\",\"key\":\"$2\",\"round\":1,\"kind\":\"drift\",\"title\":\"x\"} -->"; }
newcase
threads_file threads.json "$(mine G1 "$KEY")"
post <<< '{"findings": [], "verified": ["'"$KEY"'"]}'
check "a prior judgment thread the judge verified fixed is resolved, and Gate 2 passes" 0 'o.result === "PASS" && c("threads").ok && o.threads.resolved[0] === "G1"'
if called 'resolveReviewThread'; then pass "the verified thread was resolved on GitHub"; else fail "the verified thread was not resolved"; fi
newcase
threads_file threads.json "$(mine G1 "$KEY")"
post <<< '{"findings": [], "verified": []}'
check "a prior judgment thread neither re-reported nor verified is carried forward and fails Gate 2" 1 \
  'o.result === "FAIL" && o.findings[0].key === "'"$KEY"'" && o.findings[0].title === "x" && o.threads.kept[0] === "G1" && !o.threads.resolved.length'
if called 'resolveReviewThread'; then fail "an unverified thread was resolved"; else pass "an unverified thread is never resolved"; fi
newcase
threads_file threads.json "$(mine G1 "$KEY")"
post <<< '{"findings": [{"key": "'"$KEY"'", "kind": "drift", "title": "still", "comment": "still there", "location": "src/app.js:7"}], "verified": []}'
check "a judgment finding re-reported by key keeps its thread, not a second one" 1 'o.threads.kept[0] === "G1" && !o.threads.posted.length'
newcase
threads_file threads.json "$(thread S1 false me '' 0 '**🚧 Gate 2 · blob-links** <!-- sdlc:finding {"source":"gate2","key":"script:blob:x@y","round":1,"resolveOnAbsence":true} -->')"
post <<< '{"findings": [], "verified": []}'
check "a script finding's thread resolves once the check passes" 0 'o.result === "PASS" && o.threads.resolved[0] === "S1"'
newcase
PRIOR='{"v":1,"run":1,"phase":"ready","result":"FAIL","judged":true,"head":"'"$HEAD"'","findings":[{"key":"'"$KEY"'","kind":"drift","title":"AC-3 dropped","location":"AC-3"}]}'
printf '[%s,%s]' "$(locked)" "$(rec 8 gate2 "$PRIOR")" > "$CASE/reviews.json"
run gate2-context --pr 7
check "gate2-context lists the newest record's judgment findings as prior, thread or not" 0 'o.prior.length === 1 && o.prior[0].key === "'"$KEY"'" && o.prior[0].location === "AC-3"'
post <<< '{"findings": [], "verified": []}'
check "a body-only judgment finding the judge drops is carried forward, never cleared" 1 \
  'o.result === "FAIL" && o.findings.length === 1 && o.findings[0].key === "'"$KEY"'" && o.findings[0].title === "AC-3 dropped" && o.run === 2'
post <<< '{"findings": [], "verified": ["'"$KEY"'"]}'
check "the same finding verified fixed clears" 0 'o.result === "PASS" && !o.findings.length'
newcase
printf '[%s,%s]' "$(locked)" "$(rec 8 gate2 "$PRIOR")" > "$CASE/reviews.json"
threads_file threads.json "$(thread G9 true me src/app.js 7 '**x** <!-- sdlc:finding {"source":"gate2","key":"'"$KEY"'","round":1,"kind":"drift","title":"AC-3 dropped"} -->')"
post <<< '{"findings": [], "verified": []}'
check "a judgment finding whose thread a person resolved is dismissed, not carried forward" 0 'o.result === "PASS" && !o.findings.length'
newcase
OLD="$(bodysha)"
with_body "$(good_body | sed 's/^- Lock the account after five failed attempts/- Lock the account after three failed attempts/')"
post "$OLD" <<< '{"findings": [], "verified": []}'
check "gate2 --post refuses when the body moved since the judge read it" 2 '/description changed while it was judged/.test(o.error)'
if [ -e "$CASE/calls.stdin" ]; then fail "a judgment of an old body was posted"; else pass "nothing is posted for a moved body"; fi
run gate2 --pr 7 --phase ready --post <<< '{"findings": [], "verified": []}'
check "gate2 --post needs the judged tree, body hash and inputs" 2 '/--post needs --tree, --body-sha and --inputs/.test(o.error)'
newcase
run gate2 --pr 7 --phase ready --post --tree "$(g rev-parse "$BASE^{tree}")" --body-sha "$(bodysha)" --inputs "$(inputs)" <<< '{"findings": [], "verified": []}'
check "gate2 --post refuses when the code moved since the judge read it" 2 '/code changed while it was judged/.test(o.error)'
if [ -e "$CASE/calls.stdin" ]; then fail "a judgment of old code was posted"; else pass "nothing is posted for moved code"; fi
newcase
RERAISED='{"v":1,"run":3,"phase":"ready","result":"FAIL","judged":true,"head":"'"$HEAD"'","findings":[{"key":"'"$KEY"'","kind":"drift","title":"AC-3 dropped","location":"AC-3","thread_run":3}]}'
printf '[%s,%s]' "$(locked)" "$(rec 8 gate2 "$RERAISED")" > "$CASE/reviews.json"
threads_file threads.json "$(thread G9 true me src/app.js 7 '**x** <!-- sdlc:finding {"source":"gate2","key":"'"$KEY"'","round":1,"kind":"drift","title":"AC-3 dropped"} -->')"
post <<< '{"findings": [], "verified": []}'
check "a finding re-raised without a thread is not dismissed by an older resolved thread" 1 'o.result === "FAIL" && o.findings[0].key === "'"$KEY"'"'
newcase
printf '[%s,%s]' "$(locked)" "$(rec 8 gate2 "$PRIOR")" > "$CASE/reviews.json"
OTHER="$(thread G9 true teammate src/app.js 7 '**x** <!-- sdlc:finding {"source":"gate2","key":"'"$KEY"'","round":1} -->' | jq -c '.comments.nodes[0].authorAssociation = "MEMBER"')"
threads_file threads.json "$OTHER"
post <<< '{"findings": [], "verified": []}'
check "a resolved thread another trusted account started dismisses its finding" 0 'o.result === "PASS"'
threads_file threads.json "$(printf '%s' "$OTHER" | jq -c '.comments.nodes[0].authorAssociation = "NONE"')"
post <<< '{"findings": [], "verified": []}'
check "an untrusted author's resolved thread dismisses nothing" 1 'o.result === "FAIL" && o.findings[0].key === "'"$KEY"'"'
newcase
threads_file threads.json "$(mine G1 "$KEY" | jq -c '.comments.nodes[0].author.login = "teammate" | .comments.nodes[0].authorAssociation = "MEMBER"')"
post <<< '{"findings": [], "verified": ["'"$KEY"'"]}'
check "a verified judgment thread another trusted account started is resolved, and Gate 2 passes" 0 'o.result === "PASS" && c("threads").ok && o.threads.resolved[0] === "G1"'
newcase
printf '[%s,%s]' "$(locked)" "$(rec 8 gate2 "$PRIOR")" > "$CASE/reviews.json"
threads_file threads.json "$(mine G1 "$KEY")"
post <<< '{"findings": [{"key": "'"$KEY"'", "kind": "drift", "title": "x", "comment": "still there", "location": "src/app.js:7"}], "verified": []}'
check "a finding kept on an earlier run's thread" 1 'o.run === 2 && o.threads.kept[0] === "G1"'
posted "records that thread's run, so resolving it later dismisses the finding" \
  '(() => { const r = JSON.parse(/<!-- sdlc:gate2 (\{[\s\S]*?\}) -->/.exec(p.body)[1]); return r.run === 2 && r.findings[0].key === "'"$KEY"'" && r.findings[0].thread_run === 1; })()'
newcase
post <<< '{"findings": [{"kind": "vibes", "title": "x", "comment": "y"}]}'
check "a judgment with an unknown kind is refused before anything is posted" 2 '/kind must be evidence \| drift \| claim/.test(o.error)'

# --- gate2-context: the judgment pass's input -------------------------------------------------------------------
newcase
threads_file threads.json "$(mine G1 "$KEY")"
run gate2-context --pr 7
check "gate2-context carries the full story, the body and the cited lines" 0 \
  'o.story.source === "#42" && /## Out of scope\n- SSO/.test(o.story.body) && /Closes #42/.test(o.body) && o.head === "'"$HEAD"'"
   && o.cited.length === 2 && o.cited[0].criterion === "AC-1" && /^3: c\n4: d\n5: e\n6: f\n7: g\n8: h$/.test(o.cited[0].text)
   && o.files.includes("src/app.js") && o.commits.includes("feat: lock the account") && o.prior[0].key === "'"$KEY"'"
   && o.tree === "'"$(g rev-parse "$HEAD^{tree}")"'" && o.body_sha === "'"$(bodysha)"'"'
newcase
printf '# LT-02 Lock\n\n## Scope\n- lock\n' > "$CASE/story.md"
run gate2-context --pr 7 --story "../case$N/story.md"
check "gate2-context reads a story file from the checkout with --story" 0 '/## Scope/.test(o.story.body) && o.story_error === null'

# --- gate2-context scope: a re-run on the same code judges only what changed --------------------------------------
repost() { # repost [js over r] — make the last POSTed gate2 record (changed by the js) the PR's newest review
  local r
  r="$(node -e 'const fs = require("fs"); const p = JSON.parse(fs.readFileSync(process.argv[1], "utf8").trim().split("\n").at(-1));
    const r = JSON.parse(/<!-- sdlc:gate2 (\{[\s\S]*?\}) -->/.exec(p.body)[1]); '"${1:-}"'; process.stdout.write(JSON.stringify(r))' "$CASE/calls.stdin")"
  printf '[%s,%s]' "$(locked)" "$(rec 9 gate2 "$r")" > "$CASE/reviews.json"
}
newcase
run gate2-context --pr 7
check "a first run is judged in full" 0 'o.scope === "full" && o.body_changes === null && o.since_run === null'
post <<< '{"findings": [], "verified": []}'
posted "the gate2 record keeps a hash per body line and the judged inputs" \
  '(() => { const r = JSON.parse(/<!-- sdlc:gate2 (\{[\s\S]*?\}) -->/.exec(p.body)[1]); return r.body_lines.length > 5 && r.body_lines.every((k) => /^[0-9a-f]{12}$/.test(k))
     && /^[0-9a-f]{16}$/.test(r.inputs) && r.story === "#42"; })()'
repost
run gate2-context --pr 7
check "the same tree, story, base, commits and body: scope changes with nothing to judge" 0 \
  'o.scope === "changes" && o.since_run === 1 && Array.isArray(o.body_changes) && !o.body_changes.length'
with_body "$(good_body | sed 's/^- Lock the account after five failed attempts/- Lock the account after three failed attempts/')
- Adds a lockout banner"
run gate2-context --pr 7
check "an edited body: the added or changed lines and their neighbours, numbered" 0 \
  'o.scope === "changes" && o.body_changes.length === 5 && /^\d+: <!-- sdlc:summary -->$/.test(o.body_changes[0])
   && /^\d+: - Lock the account after three failed attempts$/.test(o.body_changes[1]) && /^\d+: <!-- \/sdlc:summary -->$/.test(o.body_changes[2])
   && /^\d+: <!-- \/sdlc:closes -->$/.test(o.body_changes[3]) && /: - Adds a lockout banner$/.test(o.body_changes[4])'
with_body "$(good_body | grep -v '^- Lock the account after five failed attempts')
- Lock the account after five failed attempts"
run gate2-context --pr 7
check "a line moved to another section is judged again" 0 'o.scope === "changes" && o.body_changes.some((l) => /: - Lock the account after five failed attempts$/.test(l))'
with_body "$(good_body)"
run gate2-context --pr 7 --no-story
check "a different story is judged in full" 0 'o.scope === "full"'
for m in 'r.tree = "0".repeat(40)' 'delete r.body_lines' 'r.inputs = "0".repeat(16)'; do
  repost "$m"; run gate2-context --pr 7
  check "a judged record that differs ($m) means a full run" 0 'o.scope === "full" && o.body_changes === null'
done
newcase
with_body "$(good_body)
### Notes
- shared line
## Other
### Notes"
post <<< '{"findings": [], "verified": []}'
repost
with_body "$(good_body)
### Notes
## Other
### Notes
- shared line"
run gate2-context --pr 7
check "a line moved between same-named subsections under different parents is judged again" 0 'o.body_changes.some((l) => /: - shared line$/.test(l))'
newcase
post <<< '{"findings": [], "verified": []}' "" "0000000000000000"
check "a post whose base or commits moved since the context is refused" 2 '/base or commits changed while it was judged/.test(o.error)'
newcase
post <<< '{"findings": [{"kind": "drift", "title": "Locks after three", "location": "src/app.js:7", "comment": "c"}], "verified": []}'
FKEY="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).findings[0].key)' "$out")"
repost
run gate2-context --pr 7
check "an open judgment finding: scope changes, the finding in prior" 0 'o.scope === "changes" && o.prior.length === 1'
RESOLVED="$(printf '**x** <!-- sdlc:finding {"source":"gate2","key":"%s","round":1,"kind":"drift","title":"x"} -->' "$FKEY")"
threads_file threads.json "$(thread G1 true me src/app.js 7 "$RESOLVED")"
run gate2-context --pr 7
check "a judgment finding dismissed by a resolved thread means a full run, never a skipped judge" 0 'o.scope === "full" && !o.prior.length'

# --- ready ------------------------------------------------------------------------------------------------------
pass_rec() { # pass_rec [result] [head] — bound to that head's tree and the case's current body
  local h="${2:-$HEAD}" bs
  bs="$(node -e 'process.stdout.write(require("crypto").createHash("sha256").update(require(process.argv[1]).body).digest("hex"))' "$CASE/view.json")"
  rec 9 gate2 "{\"v\":1,\"run\":1,\"phase\":\"ready\",\"result\":\"${1:-PASS}\",\"judged\":true,\"head\":\"$h\",\"tree\":\"$(g rev-parse "$h^{tree}")\",\"body_sha\":\"$bs\"}"
}
newcase
view '.isDraft = true'
printf '[%s,%s]' "$(locked)" "$(pass_rec)" > "$CASE/reviews.json"
run ready --pr 7
check "ready marks the draft ready after a judged PASS on the head" 0 'o.readied === true && /run 1 \(ready\) passed/.test(o.reason)'
if called '^pr ready 7$'; then pass "gh pr ready ran"; else fail "gh pr ready did not run"; fi
newcase
view '.isDraft = true'
printf '[%s,%s]' "$(locked)" "$(pass_rec FAIL)" > "$CASE/reviews.json"
run ready --pr 7
check "ready refuses while the newest Gate 2 failed" 1 'o.readied === false && /is FAIL/.test(o.reason)'
if called '^pr ready'; then fail "gh pr ready ran after a FAIL"; else pass "a FAIL never reaches gh pr ready"; fi
newcase
view '.isDraft = true'
printf '[%s,%s]' "$(locked)" "$(pass_rec PASS "$BASE")" > "$CASE/reviews.json"
run ready --pr 7
check "ready refuses a PASS judged on other code" 1 '/code changed since Gate 2 run 1 passed/.test(o.reason)'
newcase
view '.isDraft = true'
printf '[%s,%s]' "$(locked)" "$(pass_rec)" > "$CASE/reviews.json"
with_body "$(good_body | sed 's/^- Lock the account after five failed attempts/- Lock the account after three failed attempts/')"
view '.isDraft = true'
run ready --pr 7
check "ready refuses a PASS once the PR description changed" 1 '/description changed since Gate 2 run 1 passed/.test(o.reason)'
if called '^pr ready'; then fail "gh pr ready ran on a stale description"; else pass "a stale description never reaches gh pr ready"; fi

# --- merge-ready --------------------------------------------------------------------------------------------------
newcase
printf '[%s,%s]' "$(locked)" "$(pass_rec)" > "$CASE/reviews.json"
run merge-ready --pr 7
check "merge-ready: ready, with the judged head and the guarded merge command" 0 \
  'o.ready === true && o.head === "'"$HEAD"'" && o.merge_command === "gh pr merge 7 --squash --match-head-commit '"$HEAD"'" && o.reasons.length === 0 && c("extra:receipt").ok && c("required").ok'
newcase
view '.isDraft = true | .mergeStateStatus = "BLOCKED"'
printf '[%s,%s]' "$(locked)" "$(pass_rec)" > "$CASE/reviews.json"
printf '[{"name":"gate","state":"FAILURE","bucket":"fail","link":"l"}]' > "$CASE/required.json"
run merge-ready --pr 7
check "merge-ready lists every reason it is not ready" 1 \
  'o.ready === false && o.reasons.includes("the PR is a draft") && o.reasons.includes("mergeStateStatus is BLOCKED, not CLEAN") && o.reasons.some((r) => /^required: not passing: gate: FAILURE/.test(r))'
newcase
run merge-ready --pr 7
check "merge-ready needs a Gate 2 PASS" 1 'o.reasons.includes("Gate 2 has not run on this PR")'
newcase
printf '[%s,%s]' "$(locked)" "$(pass_rec)" > "$CASE/reviews.json"
NEXT=1; [ "${HEAD:7:1}" = 1 ] && NEXT=2
printf '{"merge": {"extraChecks": [{"name": "receipt", "command": "echo passed at %s%s", "expect": "passed at {head}"}]}}' "${HEAD:0:7}" "$NEXT" > "$CASE/sdlc.json"
g checkout -q main && cp "$CASE/sdlc.json" "$REPO/.claude/sdlc.json" && g commit -qam "chore: stricter receipt" && g push -q origin main 2>/dev/null
g checkout -q feat/42-lock
run merge-ready --pr 7
check "merge-ready fails a receipt naming another commit (a prefix followed by more hex)" 1 \
  '!c("extra:receipt").ok && o.reasons.some((r) => /^extra:receipt: .*does not match/.test(r))'
g checkout -q main && g reset -q --hard "$BASE" && g push -qf origin main 2>/dev/null && g checkout -q feat/42-lock

# --- review fixes: no criteria, deferral wording, malformed links ------------------------------------------------
newcase
# shellcheck disable=SC2016  # literal text: $HOME is expanded by the settings command later, backticks are markdown
with_body "$(printf '%s\n' '## Summary' '' '- Tidy the build' '' '## Test Plan' '' '<!-- sdlc:test-plan -->' '- [ ] Verify the changes locally and in the deployed environment' '<!-- /sdlc:test-plan -->' '' '`cargo audit`: clean')"
run gate2 --pr 7 --phase ready
check "a PR with no criteria passes criteria; Test Plan checkboxes are not criteria" 0 'c("criteria").ok && c("criteria").detail === "no criterion lines" && c("closing").ok'
newcase
with_body "$(good_body | sed 's/^- \[ \] AC-2 — Emails the owner — deferred to #43/- [ ] AC-2 — Fix the login redirect — deferred to #45/' | sed 's/^- Lock the account after five failed attempts/- Fixes flaky retry seen in #12; resolve: GH-3 next/')"
run gate2 --pr 7 --phase ready
check "a deferral or a mention is not a closing keyword; a keyword then a reference is" 1 \
  '!c("closing").ok && /resolve: GH-3/.test(c("closing").detail) && c("criteria").ok && (c("closing").detail.match(/closes an issue/g) || []).length === 1'
newcase
with_body "$(good_body)
[cov](https://github.com/o/r/blob/$BASE/docs/100%-coverage.md)"
run gate2 --pr 7 --phase ready
check "a malformed escape in a blob link is reported, not a crash" 1 '!c("blob-links").ok && /100%-coverage\.md/.test(c("blob-links").detail)'

newcase
with_body "$(good_body)
<!--
Evidence: https://github.com/o/r/blob/<sha>/docs/evidence/<file>
- [ ] AC-9 — placeholder — evidence: <file:line>
-->"
run gate2 --pr 7 --phase ready
check "blob links and criterion lines inside an HTML comment are not scanned" 0 'c("blob-links").ok && c("criteria").ok && c("criteria").detail === "2 criteria ticked with evidence or deferred"'
newcase
with_body "$(good_body)
<!-- Fixes #99 -->"
run gate2 --pr 7 --phase ready
check "a closing keyword inside an HTML comment still fails: the squash message carries it" 1 '!c("closing").ok && /Fixes #99/.test(c("closing").detail)'

# --- units ------------------------------------------------------------------------------------------------------
out="$(node -e '
const { expectRegex, globRegex } = require(process.argv[1]);
const h = "0123456789abcdef0123456789abcdef01234567";
const r = expectRegex("passed at {head}", h);
const ok = r.test("passed at 0123456") && r.test("passed at " + h) && !r.test("passed at 012345") && !r.test("passed at 0123456f")
  && !r.test("passed at 01234567aa") && globRegex("**/Cargo.lock").test("Cargo.lock") && globRegex("**/Cargo.lock").test("a/b/Cargo.lock")
  && !globRegex("src/*.js").test("src/a/b.js") && globRegex("src/*.js").test("src/b.js");
process.stdout.write(String(ok));' "$HERE/../pr-gate.js")"
if [ "$out" = true ]; then pass "{head} matches the SHA or a 7+ char prefix, never inside a longer hex run; globs match paths"; else fail "expectRegex/globRegex: $out"; fi
git init -q "$W/fork"
git -C "$W/fork" remote add origin git@github.com:me/r.git && git -C "$W/fork" remote add upstream https://github.com/O/r.git
out="$(node -e 'const lib = require(process.argv[1]); process.stdout.write(lib.remoteFor("o/r", process.argv[2]) + ":" + lib.remoteFor("x/y", process.argv[2]))' "$HERE/../lib/github.js" "$W/fork")"
if [ "$out" = upstream:origin ]; then pass "remoteFor picks the remote whose URL is the PR's repository, else origin"; else fail "remoteFor: $out"; fi

# --- gate1: a rebase or base merge that leaves the PR's own change alone keeps the lock ---------------------------
g checkout -q main && printf 'readme\n' > "$REPO/README.md" && g add -A && g commit -qm "chore: newer base" && g push -q origin main 2>/dev/null
NEWBASE="$(g rev-parse HEAD)"
g checkout -q -b rebased "$NEWBASE" && g cherry-pick "$REVIEWED" "$HEAD" >/dev/null
REBASED="$(g rev-parse HEAD)"
g checkout -q -b merged "$HEAD" && g merge -q --no-edit "$NEWBASE" 2>/dev/null
MERGED="$(g rev-parse HEAD)"
g checkout -q -b changed "$REBASED" && printf 'a\nb\nc\nd\ne\nf\ng\nh\ni\n' > "$REPO/src/app.js" && g commit -qam "fix: one more line"
CHANGED="$(g rev-parse HEAD)"
g checkout -q -b spaced "$HEAD" && printf 'a\nb\nc\nd\ne\n  f\ng\nh\n' > "$REPO/src/app.js" && g commit -qam "style: indent"
SPACED="$(g rev-parse HEAD)"
g checkout -q feat/42-lock
at_head() { view '.headRefOid = "'"$1"'"'; jq -n --arg h "$1" '{headRefOid: $h, url: "https://github.com/o/r/pull/7"}' > "$CASE/view-head.json"; }
newcase; at_head "$REBASED"
run gate2 --pr 7 --phase ready
check "gate1 keeps a lock across a rebase onto a newer base that leaves the change alone" 1 \
  'c("gate1").ok && /round 2 locked at '"${REVIEWED:0:8}"', the same change on a newer main/.test(c("gate1").detail)'
newcase; at_head "$MERGED"
run gate2 --pr 7 --phase ready
check "gate1 keeps a lock across a merge of the newer base" 1 'c("gate1").ok && /the same change on a newer main/.test(c("gate1").detail)'
newcase; at_head "$CHANGED"
run gate2 --pr 7 --phase ready
check "gate1 fails a rebase that also changed the PR's own code" 1 '!c("gate1").ok && /code changed since Gate 1 round 2/.test(c("gate1").detail)'
newcase; at_head "$SPACED"
run gate2 --pr 7 --phase ready
check "gate1 fails a whitespace-only change to the PR's own code" 1 '!c("gate1").ok && /code changed since Gate 1 round 2/.test(c("gate1").detail)'
g checkout -q -b latin "$REVIEWED" && printf 'caf\351\n' > "$REPO/src/l1.txt" && g add -A && g commit -qm "feat: l1" && L1="$(g rev-parse HEAD)"
g checkout -q -b latin2 "$REVIEWED" && printf 'caf\350\n' > "$REPO/src/l1.txt" && g add -A && g commit -qm "feat: l1" && L2="$(g rev-parse HEAD)"
g checkout -q feat/42-lock
newcase; at_head "$L2"; printf '[%s]' "$(locked "$L1")" > "$CASE/reviews.json"
run gate2 --pr 7 --phase ready
check "gate1 fails a different edit to a non-UTF-8 file" 1 '!c("gate1").ok && /code changed since Gate 1 round 2/.test(c("gate1").detail)'
g push -q -f origin "$BASE:main" 2>/dev/null

echo
echo "pr-gate: $((total - fails))/$total passed"
[ "$fails" -eq 0 ]
