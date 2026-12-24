# Planning Gaps

Loaded by SKILL.md Phase 3 when the scope scout returned no areas, or named one that is not in the working tree. Steps named here are planning-playbook.md's.

## Step 1.5 — Multi-Area Verification Gate

```text
if scout.areas is empty:
  🛑 Hard stop — scope scout returned no areas
  AskUserQuestion → "Scope scout found no areas — how to proceed?"; options:
    (a) "Re-run scout with a refined prompt"
    (b) "Confirm ticket touches no code (docs-only / config-only)"
    (c) "Wrong working directory — open the right repo and re-run"
  do NOT plan with empty scope

  match user_response:
    case (a):
      re-run Step 1 (Scope Scout) with refined prompt
    case (b):
      goto Step 5 with a one-line plan        # item 5 says "confirmed docs-only / config-only"; Step 6 still gates it
    case (c):
      ❌ Error — tell user to open the correct repo and re-run /implement; STOP

for area in scout.areas:
  if Glob(area.path) or Read(area.path) returned results:
    area.status = "verified"
  else:
    area.status = "not_found"

if all areas verified:
  return to the playbook
else:
  HARD STOP — present the gate block below
```

Gate (⚠️ Multi-area gap — planning cannot continue safely). List the gap areas in the
question context (one `• {area} — {why the ticket implies it}` per missing area), then:

```text
AskUserQuestion → "Areas relevant to this ticket are missing from the working directory — how to proceed?"; options:
  (a) "Provide the path(s) — open the missing repo(s) as an additional working directory or symlink them in, then re-run /implement {session.ticket_key}"
  (b) "Provide a description — paste the interface / API contract / schema / spec for each missing area so the plan is designed without reading code"
  (c) "Confirm out of scope — this ticket does NOT touch the listed area(s); planning proceeds without them"
do NOT proceed past this gate until the user responds
```

Handle response:

```text
match user_response:
  case (a):
    re-run Step 1 (Scope Scout) with new path(s) available
  case (b):
    design from the pasted description and MUST NOT infer beyond it; Step 5 item 5 lists it
    return to the playbook
  case (c):
    scout.areas = the verified areas; Step 5 item 5 lists each excluded one
    if scout.areas is empty: goto Step 1.5           # the empty-scope question
    return to the playbook
```
