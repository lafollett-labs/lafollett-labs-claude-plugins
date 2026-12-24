# Planning Playbook — Phase 3

Detailed planning procedure for the `implement` skill. Load when entering Phase 3.

## Contents

- Foundational Rule
- Step 1 — Scope Scout
- Step 5 — Consolidate and Present
- Step 6 — HARD STOP

## Foundational Rule

```text
for every claim made by any agent (scout, explorer) or the consolidated plan:
  if the claim is NOT backed by Read / Grep / Glob on a file that exists in the working tree:
    drop the claim
```

## Step 1 — Scope Scout

Spawn ONE agent before sizing:

```text
Agent(
  subagent_type = "Explore",
  description   = "Scope scout for {session.ticket_key}",
  prompt        = SCOUT_PROMPT
)
```

`SCOUT_PROMPT`:

```text
Given this ticket: {ticket_title} — {AC_summary}.

Identify every area of the codebase this work is likely to touch.
For each area, verify it exists in the working tree (Glob / Read).

Return:
  - Affected modules / files — file paths confirmed by Glob or Read
  - Cross-cutting concerns — auth, validation, shared types, DB schema, tests
  - Complexity signals — shared infrastructure, risky patterns, large fan-out
  - Unconfirmed areas — areas the ticket implies that are NOT present in
    the current working tree (e.g., a different repo, a microservice at
    a different path)

Distinguish clearly between "confirmed in working tree" and "implied by
ticket but not found here". Keep it brief — scope assessment, not deep-dive.
```

```text
read scout.findings in full; confirm each area it names by Glob or Read
do NOT skip — even on tickets that read as trivial
```

```text
no areas, or an area not in the working tree               → run planning-gaps.md before going on (a HARD STOP)
shared infrastructure, cross-cutting concerns, or > ~3 files → run planning-explorers.md
```

## Step 5 — Consolidate and Present

Present this to the user:

```text
1. Approach                  — the one you recommend, with reasoning
2. Real alternatives         — only ones worth choosing, with the trade-off
3. Key files                 — verified existing files to modify
                               new files clearly labelled (new)
4. Test strategy             — Red / Green / Blue TDD discipline
5. Known risks, assumptions, or scope questions:
   - Any areas excluded per planning-gaps.md (c)      → labelled "assumed out of scope"
   - Any user-provided specs per planning-gaps.md (b) → labelled "⚠️ unverified: user-provided"
   - An empty scope confirmed per planning-gaps.md     → labelled "confirmed docs-only / config-only"
   - Any cross-project deps not verifiable locally
6. AC → behavior map         — for each ticket AC, list the behavior(s) and file(s)
                               that will implement it; engineers reference these
                               indices in Phase 4 commit-message footers
                               (e.g., commit body "AC: 1, 3")
7. PE hint                   — the PEs `--engine pe` would dispatch (the default native engine dispatches none)
```

```text
existing = the key files that exist in the working tree, comma-joined
p = node "${CLAUDE_PLUGIN_ROOT}/skills/review/bin/scope.js" classify --root "$(git rev-parse --show-toplevel)" --mode files --targets '{existing}'
session.matched_pes = ["sdlc:" + pe for pe in p.matched_pes] if existing and exit == 0 else []
print "With --engine pe, review would dispatch: " + join(session.matched_pes, ", ") if session.matched_pes
```

## Step 6 — HARD STOP

```text
if session.incident and Phase 3 has not handed the gate back on escalate: skip this step   # the plan reviewer answers it
present the plan above
q = "Approve this plan?" + (" (--auto: approving runs implementation unattended; any halt hands control back)" if session.auto else "")
q = d.concern + " — " + q if Phase 3 handed the gate back on escalate
AskUserQuestion → "{q}"; options:
  (a) "Approve & implement (recommended) — proceed to Phase 4"
  (b) "Revise — I'll describe changes (use the prompt's free-text / Other reply)"
```

Approval logic:

```text
if user picked option (a) OR user_response.lower().strip() in ["approved", "approve", "go", "lgtm", "proceed", "ship it"]:
  proceed to Phase 4 (Implementation)
else:   # option (b), or any free-text feedback (incl. partial approval like "looks good but tweak X")
  for every revision, surface a diff against the prior plan:
    added:     list new ACs, files, behaviors, or risk items
    removed:   list dropped items
    unchanged: indicate stability of the rest
  revise plan based on feedback, re-present (with the diff block)
  do NOT loop back to Phase 2
  do NOT start implementation

revision count is uncapped — engineer iterates until satisfied
```
