# Review rounds

Run on a `review_round` event that SKILL.md routes here.

## Contents

- Terms
- Patch chains
- Budgets
- Over budget
- One prompt per round

## Terms

| Term | Meaning |
| - | - |
| Gating round | A Gate 1 round of this PR that closed with in-scope MEDIUM+ findings open. It counts from the lane's latest `rung` entry in Decisions that carries one, else from round 1. Clean re-lock rounds and Gate 2 rounds never count. |
| Defect class | The invariant, input class or state transition that a round's fix addressed |
| Practices | The run file's Practices table. A row's value is its cell without a leading "default: ", or the template's default when the table, row or cell is missing. A default that defers to the project's instructions resolves against them first, and is `none` when they set nothing. A row is set unless its value is `none`. A budget's number is the first integer in its value. |

## Patch chains

Round 1 is the baseline and never starts a chain. Neither does the first round after the lane's latest `rung` entry.

```text
new = in-scope MEDIUM+ findings first seen in this round (the ledger's first_seen_round)
prev = in-scope MEDIUM+ findings first seen in the round before it
if any finding in new is another instance of a defect class that prev's fix addressed:
  chain = that class
  if a "patch-chain | <KEY> | … | <chain>" line exists since the lane's latest rung entry: nothing   # one class fix per class; Budgets take it from here
  else:
    send lane-prompts "fix the class" for chain (One prompt per round)
    log "patch-chain | <KEY> | rounds <previous round>-<this round> | <chain>"
```

## Budgets

```text
gating = this PR's gating rounds
if Practices' Round budget is a number, gating > it, and no "budget | <KEY> | rounds | <PR> | <gating>" line exists:
  if a "budget | <KEY> | rounds | <PR>" line exists: Over budget (below)        # one remedy, then the stand-in decides
  elif a patch chain fired this round: its prompt is the remedy
  elif the open findings fall into one defect class: send lane-prompts "fix the class" for it (One prompt per round)
  elif the open findings fall into parts of the story a follow-up can take: split through SKILL.md Replanning (File a follow-up, Rescope); if Replanning parked the row: stop here
  else: Over budget (below)
  log "budget | <KEY> | rounds | <PR> | <gating> gating rounds, <remedy>"
usage = herd-usage.js --session <each session id in the row's Session cell>
if Practices' Usage budget is a number, usage's output tokens exceed it, and no "budget | <KEY> | usage" line exists:
  add "<KEY> over its usage budget: <tokens> of <budget> output tokens" to the "For <stand-in>" list
  log "budget | <KEY> | usage | <tokens> of <budget>"
```

## Over budget

Finish routing the other lanes' events in this batch first.

```text
interrupt the lane if it is working
State parked; Hold "<KEY> over round budget"
options = [one more round, rescope or split (SKILL.md Replanning), the stand-in takes over, drop the story]
AskUserQuestion to the stand-in with the gating rounds, the open findings and options; mark the first recommended unless the evidence points to another
match answer:
  one more round -> send lane-prompts "resume"; State reviewing      # the budget line stays; the next gating round asks again
  rescope or split -> SKILL.md Replanning (Rescope, File a follow-up) as the answer says; if Replanning parked the row: stop here; lane-prompts "resume"; State reviewing
  the stand-in takes over -> add "<KEY> over its round budget, parked for you" to the "For <stand-in>" list
  drop the story -> Park (SKILL.md Replanning) with the answer as the reason
drop the Hold unless the stand-in takes over; log "budget | <KEY> | rounds | <PR> | <gating> gating rounds, stand-in's call: <answer>"
```

## One prompt per round

A round sends the lane at most one prompt from this file. A patch chain's "fix the class" also counts as the Round budget's remedy. Interrupt the lane if it is working before sending it, so it never lands as the answer to a later gate.
