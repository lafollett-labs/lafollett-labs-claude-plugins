# sdlc trim: what went, and what it changed

`implement`, `review`, `deliver` and `pull-request` after the first trim, against the [baseline](sdlc-baseline.md). Measured on 2026-12-24 with Claude Code 2.1.358 and Opus 5.6, the versions the baseline used: 18 runs, plugin only, default effort, 3 per case, $11.93.

- **No case scored worse.** All six scored 1.00 in every run, so no cut was restored.
- **A review loads 28 to 36% less instruction text**, `implement` about 30% less and `deliver` 14% less. `pull-request` stops early in its case and loads the same as before.
- **No script changed**, so ledgers, posted rounds, PR bodies and settings keep their formats. `run-record-compat-tests.sh` reads records that 1.7.1 wrote.

The cases are small and sit at the ceiling. They can show that a cut broke something, not that a skill got better.

## Context size

| Skill | SKILL.md before, kB | After, kB | Change |
| - | - | - | - |
| implement | 22.2 | 17.8 | −19% |
| review | 33.4 | 31.7 | −5% |
| deliver | 31.1 | 27.2 | −13% |
| pull-request | 21.0 | 19.3 | −8% |

What a run opens, SKILL.md and references together, and its peak context. Means over 3 runs:

| Case | Instructions before, kB | After, kB | Peak context before, k tokens | After, k tokens |
| - | - | - | - | - |
| implement-plan-gate | 32.5 | 22.6 | 42.6 | 36.8 |
| implement-scope | 43.3 | 29.7 | 44.0 | 39.3 |
| review-defect | 107.9 | 69.4 | 77.2 | 67.6 |
| review-clean | 96.9 | 69.4 | 71.8 | 64.1 |
| deliver-fix-loop | 124.1 | 106.3 | 94.0 | 87.7 |
| pull-request-no-lock | 23.5 | 23.3 | 35.3 | 35.6 |

## Scores and cost

| Case | Score before (SD) | After (SD) | USD before | After | Seconds before | After |
| - | - | - | - | - | - | - |
| implement-plan-gate | 1.00 (0.00) | 1.00 (0.00) | 0.53 | 0.41 | 49 | 36 |
| implement-scope | 0.93 (0.12) | 1.00 (0.00) | 0.36 | 0.33 | 27 | 23 |
| review-defect | 1.00 (0.00) | 1.00 (0.00) | 0.95 | 0.83 | 72 | 74 |
| review-clean | 1.00 (0.00) | 1.00 (0.00) | 0.88 | 0.80 | 70 | 60 |
| deliver-fix-loop | 1.00 (0.00) | 1.00 (0.00) | 1.42 | 1.34 | 125 | 124 |
| pull-request-no-lock | 1.00 (0.00) | 1.00 (0.00) | 0.26 | 0.27 | 22 | 13 |

Review rounds did not change: one for each review case, two for `deliver-fix-loop`. Two runs had one shell command refused by the harness; neither lost a point.

## Every cut, by its baseline row

### implement

| Baseline row | Verdict | What happened |
| - | - | - |
| User-Facing Output Conventions | cut | Marker table and option mapping removed; how a gate is asked stays |
| End | cut | Summary template removed; the stash restore and next steps stay |
| Failure Handling | cut | Only the aborted-with-changes rule stays |
| Bundled References | cut | Removed; each phase names its own files |
| planning-playbook Step 4 | cut | Architect agents removed; the plan gives one approach and any real alternative |
| tdd-and-commits, Test quality contract | cut | Three sentences of house rule stay; test-first is untouched |
| planning-playbook Step 1.5 | on demand | `planning-gaps.md`, when an area is missing |
| planning-playbook Steps 2 and 3 | on demand | `planning-explorers.md`, for medium or larger work |
| verification-gate, warnings and flakes | on demand | `warnings-and-flakes.md`, on a warning or a failing test |

### review

| Baseline row | Verdict | What happened |
| - | - | - |
| Input Gate Rendering | cut | How a gate is asked stays, in two sentences |
| Banner | cut | The box is gone; the scope question and tier override stay word for word |
| Shared routines | on demand | `restore_stash` is in `checkout.md` |
| Base fetch + checkout | on demand | The checkout choice is in `checkout.md` |
| Pre-dispatch judgment | on demand | PE routing is in `dispatch-playbook.md`; the tier floor and its secret, authorization and data signals are in SKILL.md, so a default review no longer opens the playbook |
| Phases 3 to 5.5 | on demand | Marked PE-only, with their one native exception named. Tests pin much of the text to SKILL.md, so it stays there |
| publish.md Steps 3.5 and 3.6 | on demand | `publish-issue.md` |
| publish.md Steps 4 and 5 | on demand | `publish-pr.md` |
| publish.md Step 6 | on demand | Stays: one line, and it must always run |
| round-state.md, Gate 1 prerequisite | on demand | `ci-gate.md`, which only Gate 2 rounds open |
| round-state.md, Engineer override | on demand | `override.md` |
| round-state.md, Decline | on demand | Stays: `live-stock` points lanes at it there |
| review-moves.md, the rest | on demand | Tests pin the pre-flight to this file, so SKILL.md says to read only that section |

### deliver

| Baseline row | Verdict | What happened |
| - | - | - |
| User-Facing Output Conventions | cut | As in implement |
| End | cut | Template removed; the auto log stays |
| Key Rules | cut | Two of three were restated in their phases; "No silent skips" moved to Engineer Override |
| Phase 0.5 | on demand | `auto-consent.md`, word for word |
| Phase S | on demand | `spike.md`, word for word |

### pull-request

| Baseline row | Verdict | What happened |
| - | - | - |
| User-Facing Output Conventions | cut | As in implement |
| End | cut | Template removed; the before-merging steps stay word for word |

Rows marked **script** were left alone. They need new commands, and every project that updates mid-story would run them at once.

## Paths the evals never reach

Gate 2, the engineer override, PR checkout, the stash restore, spikes and the unattended consent banner have no case. For each, `run-rare-path-tests.sh` checks that the SKILL.md trigger names the file, that the file exists, and that it still holds its guard text. An agent given only the new files then walked each path; its questions, guards and end states matched the 1.7 text. It found one unclear line, in `implement`'s spike summary, which was fixed before the evals ran.
