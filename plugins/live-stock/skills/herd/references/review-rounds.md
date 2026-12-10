# Review rounds

Run on a `review_round` event that SKILL.md routes here.

## Contents

- Terms
- Budgets
- Over budget

## Terms

| Term | Meaning |
| - | - |
| Gating round | A Gate 1 round of this PR that closed with in-scope MEDIUM+ findings open. It counts from the lane's latest `rung` entry in Decisions that carries one, else from round 1. Clean re-lock rounds and Gate 2 rounds never count. |
| Practices | The run file's Practices table, read as its preamble says. A budget's number is the first integer in its value. |

## Budgets

```text
gating = this PR's gating rounds
if Practices' Round budget is a number, gating > it, and no "budget | <KEY> | rounds | <PR> | <gating>" line exists since the lane's latest rung entry that carries a round:
  Over budget (below)
usage = herd-usage.js --session <each session id in the row's Session cell>
if Practices' Usage budget is a number, usage's output tokens exceed it, and no "budget | <KEY> | usage" line exists:
  add "<KEY> over its usage budget: <tokens> of <budget> output tokens" to the "For <stand-in>" list
  log "budget | <KEY> | usage | <tokens> of <budget>"
```

## Over budget

Finish routing the other lanes' events in this batch first.

```text
if the lane is blocked at a gate: answer it per gate-answers first
interrupt the lane if it is working
State parked; Hold "<KEY> over round budget"
options = [one more round, rescope or split (SKILL.md Replanning), the stand-in takes over, drop the story]
AskUserQuestion to the stand-in with the gating rounds, the open findings and options; mark the first recommended unless the evidence points to another
log "budget | <KEY> | rounds | <PR> | <gating> gating rounds, stand-in's call: <answer>"
match answer:
  one more round -> drop the Hold; send lane-prompts "resume"; State reviewing      # the next gating round asks again
  rescope or split -> SKILL.md Replanning (Rescope, File a follow-up) as the answer says
                      if Replanning parked the row: stop here
                      drop the Hold; State reviewing; send lane-prompts "resume" unless Replanning already prompted the lane
  the stand-in takes over -> add "<KEY> over its round budget, parked for you" to the "For <stand-in>" list
  drop the story -> drop the Hold; Park (SKILL.md Replanning) with the answer as the reason
```
