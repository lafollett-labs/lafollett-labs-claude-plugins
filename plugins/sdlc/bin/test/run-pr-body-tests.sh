#!/usr/bin/env bash
# Fixture tests for pr-body.js: renders sdlc's PR body (or fills the project's template) with marked regions,
# creates a draft PR with the body on stdin, updates only the marked regions of the live body (re-pinning blob
# links whose file is unchanged at the head), and parses criteria lines. gh is the shared stub-gh.sh.
# SDLC_TEST_TMP=<dir> keeps the case dirs there instead of a self-cleaning mktemp dir.
# Exit 0 = all checks pass, 1 = any fail.
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLI="$HERE/../pr-body.js"
STUB="$HERE/stub-gh.sh"

command -v node >/dev/null 2>&1 || { echo "FAIL: node not on PATH" >&2; exit 1; }
command -v jq >/dev/null 2>&1 || { echo "FAIL: jq not on PATH" >&2; exit 1; }
[ -f "$CLI" ] || { echo "FAIL: pr-body.js not found at $CLI" >&2; exit 1; }

if [ -n "${SDLC_TEST_TMP:-}" ]; then
  W="$(mktemp -d "$SDLC_TEST_TMP/pr-body.XXXX")"
else
  W="$(mktemp -d)"
  trap 'rm -rf "$W"' EXIT
fi

total=0
fails=0
pass() { total=$((total + 1)); echo "PASS: $1"; }
fail() { total=$((total + 1)); fails=$((fails + 1)); echo "FAIL: $1"; }

N=0
newcase() { N=$((N + 1)); CASE="$W/case$N"; mkdir -p "$CASE/repo"; : > "$CASE/routes"; }
route() { printf '%s\t%s\t%s\n' "$1" "$2" "$3" >> "$CASE/routes"; }
# run <args...> < stdin — sets $out and $code; cwd is the case repo
run() {
  out="$(cd "$CASE/repo" && SDLC_GH="$STUB" STUB_GH_DIR="$CASE" SDLC_GH_TIMEOUT_MS=5000 node "$CLI" "$@" 2>"$CASE/stderr")"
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
# body_has <name> <fixed string> — the rendered body ($out .body) contains it
body_has() { if printf '%s' "$out" | jq -r .body | grep -qF -- "$2"; then pass "$1"; else fail "$1 — body: $(printf '%s' "$out" | jq -r .body)"; fi; }
body_lacks() { if printf '%s' "$out" | jq -r .body | grep -qF -- "$2"; then fail "$1 — body: $(printf '%s' "$out" | jq -r .body)"; else pass "$1"; fi; }
calls_are() { local got; got="$(cat "$CASE/calls" 2>/dev/null)"; if [ "$got" = "$2" ]; then pass "$1"; else fail "$1 — calls were: $got"; fi; }
stdin_is() { local got; got="$(cat "$CASE/calls.stdin" 2>/dev/null)"; if [ "$got" = "$2" ]; then pass "$1"; else fail "$1 — stdin was:"$'\n'"$got"$'\n'"--- wanted:"$'\n'"$2"; fi; }

gitc() { git -C "$CASE/repo" -c user.name=t -c user.email=t@example.invalid "$@" >/dev/null 2>&1; }
init_repo() { gitc init -q -b main; }

VARS='{
  "title": "feat: add the widget",
  "summary": ["Add the widget", "Wire it into the menu"],
  "criteria": [
    {"n": 1, "text": "The widget renders", "status": "satisfied", "evidence": "src/widget.js:12 renders it; also src/menu.js:4"},
    {"n": 2, "text": "Export to CSV", "status": "deferred", "deferred_to": "#57"},
    {"n": 3, "text": "Keyboard nav", "status": "satisfied", "evidence": ["src/keys.js:9"]}
  ],
  "review": {"round": 2, "verdict": "✅ APPROVED", "url": "https://github.com/o/r/pull/7#pullrequestreview-1"},
  "advisory": [{"severity": "LOW", "id": "LOW-001", "title": "Rename x", "location": "src/widget.js:3"}],
  "notes": [],
  "test_plan": "- [ ] Click the widget",
  "issue": 42
}'

