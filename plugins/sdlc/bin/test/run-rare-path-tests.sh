#!/usr/bin/env bash
# shellcheck disable=SC2016  # single-quoted text is the literal skill text under test
# The rare paths no eval case reaches (Gate 2, engineer override, PR checkout, stash restore, spikes, unattended
# consent, plan gaps, explorers, warnings and flakes, issue comments) live in files loaded only when they apply. For each: the SKILL.md trigger still names the file, the file
# exists, and it still holds the guard text word for word. Mutation cases prove each kind of check fires.
# No npm packages. Exit 0 = all cases pass, 1 = any fail.
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN="$(cd "$HERE/../.." && pwd)"
total=0; fails=0
pass() { total=$((total + 1)); echo "PASS: $1"; }
fail() { total=$((total + 1)); fails=$((fails + 1)); echo "FAIL: $1"; }

# path_ok <root> <skill> <trigger in its SKILL.md> <file under root> <guard line>... — prints each problem.
# A trigger names the file by its base name, on the one line that sends the model there.
path_ok() {
  local root="$1" skill="$1/skills/$2/SKILL.md" trigger="$3" file="$4" line guard; shift 4
  line="$(grep -F -- "$trigger" "$skill" 2>/dev/null)"
  [ -n "$line" ] || echo "trigger missing: $trigger"
  printf '%s\n' "$line" | grep -qF -- "$(basename "$file")" || echo "the trigger does not name $(basename "$file")"
  [ -f "$root/$file" ] || { echo "file missing: $file"; return; }
  for guard in "$@"; do grep -qF -- "$guard" "$root/$file" || echo "guard text missing from $file: $guard"; done
}

gate2_prerequisite() { path_ok "$1" review 'and run § Gate 1 prerequisite before the engine runs' skills/review/references/ci-gate.md \
  '## Gate 1 prerequisite (Gate 2)' \
  'else "the code changed since Gate 1 closed at {g.sha}" if not same_code(g.sha, session.head_sha)' \
  '(a) "Bounce back — ask the author to close Gate 1 first (recommended); exit"' \
  'case (a): restore_stash(); 🛑 exit — the author runs sdlc:review and locks Gate 1' \
  'session.gate1_skip_note = "⚠️ Gate 1 not closed for this code at review start ({why}) — proceeded unattended (auto)"'; }
gate2_ci() { path_ok "$1" review '§ CI gate; it binds `session.ci`' skills/review/references/ci-gate.md \
  '## CI gate' \
  "Gate 2 never approves over failed checks on HEAD's code" \
  '# fail closed — unread checks never clear the gate' \
  'severity:       CRITICAL'; }
pr_verdict() { path_ok "$1" review 'run Steps 4 and 5' skills/review/references/publish-pr.md \
  'case "✅ APPROVED" if session.ci_hold:' \
  'never approve over unfinished or unread checks' \
  '⚠️ PR head {head_now} changed code since the review — not approving unreviewed code: {session.pr.url}' \
  'ℹ️ Own PR — the verdict stands as the comment; GitHub has no self-review approval'; }
review_override() { path_ok "$1" review 'case (b): read ' skills/review/references/override.md \
  'Never silently accept an override.' \
  'push back on every open gating (MEDIUM+) finding' \
  'require an explicit second confirmation + a one-line reason' \
  'if not confirmed: return to remediate + re-review' \
  'if ec != 0: ❌ Error — override not recorded: {o.error}; return to remediate + re-review'; }
deliver_override() { path_ok "$1" deliver 'and run it: it restates each finding, requires an explicit confirmation plus a reason' skills/deliver/references/override.md \
  'deliver NEVER advances on an override without pushing back first on every open MEDIUM+ finding.' \
  'require an explicit confirmation + a one-line reason'; }
pr_metadata() { path_ok "$1" review 'and run § Fetch + PR metadata' skills/review/references/checkout.md \
  'if ref does not match ^[A-Za-z0-9._/-]+$ or ref starts with "-":' \
  '❌ Error — PR #{session.pr.number} branch name "{ref}" is unsafe to pass to a shell; STOP'; }
pr_checkout() { path_ok "$1" review '§ Checkout choice' skills/review/references/checkout.md \
  '## Checkout choice' \
  'AskUserQuestion → "Review PR #{session.pr.number} ({session.pr.headRefName}) in which checkout?"; options:' \
  'AskUserQuestion → "Stash uncommitted changes as sdlc-review-autostash-<ts> and restore after review?"; options:' \
  '🛑 stop — ask user to commit or stash manually'; }
review_stash() { path_ok "$1" review '`restore_stash()` is ' skills/review/references/checkout.md \
  '## Restore the stash' \
  '⚠️ Stash {session.stash_ref} kept — {here} has uncommitted changes;' \
  'ref = the stash@{k} in `git stash list` whose message ends with {session.stash_ref}' \
  'hit conflicts and stays in `git stash list`'; }
review_stash_last() { path_ok "$1" review 'Step 6   # restore_stash(), always' skills/review/references/publish.md \
  'Always run `restore_stash()`, whatever the Step 3/4/5 answers.'; }
