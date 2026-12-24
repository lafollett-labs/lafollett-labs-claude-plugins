#!/usr/bin/env bash
# The records sdlc 1.7.x left behind still read: a project can pick up a new version mid-story, with its ledger,
# posted rounds, PR body and settings already written. fixtures/records-1.7/ holds the ledger, round 3's review and
# the PR body 1.7.1 wrote for a public pull request, and a settings file using every 1.7 key.
# Offline (gh is stub-gh.sh). Exit 0 = all checks pass, 1 = any fail.
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN="$(cd "$HERE/../.." && pwd)"
FIX="$HERE/fixtures/records-1.7"
BRANCH='fix/111-the-governance-reviewer-rewards-judgment-over-prescription'
SHA=17aa38fa765c046df835dd99418be604cf947323

command -v node >/dev/null 2>&1 || { echo "FAIL: node not on PATH" >&2; exit 1; }
command -v jq >/dev/null 2>&1 || { echo "FAIL: jq not on PATH" >&2; exit 1; }
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
export SDLC_GH="$HERE/stub-gh.sh" STUB_GH_DIR="$W/gh"
mkdir -p "$W/gh" "$W/repo"
git -C "$W/repo" init -q

total=0; fails=0
# check <name> <json> <js expression over o>
check() {
  total=$((total + 1))
  if node -e "const o = JSON.parse(process.argv[1]); process.exit(($3) ? 0 : 1)" "$2" 2>/dev/null; then echo "PASS: $1"
  else echo "FAIL: $1 — got: $2"; fails=$((fails + 1)); fi
}

# --- findings ledger: read, then carried into the next round ---
cp "$FIX/findings-ledger.json" "$W/ledger.json"
CONV="$PLUGIN/skills/review/bin/convergence.js"
check "ledger: its rounds and lock read" \
  "$(node "$CONV" status --ledger "$W/ledger.json" --target "$BRANCH" --round 4 --skip "")" 'o.last_round === 3 && o.locked === true'
check "ledger: its open findings go to the next round's reviewer" \
  "$(node "$PLUGIN/skills/review/bin/native.js" prior --ledger "$W/ledger.json" --target "$BRANCH")" 'o.prior.length > 0 && o.prior.every((p) => p.file && p.title)'
check "ledger: a clean round recorded on top keeps the gate locked" \
  "$(node "$CONV" record --ledger "$W/ledger.json" --target "$BRANCH" --round 4 --sha 1234567890abcdef1234567890abcdef12345678 --gate "Gate 1" --skip "" --engine native --round-cap 8 <<<'{"findings": [], "verified": []}')" \
  'o.decision === "LOCKED"'

# --- the round posted on the PR ---
jq -n --rawfile b "$FIX/round-review-body.md" --arg s "$SHA" \
  '[{id: 1, html_url: "https://github.com/o/r/pull/7#pullrequestreview-1", commit_id: $s, author_association: "OWNER", user: {login: "me"}, body: $b}]' > "$W/gh/reviews.json"
printf '^api --paginate repos/.*/pulls/7/reviews\t0\treviews.json\n' > "$W/gh/routes"
check "posted round: Gate 1 reads locked at its commit" \
  "$(cd "$W/repo" && node "$PLUGIN/skills/review/bin/review-file.js" parse --root "$W/repo" --name 111 --pr 7)" \
  'o.gate1.state === "locked" && o.gate1.round === 3 && o.gate1.sha === "'"$SHA"'" && o.latest.advisory.length === 3 && o.latest.ac_results.length === 5 && o.next_round === 4'

# --- the PR body ---
PRB="$PLUGIN/bin/pr-body.js"
check "PR body: every criterion line parses, ticked with evidence" "$(node "$PRB" criteria < "$FIX/pr-body.md")" \
  'o.criteria.length === 5 && o.criteria.every((c) => c.ok && c.ticked && c.evidence.length)'
jq -n --rawfile b "$FIX/pr-body.md" --arg s "$SHA" '{number: 7, url: "https://github.com/o/r/pull/7", headRefOid: $s, body: $b}' > "$W/gh/view.json"
printf '^pr view 7 --json \t0\tview.json\n^pr edit 7 --body-file -$\t0\t-\n' > "$W/gh/routes"
check "PR body: update rewrites a region" \
  "$(cd "$W/repo" && node "$PRB" update --pr 7 <<<'{"summary": ["A new summary line"]}')" 'o.changed === true'
total=$((total + 1))
want="$(sed '/<!-- sdlc:summary -->/,/<!-- \/sdlc:summary -->/d' "$FIX/pr-body.md")"
got="$(sed '/<!-- sdlc:summary -->/,/<!-- \/sdlc:summary -->/d' "$W/gh/calls.stdin" 2>/dev/null)"
if grep -qF -- '- A new summary line' "$W/gh/calls.stdin" && [ "$want" = "$got" ]; then echo "PASS: PR body: everything outside that region is untouched"
else echo "FAIL: PR body: everything outside that region is untouched"; diff <(printf '%s\n' "$want") <(printf '%s\n' "$got") | head; fails=$((fails + 1)); fi

# --- settings: every 1.7 key keeps its name and type in settings.md's defaults ---
defaults="$(awk '/^## Defaults/{on=1} on && /^```json/{f=1; next} f && /^```/{exit} f' "$PLUGIN/references/settings.md")"
check "settings: every 1.7 key is still read, with the same type" "$(jq -n --argjson d "$defaults" --slurpfile s "$FIX/sdlc.json" '{d: $d, s: $s[0]}')" \
  'Object.entries(o.s).every(([g, ks]) => Object.entries(ks).every(([k, v]) => o.d[g] && k in o.d[g] && typeof o.d[g][k] === typeof v && Array.isArray(o.d[g][k]) === Array.isArray(v)))'

echo "$total checks, $fails failed"
[ "$fails" -eq 0 ]