# --- render: sdlc's own template ---------------------------------------------------------
newcase; init_repo
run render <<< "$VARS"
check "render prints a body" 0 'typeof o.body === "string" && o.body.startsWith("## Summary")'
body_has "a satisfied criterion is ticked with its citations as evidence" '- [x] AC-1 — The widget renders — evidence: src/widget.js:12, src/menu.js:4'
body_has "evidence given as a list is joined" '- [x] AC-3 — Keyboard nav — evidence: src/keys.js:9'
body_has "a deferred criterion names its issue" '- [ ] AC-2 — Export to CSV — deferred to #57'
body_has "each sdlc section sits in a marked region" '<!-- sdlc:criteria -->'
body_has "regions close" '<!-- /sdlc:test-plan -->'
body_has "every criterion ticked or deferred adds the Closes line" 'Closes #42'
body_has "the review line links the round summary" 'Local sdlc:review (round 2): ✅ APPROVED — see [round 2 summary](https://github.com/o/r/pull/7#pullrequestreview-1)'
# shellcheck disable=SC2016  # backticks are literal markdown in the expected body
body_has "advisory findings are listed" '- [LOW] LOW-001: Rename x — `src/widget.js:3`'
body_has "the footer is verbatim" '🤖 Generated with [Claude Code](https://claude.com/claude-code)'
body_lacks "an empty Notes section is omitted" '## Notes'

newcase; init_repo
run render <<< "$(printf '%s' "$VARS" | jq '.criteria[2].status = "open" | .criteria[2].evidence = null')"
body_has "an open criterion is unticked with no evidence" '- [ ] AC-3 — Keyboard nav'
body_lacks "an open criterion withholds the Closes line" 'Closes #42'

newcase; init_repo
run render <<< "$(printf '%s' "$VARS" | jq '.criteria[1].deferred_to = "#42"')"
body_has "a criterion deferred to the PR's own issue refs it" 'Refs #42'
body_lacks "and does not close it" 'Closes #42'

newcase; init_repo
run render <<< "$(printf '%s' "$VARS" | jq '.code = "LT-12" | .criteria[1].deferred_to = "LT-12"')"
body_has "a criterion deferred to the PR's own story code refs the issue" 'Refs #42'

newcase; init_repo
run render <<< "$(printf '%s' "$VARS" | jq '.code = "LT-12" | .criteria[1].deferred_to = "LT-13"')"
body_has "a criterion deferred to another story still closes" 'Closes #42'

newcase; init_repo
run render <<< "$(printf '%s' "$VARS" | jq '.criteria[0].evidence = "looks right"')"
body_has "a satisfied criterion without a path:line citation is not ticked" '- [ ] AC-1 — The widget renders — not verifiable: looks right'

newcase; init_repo
run render <<< "$(printf '%s' "$VARS" | jq '.criteria[1].deferred_to = "later"')"
body_has "a deferral without an issue or story code is not a deferral" '- [ ] AC-2 — Export to CSV — not verifiable: deferred to "later", not an issue or story code'

newcase; init_repo
run render <<< "$(printf '%s' "$VARS" | jq '.issue = null | .test_plan = null | .review = null | .advisory = []')"
body_lacks "no issue, no Closes line" 'Closes'
body_has "no Test Plan falls back to the generic bullet" '- [ ] Verify the changes locally and in the deployed environment'
body_has "no review says so" 'No local code reviews performed'

newcase; init_repo
run render <<< "$(printf '%s' "$VARS" | jq '.criteria = []')"
body_lacks "a ticket with no criteria has no criteria section" '## Acceptance Criteria'

# --- render: the project's template wins ---------------------------------------------------
newcase; init_repo
mkdir -p "$CASE/repo/.github"
cat > "$CASE/repo/.github/pull_request_template.md" <<'TPL'
## Summary

<!-- What changed? -->

## Definition of Done

- [ ] Docs updated
- [ ] Feature flag named:

## Manual checks

