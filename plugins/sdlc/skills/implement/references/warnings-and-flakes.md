# Warnings and Flakes

Loaded by SKILL.md Phase 4 when a pre-commit build or lint warns on a touched file, or a pre-commit test fails or errors.

## Warnings waive lifecycle

Applies to build and lint.

```text
new_warnings         = warnings on touched files at HEAD but NOT at session.branch_cut
preexisting_warnings = warnings on touched files at session.branch_cut

before every commit:
  new_warnings must be ZERO
  if any (file, line, code) in preexisting_warnings is not in session.waived_warnings.warnings (unset before the first prompt):
    report the list ONCE in the question context, then:
    AskUserQuestion → "Pre-existing warnings on touched files — how to handle?"; options:
      (a) "fix-in-scope — expand plan to fix them"
      (b) "waive-for-branch — accept for this branch"
      (c) "waive-and-ticket — open a follow-up issue (sdlc:plan create-standalone), then accept"
    if (a): expand the plan through tdd-and-commits.md § Scope expansion
    if (c): open the follow-up issue first
    session.waived_warnings = {disposition: the chosen option's name, warnings: preexisting_warnings,
                               followup_ticket: "#<new issue number>" if (c) else null}
```

## Flake handling

Within the test axis.

```text
if test outcome on initial run is fail OR error (assertion failure, crash, or timeout):
  re-run the test 3 times in isolation
  match outcome_set across 4 runs:
    case [fail, fail, fail, fail]:  real failure — fix the bug, do NOT treat as flake
    case anything mixed (≥1 pass AND ≥1 fail across the 4 runs):  flake
      🟡 Waiting on you — flaky test detected: {test_name}
      AskUserQuestion → "Flaky test {test_name} — how to proceed?"; options:
        (a) "Fix the flake before committing (recommended)"
        (b) "Quarantine — mark skip + open a follow-up issue, then proceed"
        (c) "Accept and commit anyway — last resort; note flake in commit message"
      do NOT silently retry-until-pass
```
