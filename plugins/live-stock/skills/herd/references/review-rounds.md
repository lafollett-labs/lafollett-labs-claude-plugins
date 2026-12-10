# Review rounds

Run this on a `review_round` event once Not converging (SKILL.md, Model routing) has raised no red flag. When it does raise one, its question carries this file's patch chain and budget state instead, and nothing below is sent.

## Contents

- Terms
- Patch chains
- Budgets
- One prompt per round

## Terms

| Term | Meaning |
| - | - |
| Gating round | A Gate 1 round of this PR that closed with in-scope MEDIUM+ findings open. It counts from the lane's latest `rung` entry in Decisions that carries one, else from round 1. Clean re-lock rounds and Gate 2 rounds never count. |
| Defect class | The invariant, input class or state transition that a round's fix addressed |
| Practices | The run file's Practices table. A missing table, row or empty cell means its default, and `none` turns a practice or budget off. |

## Patch chains

Round 1 is the baseline and never starts a chain.

```text
new = MEDIUM+ findings first seen in this round (the ledger's first_seen_round)
prev = MEDIUM+ findings first seen in the round before it
if any finding in new is another instance of a defect class that prev's fix addressed:
  chain = that class
  send lane-prompts "fix the class" for chain
  log "patch-chain | <KEY> | rounds <previous round>-<this round> | <chain>"
```

## Budgets

```text
gating = this PR's gating rounds
if Practices' Round budget is a number, gating > it, and no "budget | <KEY> | rounds | <PR>" line exists:
  if a patch chain fired this round: its prompt is the remedy
  elif the open findings fall into one defect class: send lane-prompts "fix the class" for it
  elif the open findings fall into parts of the story a follow-up can take: split through Replanning's File a follow-up and Rescope
  else: escalate (SKILL.md, Escalate: Round budget)
  log "budget | <KEY> | rounds | <PR> | <gating> gating rounds, <remedy>"
usage = herd-usage.js --session <each session id in the row's Session cell>
if Practices' Usage budget is a number, usage's output tokens exceed it, and no "budget | <KEY> | usage" line exists:
  add "<KEY> over its usage budget: <tokens> of <budget> output tokens" to the "For <stand-in>" list
  log "budget | <KEY> | usage | <tokens> of <budget>"
```

## One prompt per round

A round sends the lane at most one prompt from this file. A patch chain's "fix the class" also counts as the Round budget's remedy. herdr queues a prompt sent to a working pane, so the lane acts on it in the round after it lands.