Receipt: (paste `npm run receipt`)
TPL
run render <<< "$VARS"
body_has "the project's own sections survive" '## Definition of Done'
# shellcheck disable=SC2016  # backticks are literal markdown in the expected body
body_has "hand-filled lines survive" 'Receipt: (paste `npm run receipt`)'
body_has "an owned heading in the template gets the region" '<!-- sdlc:summary -->'
body_has "a section the template lacks is appended" '## Acceptance Criteria'
check "the template's Summary heading is filled in place, before Definition of Done" 0 \
  'o.body.indexOf("<!-- sdlc:summary -->") < o.body.indexOf("## Definition of Done") && o.body.indexOf("## Summary") === 0'
body_lacks "the template's placeholder under an owned heading is replaced" '<!-- What changed? -->'

newcase; init_repo
mkdir -p "$CASE/repo/.github"
printf '%s\n' '# Change' '' '<!-- sdlc:criteria -->' '<!-- /sdlc:criteria -->' '' '## Checklist' '- [ ] tested' > "$CASE/repo/.github/pull_request_template.md"
run render <<< "$VARS"
check "a template's own markers are filled where they stand" 0 \
  'o.body.startsWith("# Change\n\n<!-- sdlc:criteria -->\n- [x] AC-1") && o.body.includes("## Checklist\n- [ ] tested")'

# --- create --------------------------------------------------------------------------------
newcase; init_repo
printf '%s\n' 'https://github.com/o/r/pull/7' > "$CASE/created.txt"
route '^pr create ' 0 created.txt
run create --base main --head feat/42-widget --draft <<< "$(printf '%s' "$VARS" | jq '.criteria[0].status = "open" | .criteria[2].status = "open"')"
check "create --draft prints the PR" 0 'o.number === 7 && o.url === "https://github.com/o/r/pull/7" && o.draft === true && o.reviewers_failed.length === 0'
calls_are "create --draft opens a draft with the body on stdin and no reviewers" \
  'pr create --base main --head feat/42-widget --title feat: add the widget --body-file - --assignee @me --draft'
if grep -qF -- '- [ ] AC-1 — The widget renders' "$CASE/calls.stdin" && ! grep -q 'Closes' "$CASE/calls.stdin"; then
  pass "a draft body has unticked criteria and no Closes line"
else
  fail "a draft body has unticked criteria and no Closes line — $(cat "$CASE/calls.stdin")"
fi
if [ -z "$(find "$CASE/repo" -newer "$CASE/routes" -type f -not -path '*/.git/*' 2>/dev/null)" ]; then
  pass "create writes no body file"
else
  fail "create writes no body file — found $(find "$CASE/repo" -newer "$CASE/routes" -type f -not -path '*/.git/*')"
fi

newcase; init_repo
printf '%s\n' 'https://github.com/o/r/pull/8' > "$CASE/created.txt"
printf '%s\n' "could not request reviewer: 'ghost' not found" > "$CASE/reviewer.stderr"
route '^pr create .*--reviewer' 1 reviewer.stderr
route '^pr create ' 0 created.txt
route '^pr edit 8 --add-reviewer alice$' 0 -
route '^pr edit 8 --add-reviewer ghost$' 1 reviewer.stderr
run create --base main --head feat/42-widget --reviewers alice,ghost <<< "$VARS"
check "a reviewer gh refuses: the PR opens without --reviewer, then each is added on its own" 0 \
  'o.number === 8 && o.draft === false && o.reviewers_failed.length === 1 && o.reviewers_failed[0].login === "ghost"'

newcase; init_repo
run create --base main --head feat/42-widget <<< "$(printf '%s' "$VARS" | jq 'del(.title)')"
check "create needs a title" 2 '/title/.test(o.error)'

newcase; init_repo
mkdir -p "$CASE/repo/.github"
printf '%s\n' '## Summary' '' '<!-- what -->' '' '### Risk' '' '- hand-written risk notes' '' '## Test Plan' '' '- [ ] old' '' 'Closes #<issue>' > "$CASE/repo/.github/pull_request_template.md"
run render <<< "$VARS"
body_has "a sub-section under an owned heading survives" '### Risk'
body_has "and its hand-written lines" '- hand-written risk notes'
check "the owned heading's own placeholder is replaced, before the sub-section" 0 \
  'o.body.indexOf("<!-- /sdlc:summary -->") < o.body.indexOf("### Risk") && !o.body.includes("<!-- what -->")'
