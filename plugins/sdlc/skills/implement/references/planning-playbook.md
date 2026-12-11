# Planning Playbook — Phase 3

Detailed planning procedure for the `implement` skill. Load when entering Phase 3.

## Contents

- Foundational Rule
- Step 1 — Scope Scout
- Step 1.5 — Multi-Area Verification Gate
- Step 2 — Classify Size from Scout Findings
- Step 3 — Spawn Additional Explorers (M or larger only)
- Step 4 — Spawn Architect Agents
- Step 5 — Consolidate and Present
- Step 6 — HARD STOP

## Foundational Rule

```text
for every claim made by any agent (scout, explorer, architect) or the consolidated plan:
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
read scout.findings in full
do NOT skip — even on tickets that read as trivial
```

## Step 1.5 — Multi-Area Verification Gate

```text
if scout.areas is empty:
  🛑 Hard stop — scope scout returned no areas
  AskUserQuestion → "Scope scout found no areas — how to proceed?"; options:
    (a) "Re-run scout with a refined prompt"
    (b) "Confirm ticket touches no code (docs-only / config-only)"
    (c) "Wrong working directory — open the right repo and re-run"
  do NOT proceed to size classification with empty scope

  match user_response:
    case (a):
      re-run Step 1 (Scope Scout) with refined prompt
    case (b):
      session.plan_size = "XS"
      goto Step 5 with a one-line plan        # item 6 says "confirmed docs-only / config-only"; Step 6 still gates it
    case (c):
      ❌ Error — tell user to open the correct repo and re-run /implement; STOP

for area in scout.areas:
  if Glob(area.path) or Read(area.path) returned results:
    area.status = "verified"
  else:
    area.status = "not_found"

if all areas verified:
  goto Step 2
else:
  HARD STOP — present the gate block below
```

Gate (⚠️ Multi-area gap — planning cannot continue safely). List the gap areas in the
question context (one `• {area} — {why the ticket implies it}` per missing area), then:

```text
AskUserQuestion → "Areas relevant to this ticket are missing from the working directory — how to proceed?"; options:
  (a) "Provide the path(s) — open the missing repo(s) as an additional working directory or symlink them in, then re-run /implement {session.ticket_key}"
  (b) "Provide a description — paste the interface / API contract / schema / spec for each missing area so architects design without reading code"
  (c) "Confirm out of scope — this ticket does NOT touch the listed area(s); planning proceeds without them"
do NOT proceed past this gate until the user responds
```

Handle response:

```text
match user_response:
  case (a):
    re-run Step 1 (Scope Scout) with new path(s) available
  case (b):
    architects design from the pasted description and MUST NOT infer beyond it; Step 5 item 6 lists it
    goto Step 2
  case (c):
    scout.areas = the verified areas; Step 5 item 6 lists each excluded one
    if scout.areas is empty: goto Step 1.5           # the empty-scope question
    goto Step 2
```

## Step 2 — Classify Size from Scout Findings

Size is determined by what the scout found, not by the ticket text.

| Size | Scout signal |
| - | - |
| XS/S | 1–3 files, localized, no cross-cutting concerns |
| M | A few related files, minor shared concerns |
| L/XL | Many files, shared infrastructure, uncertain architecture, risky patterns |

```text
session.plan_size = chosen size from the table above
                    (XS / S / M / L / XL)

if scout finds unexpected complexity in a "simple" ticket:
  classify up — do not ignore the signal
```

## Step 3 — Spawn Additional Explorers (M or larger only)

Spawn each in a single message (parallel when count >= 2):

```text
for explorer_aspect in EXPLORER_ASPECTS_FOR_SIZE:
  Agent(
    subagent_type = "Explore",
    description   = explorer_aspect.description,
    prompt        = explorer_aspect.prompt
  )
```

`EXPLORER_ASPECTS_FOR_SIZE`:

```text
M:    [similar_features]
L/XL: [similar_features, architecture_and_abstractions, testing_patterns]
```

`EXPLORER_ASPECTS` — each aspect has a description and a fully-specified prompt:

```text
similar_features:
  description: "Find similar features in the codebase"
  prompt:      "Find 5–10 files in this codebase that implement features similar
                to {ticket.title}. Return file paths confirmed via Glob or Read,
                a one-line summary per file, and pattern names worth reusing.
                Mark any file you cannot verify as UNCONFIRMED."

architecture_and_abstractions:
  description: "Map the architectural seams this work will cross"
  prompt:      "Identify the architectural layers, abstractions, and module
                boundaries touched by {ticket.title}. Return: layer names,
                key interfaces, where the new work crosses each boundary,
                and any inversion-of-control / DI plumbing that affects design.
                Glob/Read each named file before claiming it."

testing_patterns:
  description: "Map testing conventions used in this area"
  prompt:      "Find the testing patterns / harness / fixtures used by code
                near the files touched by {ticket.title}. Return: test file
                naming, runner config, fixture conventions, and any pattern
                used to test behavior across the architectural seam this
                work will cross. Verify each file exists in the working tree."
```

Each explorer returns 5–10 key files to read. Files MUST be Glob- or Read-verified.

```text
after all explorers return:
  read the listed files before spawning architects
  if explorer listed unconfirmed files:
    treat as unconfirmed; do NOT pass to architects as facts
```

## Step 4 — Spawn Architect Agents

Spawn in parallel — single message, multiple `Agent` tool calls:

```text
for architect_approach in ARCHITECT_APPROACHES_FOR_SIZE:
  Agent(
    subagent_type = "Plan",
    description   = architect_approach.description,
    prompt        = architect_approach.prompt
  )
```

`ARCHITECT_APPROACHES_FOR_SIZE`:

```text
XS/S: [pragmatic]
M:    [minimal, clean]                # two architects, presented side-by-side
L/XL: [minimal, clean, pragmatic]
```

Approach definitions:

```text
minimal   — smallest-change, lowest risk
clean     — idiomatic, best long-term maintainability
pragmatic — balance of speed and quality
```

## Step 5 — Consolidate and Present

Present this to the user:

```text
1. Approach summaries        — 2–3 sentences each
2. Trade-offs                — table or bullets
3. Recommendation            — with reasoning
4. Key files                 — verified existing files to modify
                               new files clearly labelled (new)
5. Test strategy             — Red / Green / Blue TDD discipline
6. Known risks, assumptions, or scope questions:
   - Any areas excluded per Step 1.5 (c)         → labelled "assumed out of scope"
   - Any user-provided specs per Step 1.5 (b)    → labelled "⚠️ unverified: user-provided"
   - An empty scope confirmed per Step 1.5        → labelled "confirmed docs-only / config-only"
   - Any cross-project deps not verifiable locally
7. AC → behavior map         — for each ticket AC, list the behavior(s) and file(s)
                               that will implement it; engineers reference these
                               indices in Phase 4 commit-message footers
                               (e.g., commit body "AC: 1, 3")
8. PE hint                   — the PEs `--engine pe` would dispatch (the default native engine dispatches none)
```

```text
existing = the key files that exist in the working tree, comma-joined
p = node "${CLAUDE_PLUGIN_ROOT}/skills/review/bin/scope.js" classify --root "$(git rev-parse --show-toplevel)" --mode files --targets '{existing}'
session.matched_pes = ["sdlc:" + pe for pe in p.matched_pes] if existing and exit == 0 else []   # carried into End's summary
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
