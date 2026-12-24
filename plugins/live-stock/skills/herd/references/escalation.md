# Escalation

| Situation | To | How |
| - | - | - |
| Scope, design or review dispute the reviewer can settle | reviewer | Escalation message: one question, options, a recommendation; carry on meanwhile |
| Credentials, settings, production access | stand-in | Park the item; note it on the PR or issue and in the "For <stand-in>" list |
| finish stopped short of a closed issue (finish.md failure exit) | stand-in | The row is parked with a Hold; tell the stand-in once (Escalation message) |
| Base CI failed, stalled or missing after a merge (SKILL.md Park on main) | stand-in | The row is parked with a Hold; tell the stand-in once (Escalation message) |
| A lane's PR closed without merging | stand-in | One question: reopen, rescope or drop the story; then Close the lane (SKILL.md Merge) |
| A right-column replanning item | reviewer or stand-in, per the item | As above; the lane waits on that item only |
| A lane stops converging in review (SKILL.md Not converging) | stand-in | The lane is parked; AskUserQuestion with the evidence and the Not converging choices |
| The reviewer requests changes a second time on the same PR (Reviewer changes twice) | stand-in | The row is parked with a Hold; tell the stand-in once (Escalation message) with the reviewer's rounds and open findings |
| A lane reports a secret finding, or asks to run a force-push (other than `--force-with-lease` to its own branch), a settings change or production access | stand-in | Stop that item; tell the stand-in now (Escalation message) |

## Escalation message

One question, the options, a recommendation.

| To | Where |
| - | - |
| Reviewer | The PR's Slack announcement thread when the row's Announcement is a Slack link; else the reviewer's Slack DM when the run file has their Slack user id and Slack is on; else a top-level PR comment that mentions the reviewer's login |
| Stand-in, and the answer blocks the loop | AskUserQuestion in this session |
| Stand-in, otherwise | A line in the run file's "For <stand-in>" list, also said in the conductor's next message |

```text
<KEY> <project>#<n>: <one-sentence question>
Options: (a) <option>; (b) <option>
Recommendation: <a|b>, because <one clause>
Carrying on with: <what the lane does meanwhile>
```

Nudge the reviewer at most once per PR per working day. A lane waits only on the item escalated; at a plan gate that item is the whole plan.

## Reviewer changes twice

```text
Reviewer changes twice:                         # no further fix round without the stand-in
  if the row already has the Hold below: nothing
  State parked; Hold "<KEY> reviewer requested changes twice" (unparks when the stand-in answers)
  escalate to the stand-in once (Escalation message) with the reviewer's reviews from each round and the findings still open;
    options: one more fix round, the stand-in takes the PR over, or rescope or drop the story
  on "one more fix round": log "reviewer-changes | <KEY> | allow round <n> | stand-in's call"; drop the Hold; State pr-open; lane-prompts "fix findings"
```