check "a template's Closes #<issue> placeholder becomes the one closes region" 0 \
  '!o.body.includes("Closes #<issue>") && (o.body.match(/<!-- sdlc:closes -->/g) || []).length === 1 && o.body.includes("Closes #42")'

newcase; init_repo
run render <<< '{"criteria": [], "issue": 42}'
body_lacks "no criteria withholds Closes unless the ticket states none" 'Closes #42'
run render <<< '{"criteria": [], "issue": 42, "no_criteria": true}'
body_has "no_criteria: a ticket with no criteria closes" 'Closes #42'

newcase; init_repo
mkdir -p "$CASE/repo/.github"
printf '%s\n' '## Summary' '' '<!-- what -->' '' 'Closes #<issue>' > "$CASE/repo/.github/pull_request_template.md"
run render <<< '{"summary": ["s"], "issue": null}'
body_lacks "with no issue, the template's Closes placeholder is emptied" 'Closes #<issue>'
body_has "into an empty closes region" '<!-- sdlc:closes -->'

newcase; init_repo
mkdir -p "$CASE/repo/.github"
printf '%s\n' '## Summary' '' '## Acceptance criteria' '' '<!-- one line per criterion -->' '' '- [ ] AC-1 — <criterion> — evidence: <file:line>' '' '## Feature flags' '' '- [ ] Exempt' '' 'Closes #<issue>' > "$CASE/repo/.github/pull_request_template.md"
run render <<< '{"summary": ["s"], "criteria": [], "issue": 42, "no_criteria": true}'
body_lacks "with no criteria, the template's placeholder criterion line is emptied" 'AC-1 — <criterion>'
body_has "the section after it survives" '- [ ] Exempt'
body_has "and the ticket that states none closes" 'Closes #42'

# --- update --------------------------------------------------------------------------------
LIVE_HEAD=1111111111111111111111111111111111111111
live_view() { # live_view <head> <body file> — writes view.json for gh pr view
  jq -n --arg h "$1" --rawfile b "$2" '{number: 7, url: "https://github.com/o/r/pull/7", headRefOid: $h, body: $b}' > "$CASE/view.json"
}

newcase; init_repo
cat > "$CASE/live.md" <<'LIVE'
## Summary

<!-- sdlc:summary -->
- old summary
<!-- /sdlc:summary -->

## Acceptance Criteria

<!-- sdlc:criteria -->
- [ ] AC-1 — The widget renders
<!-- /sdlc:criteria -->

## Definition of Done

- [x] Docs updated — hand-filled
Receipt: passed at abc1234

<!-- sdlc:closes -->
<!-- /sdlc:closes -->

