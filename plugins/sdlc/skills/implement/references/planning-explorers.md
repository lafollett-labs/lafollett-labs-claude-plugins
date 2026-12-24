# Planning Explorers

Loaded by SKILL.md Phase 3 when the scope scout found medium or larger work. Judge the size by what the scout found, not by the ticket text.

| Size | Scout signal | Explorers |
| - | - | - |
| M | A few related files, minor shared concerns | similar_features |
| L/XL | Many files, shared infrastructure, uncertain architecture, risky patterns | similar_features, architecture_and_abstractions, testing_patterns |

Spawn each in a single message (parallel when count >= 2):

```text
for name in the Explorers column for this size:
  explorer_aspect = EXPLORER_ASPECTS[name]
  Agent(
    subagent_type = "Explore",
    description   = explorer_aspect.description,
    prompt        = explorer_aspect.prompt
  )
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
  read the listed files before writing the plan
  if explorer listed unconfirmed files:
    treat as unconfirmed; do NOT plan on them as facts
```
