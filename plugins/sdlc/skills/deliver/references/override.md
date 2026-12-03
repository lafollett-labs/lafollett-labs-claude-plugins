# Engineer Override

Loaded by `sdlc:deliver` Phase 3 when the engineer picks override. Reads `session.review_file`, `session.engineer`, and the round's `gating` findings.

deliver NEVER advances on an override without pushing back first on every open MEDIUM+ finding. Advisory LOW/INFO findings need no override.

```text
restate every open in-scope MEDIUM+ finding:  [{severity}] {title} — {location} — why it genuinely matters
state plainly: "These are legitimate and unresolved. Override and ship with them open?"
require an explicit confirmation + a one-line reason

if not confirmed:
  return to the fix loop (default: remediate)

# confirmed — review-file.js is the single writer of the Overridden Findings block and the Gate Status cell
r = read_review()
g = the round in r.rounds whose n == r.gate1.round
writer = (`node "${CLAUDE_PLUGIN_ROOT}/bin/pr-threads.js" override --pr {r.pr}` if g.source == "pr"      # the round lives on the PR
          else `node "${CLAUDE_PLUGIN_ROOT}/skills/review/bin/review-file.js" override --file "$(git rev-parse --show-toplevel)/{session.review_file}"`)
(o, ec) = {writer} <<'OVERRIDE_JSON'
{"round": {r.gate1.round}, "reviewer": {session.engineer as a JSON string}, "reason": {reason as a JSON string},
 "findings": [{"id": f.id, "title": f.title} for f in gating]}
OVERRIDE_JSON
if ec == 0 and g.source == "pr": goto Phase 6.5        # posted on the PR; nothing to commit
if ec != 0:                                           # 2: unknown / Gate 2 / already-overridden round, or an id not in scope there
  ❌ Error — could not record the override (exit {ec}): {o.error}; the review file is unchanged
  return to the fix loop
top = `git rev-parse --show-toplevel`
`git -C "{top}" add -- '{session.review_file}'`
(_, ec) = `git -C "{top}" commit -m "docs: {session.name} review override" -- '{session.review_file}'`   # only the review file, never other staged changes; CI runs on it
if ec != 0: ⚠️ Warning — the override is recorded but not committed ({stderr}); commit {session.review_file} yourself
goto Phase 6.5                                        # Gate 1 closed by recorded override
```
