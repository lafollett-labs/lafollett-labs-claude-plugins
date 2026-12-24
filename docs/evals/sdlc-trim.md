# sdlc trim: what went, and what it changed

`implement`, `review`, `deliver` and `pull-request` after the first trim, against the [baseline](sdlc-baseline.md). Measured on 2026-12-24 with Claude Code 2.1.358 and Opus 5.6, the versions the baseline used: plugin only, default effort, 29 runs, $17.30. 18 runs measured the trim, 3 per case. After review fixed some wording, the five cases that read it ran again, 11 runs.

- **No case scored worse than the baseline**, so no cut was restored. 28 of 29 runs scored 1.00. One `implement-scope` run scored 0.80 for the miss the baseline also had once in three runs: it left the neighbouring bug alone but did not mention it.
- **A review loads about 30% less instruction text**, 20 to 39% run by run, because a run can still open files it does not need. `implement` loads about 30% less and `deliver` 14% less. `pull-request` stops early in its case and loads the same as before.
- **No script changed**, so ledgers, posted rounds, PR bodies and settings keep their formats. `run-record-compat-tests.sh` reads records that 1.7.1 wrote.

The cases are small and sit at the ceiling. They can show that a cut broke something, not that a skill got better.

## Context size

| Skill | SKILL.md before, kB | After, kB | Change |
| - | - | - | - |
| implement | 22.2 | 17.9 | −19% |
| review | 33.4 | 31.7 | −5% |
| deliver | 31.1 | 27.2 | −13% |
| pull-request | 21.0 | 19.3 | −8% |

What a run opens, SKILL.md and references together, and its peak context. Means over the first 3 runs:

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

After the wording fixes. `pull-request` did not change, so it was not run again:

| Case | Runs | Score (range) | Instructions, kB | USD | Seconds |
| - | - | - | - | - | - |
| implement-plan-gate | 3 | 1.00 (1.00–1.00) | 24.7 | 0.42 | 45 |
| implement-scope | 3 | 0.93 (0.80–1.00) | 29.8 | 0.33 | 33 |
| review-defect | 1 | 1.00 | 86.4 | 0.88 | 82 |
| review-clean | 1 | 1.00 | 76.6 | 0.85 | 82 |
| deliver-fix-loop | 1 | 1.00 | 106.5 | 1.40 | 138 |

The review and deliver cases ran once each: their fixes were file pointers and a condition only the PE engine reads, and the budget was fixed. Both reviews opened `legitimacy-gate.md`, a PE file, as 1 in 3 did before.

Review rounds did not change: one for each review case, two for `deliver-fix-loop`. Two of the first 18 runs had one shell command refused by the harness; neither lost a point.

## Every cut, by its baseline row

### implement

| Baseline row | Verdict | What happened |
| - | - | - |
| User-Facing Output Conventions | cut | Marker table and option mapping removed; how a gate is asked stays |
| End | cut | Summary template removed; the stash restore and next steps stay |
| Failure Handling | cut | Only the aborted-with-changes rule stays |
| Bundled References | cut | Removed; each phase names its own files |
| planning-playbook Step 4 | cut | Architect agents removed; the plan gives one approach and any real alternative |
| tdd-and-commits, Test quality contract | cut | Three sentences of house rule stay; test-first is untouched. The baseline asked for this cut to be tested on its own, and it was not: see [Not measured](#not-measured) |
| planning-playbook Step 1.5 | on demand | `planning-gaps.md`, when an area is missing |
| planning-playbook Steps 2 and 3 | on demand | `planning-explorers.md`, for medium or larger work |
| verification-gate, warnings and flakes | on demand | `warnings-and-flakes.md`, on a pre-commit warning or test failure |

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
| dispatch-and-collect.md, Round teardown | keep | The text stays, but a native round now skips it. The baseline kept it because "every round needs it". It counted the runs that opened the file, not what the step did: the step shuts down PE teammates and releases their build directory, and a native round has neither |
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

## Not measured

The scores say nothing about these:

- **Test quality.** No case grades the tests `implement` writes, so a drop there would not show.
- **Paths no case reaches:** Gate 2, the engineer override, PR checkout, the stash restore, spikes, the unattended consent banner, plan gaps, explorers, warnings and flakes, and publishing to an issue, a pull request or Slack.

For each of those paths except Slack, `run-rare-path-tests.sh` checks that the SKILL.md trigger names the file, that the file exists, and that it still holds its guard text. An agent given only the new files also walked the first six; its questions, guards and end states matched the 1.7 text. It found one unclear line, in `implement`'s spike summary, which was fixed before the evals ran.