implement_stash() { path_ok "$1" implement 'and run its § Restore' skills/implement/references/stash-restore.md '## Restore'; }
implement_spike() { path_ok "$1" implement 'and run it        # findings doc + commit' skills/implement/references/spike.md 'docs/spikes/'; }
deliver_spike() { path_ok "$1" deliver 'a spike is never reviewed and never gets a PR' skills/deliver/references/spike.md \
  '✅ Done — spike delivered (no PR)' \
  'There is no code to review or ship.'; }
auto_consent() { path_ok "$1" deliver 'which discloses the unattended chain before' skills/deliver/references/auto-consent.md \
  'this banner makes that approval informed consent.' \
  '> I will HALT and hand back if:'; }
planning_gaps() { path_ok "$1" implement 'the scout returned no areas' skills/implement/references/planning-gaps.md \
  '🛑 Hard stop — scope scout returned no areas' \
  'do NOT plan with empty scope' \
  'HARD STOP — present the gate block below' \
  'do NOT proceed past this gate until the user responds'; }
planning_explorers() { path_ok "$1" implement 'the scout found shared infrastructure' skills/implement/references/planning-explorers.md \
  'for name in the Explorers column for this size:' \
  'explorer_aspect = EXPLORER_ASPECTS[name]' \
  'treat as unconfirmed; do NOT plan on them as facts'; }
warnings_and_flakes() { path_ok "$1" implement 'when a pre-commit build or lint warns' skills/implement/references/warnings-and-flakes.md \
  'new_warnings must be ZERO' \
  're-run the test 3 times in isolation' \
  'do NOT silently retry-until-pass'; }
publish_issue() { path_ok "$1" review 'run Steps 3.5 and 3.6' skills/review/references/publish-issue.md \
  'prior_same = [r for r in session.rounds_now[:-1] if same_code(r.reviewed_sha, session.head_sha)]' \
  'skip Step 3.5                 # this code was already handled in an earlier round' \
  'if session.ticket_type != "Bug" OR session.ticket_key is null OR not session.review_committed:'; }

PATHS="gate2_prerequisite gate2_ci pr_verdict review_override deliver_override pr_metadata pr_checkout review_stash \
review_stash_last implement_stash implement_spike deliver_spike auto_consent \
planning_gaps planning_explorers warnings_and_flakes publish_issue"
for p in $PATHS; do
  out="$("$p" "$PLUGIN")"
  # shellcheck disable=SC2001
  if [ -z "$out" ]; then pass "$p: trigger, file and guard text"; else fail "$p"$'\n'"$(sed 's/^/    /' <<<"$out")"; fi
done

# --- mutation cases ---
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
n=0
seed() { n=$((n + 1)); P="$TMP/p$n"; mkdir -p "$P/skills"; local s; for s in review deliver implement; do
  mkdir -p "$P/skills/$s"; cp "$PLUGIN/skills/$s/SKILL.md" "$P/skills/$s/"; cp -R "$PLUGIN/skills/$s/references" "$P/skills/$s/"; done; }
drop() { grep -vF -- "$2" "$P/$1" > "$P/$1.t"; mv "$P/$1.t" "$P/$1"; }
fires() { if grep -qF -- "$3" <<<"$("$2" "$P")"; then pass "guard fires: $1"; else fail "guard silent: $1"; fi; }
R=skills/review/references
seed; drop skills/review/SKILL.md 'case (b): read ';              fires "override trigger removed" review_override 'trigger missing'
seed; rm "$P/$R/override.md";                                     fires "override file removed" review_override 'file missing'
seed; drop $R/override.md 'explicit second confirmation';         fires "override confirmation dropped" review_override 'guard text missing'
seed; drop $R/ci-gate.md 'Bounce back';                           fires "Gate 2 bounce dropped" gate2_prerequisite 'guard text missing'
seed; drop $R/publish-pr.md 'if session.ci_hold';                 fires "approval over a CI hold" pr_verdict 'guard text missing'
seed; drop $R/checkout.md 'unsafe to pass to a shell; STOP';      fires "unsafe branch name accepted" pr_metadata 'guard text missing'
seed; drop $R/checkout.md 'kept — {here} has uncommitted';        fires "stash popped over uncommitted changes" review_stash 'guard text missing'
seed; sed -i.bak 's/deliver\/references\/spike\.md/deliver\/references\/gone.md/' "$P/skills/deliver/SKILL.md"; fires "spike trigger names another file" deliver_spike 'does not name'
seed; rm "$P/skills/implement/references/planning-gaps.md";       fires "plan-gap file removed" planning_gaps 'file missing'
seed; drop skills/implement/references/warnings-and-flakes.md 'retry-until-pass'; fires "flake gate dropped" warnings_and_flakes 'guard text missing'
seed; drop skills/review/references/publish-issue.md 'prior_same = ';             fires "once-per-code dedupe dropped" publish_issue 'guard text missing'

echo "$total checks, $fails failed"
[ "$fails" -eq 0 ]