🤖 Generated with [Claude Code](https://claude.com/claude-code)
LIVE
live_view "$LIVE_HEAD" "$CASE/live.md"
route '^pr view 7 --json ' 0 view.json
route '^pr edit 7 --body-file -$' 0 -
run update --pr 7 <<< "$(printf '%s' "$VARS" | jq '{criteria, issue}')"
check "update reports a change" 0 'o.changed === true && o.pr === 7'
cat > "$CASE/want.md" <<'WANT'
## Summary

<!-- sdlc:summary -->
- old summary
<!-- /sdlc:summary -->

## Acceptance Criteria

<!-- sdlc:criteria -->
- [x] AC-1 — The widget renders — evidence: src/widget.js:12, src/menu.js:4
- [ ] AC-2 — Export to CSV — deferred to #57
- [x] AC-3 — Keyboard nav — evidence: src/keys.js:9
<!-- /sdlc:criteria -->

## Definition of Done

- [x] Docs updated — hand-filled
Receipt: passed at abc1234

<!-- sdlc:closes -->
Closes #42
<!-- /sdlc:closes -->

🤖 Generated with [Claude Code](https://claude.com/claude-code)
WANT
stdin_is "update rewrites only the regions it was given, every other byte kept, body on stdin" "$(cat "$CASE/want.md")"

newcase; init_repo
cat > "$CASE/live.md" <<'LIVE'
## Summary

- an sdlc body from before markers

## Acceptance Criteria

- [ ] The widget renders

## Notes

- keep me

Closes #42
LIVE
live_view "$LIVE_HEAD" "$CASE/live.md"
route '^pr view 7 --json ' 0 view.json
route '^pr edit 7 --body-file -$' 0 -
run update --pr 7 <<< "$(printf '%s' "$VARS" | jq '{criteria, issue}')"
cat > "$CASE/want.md" <<'WANT'
## Summary

- an sdlc body from before markers

## Acceptance Criteria

<!-- sdlc:criteria -->
- [x] AC-1 — The widget renders — evidence: src/widget.js:12, src/menu.js:4
- [ ] AC-2 — Export to CSV — deferred to #57
- [x] AC-3 — Keyboard nav — evidence: src/keys.js:9
<!-- /sdlc:criteria -->

## Notes

- keep me

<!-- sdlc:closes -->
Closes #42
<!-- /sdlc:closes -->
WANT
stdin_is "a body with no markers gets them around the sections sdlc owns, never a rewrite" "$(cat "$CASE/want.md")"

newcase; init_repo
printf '%s\n' '## Summary' '' '<!-- sdlc:summary -->' '- Add the widget' '- Wire it into the menu' '<!-- /sdlc:summary -->' > "$CASE/live.md"
live_view "$LIVE_HEAD" "$CASE/live.md"
route '^pr view 7 --json ' 0 view.json
run update --pr 7 <<< "$(printf '%s' "$VARS" | jq '{summary}')"
check "an unchanged body is not written back" 0 'o.changed === false'
calls_are "no gh pr edit when nothing changed" 'pr view 7 --json number,url,headRefOid,body'

# re-pin blob links: an unchanged file moves to the head, a changed one is left stale
newcase; init_repo
mkdir -p "$CASE/repo/src"
printf 'a\nb\nc\n' > "$CASE/repo/src/same.js"; printf 'x\n' > "$CASE/repo/src/moved.js"
gitc add -A; gitc commit -qm one
OLD="$(git -C "$CASE/repo" rev-parse HEAD)"
printf 'x\ny\n' > "$CASE/repo/src/moved.js"; gitc commit -qam two
NEW="$(git -C "$CASE/repo" rev-parse HEAD)"
cat > "$CASE/live.md" <<LIVE
Proof: [same](https://github.com/o/r/blob/$OLD/src/same.js#L2) and [moved](https://github.com/o/r/blob/$OLD/src/moved.js#L1).
Elsewhere: [other repo](https://github.com/x/y/blob/$OLD/src/same.js#L2).
<!-- template hint: https://github.com/o/r/blob/<sha>/docs/evidence/<file> and https://github.com/o/r/blob/$OLD/src/same.js -->
LIVE
live_view "$NEW" "$CASE/live.md"
route '^pr view 7 --json ' 0 view.json
route '^pr edit 7 --body-file -$' 0 -
run update --pr 7 <<< '{}'
check "update re-pins a link whose file is unchanged and reports the stale one" 0 \
  'o.changed === true && o.repinned.length === 1 && o.repinned[0].path === "src/same.js" && o.stale.length === 1 && o.stale[0].path === "src/moved.js"'
if grep -qF "blob/$NEW/src/same.js#L2" "$CASE/calls.stdin" && grep -qF "blob/$OLD/src/moved.js#L1" "$CASE/calls.stdin" \
   && grep -qF "x/y/blob/$OLD/src/same.js" "$CASE/calls.stdin"; then
  pass "only this repo's link to an unchanged file moves to the head"
else
  fail "only this repo's link to an unchanged file moves to the head — $(cat "$CASE/calls.stdin")"
fi
if grep -qF "blob/<sha>/docs/evidence/<file> and https://github.com/o/r/blob/$OLD/src/same.js -->" "$CASE/calls.stdin"; then
  pass "a link inside an HTML comment is neither re-pinned nor reported stale"
else
  fail "a link inside an HTML comment was touched — $(cat "$CASE/calls.stdin")"
fi

# --- criteria ------------------------------------------------------------------------------
newcase; init_repo
run criteria <<'BODY'
- [x] AC-1 — Renders — with a dash — evidence: src/a.js:12, `src/b.js:3-9`
- [ ] AC-2 — Export — deferred to #57
- [ ] AC-3 — Story later — deferred to LT-03
- [x] AC-4 — Claimed — evidence: trust me
- [ ] AC-5 — Not done
- [x] Docs updated
- [x] AC-6 — Linked — evidence: [src/c.js:4](https://github.com/o/r/blob/1111111111111111111111111111111111111111/src/c.js#L4)
BODY
check "criteria parses ticked, deferred and broken lines" 0 '
  o.criteria.length === 6 &&
  o.criteria[0].ok && o.criteria[0].text === "Renders — with a dash" && o.criteria[0].evidence.map((e) => e.path + ":" + e.line).join() === "src/a.js:12,src/b.js:3" &&
  o.criteria[1].ok && o.criteria[1].deferred_to === "#57" &&
  o.criteria[2].ok && o.criteria[2].deferred_to === "LT-03" &&
  !o.criteria[3].ok && /evidence/.test(o.criteria[3].problem) &&
  !o.criteria[4].ok && /neither ticked with evidence nor deferred/.test(o.criteria[4].problem) &&
  o.criteria[5].ok && o.criteria[5].evidence[0].path === "src/c.js"'

newcase; init_repo
# shellcheck disable=SC2016  # backticks are literal markdown in the expected body
run render <<< '{"criteria": [
  {"n": 1, "text": "CI", "status": "satisfied", "evidence": "`.github/workflows/ci.yml:12`"},
  {"n": 2, "text": "Build", "status": "satisfied", "evidence": "Makefile:3 and Dockerfile:2"},
  {"n": 3, "text": "Port", "status": "satisfied", "evidence": "listens on localhost:8080 at 10:30"}], "issue": null}'
body_has "a dot-directory citation keeps its leading dot" '- [x] AC-1 — CI — evidence: .github/workflows/ci.yml:12'
body_has "capitalised extensionless files are citations" '- [x] AC-2 — Build — evidence: Makefile:3, Dockerfile:2'
body_has "host:port and times are not citations" '- [ ] AC-3 — Port — not verifiable: listens on localhost:8080 at 10:30'
# shellcheck disable=SC2016  # backticks are literal markdown in the expected body
run criteria <<< '- [x] AC-1 — CI — evidence: `.github/workflows/ci.yml:12`, Makefile:3'
check "criteria parses a dotfile path and an extensionless file" 0 'o.criteria[0].ok && o.criteria[0].evidence.map((e) => e.path).join() === ".github/workflows/ci.yml,Makefile"'

newcase; init_repo
printf '%s\n' '<!-- sdlc:criteria -->' '- [ ] AC-1 — The widget renders' '<!-- /sdlc:criteria -->' '' '<!-- sdlc:closes -->' '<!-- /sdlc:closes -->' > "$CASE/live.md"
live_view "$LIVE_HEAD" "$CASE/live.md"
route '^pr view 7 --json ' 0 view.json
route '^pr edit 7 --body-file -$' 0 -
run update --pr 7 <<< '{"criteria": [], "issue": 42}'
check "update with no criteria vars keeps the live criteria and reads them for Closes" 0 'o.changed === false'

newcase; init_repo
printf '%s\n' '<!-- sdlc:criteria -->' '- [x] AC-1 — The widget renders — evidence: src/widget.js:12' '- [ ] AC-2 — Export — deferred to LT-12' '<!-- /sdlc:criteria -->' '' '<!-- sdlc:closes -->' 'Closes #42' '<!-- /sdlc:closes -->' > "$CASE/live.md"
live_view "$LIVE_HEAD" "$CASE/live.md"
route '^pr view 7 --json ' 0 view.json
route '^pr edit 7 --body-file -$' 0 -
run update --pr 7 <<< '{"issue": 42, "code": "LT-12"}'
if grep -qF "Refs #42" "$CASE/calls.stdin" && ! grep -qF "Closes #42" "$CASE/calls.stdin"; then pass "update reads a live deferral to the PR's own story code and refs the issue"; else fail "update reads a live deferral to the PR's own story code and refs the issue — stdin: $(cat "$CASE/calls.stdin")"; fi

echo
echo "pr-body: $((total - fails))/$total passed"
[ "$fails" -eq 0 ]
