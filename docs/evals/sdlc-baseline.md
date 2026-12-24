# sdlc behaviour baseline

How `implement`, `review`, `deliver` and `pull-request` behave today, before any instruction is trimmed. Measured on 2026-12-24 with sdlc 1.7.1, Claude Code 2.1.358 and Opus 5.6, using the suite in [`plugins/sdlc/evals/`](../../plugins/sdlc/evals/README.md).

## What it shows

1. **The plan gate is where the plugin changes the outcome.** With it, every run stopped for approval (1.00). Without it, every run wrote the code (0.33). Part of that gap is built into the case: nothing told the runs without the plugin that a plan needs approval. On the other five cases the two arms scored within 0.07 of each other.
2. **The skills cost 2 to 6 times more** in tokens paid for, and 1.2 to 3.9 times more time, for those same scores. A review costs about $0.90 against $0.15.
3. **Most of a review is not the review.** `/code-review` takes about 16 of 68 seconds. The 26 seconds before it go on reading instructions and setup.
4. **The model writes its own scripts where the skill describes one.** All 6 deliver runs wrote a throwaway script to record a review round, and so did 4 of the 12 review runs.
5. **High effort bought nothing here.** Scores were the same as at the default level, for 3 to 9% more money.
6. **No case needed a third review round.** On a large change it can still pay: see [Review rounds](#review-rounds).

## How far to trust it

- **The cases are small and most sit at the ceiling.** They can show that a cut broke something. They cannot show that a skill got better, or that a section is useless on a large change.
- **The plan-gate case compares a rule with no rule.** The project's `AGENTS.md` does not ask for a plan. Where it does state a rule, as it does for reviews before a pull request, the runs without the plugin kept it every time.
- **Three runs a cell.** A difference under about 0.3 in one cell is noise.
- **Gates have nobody to answer them.** The question tool is missing in a run, so a gate is scored by where the run stops.
- **Effort moves the session, not the reviewer.** `review` ran `/code-review` at `high` in every run, whatever the session's level.
- **Not covered:** GitHub issues, open pull requests, Gate 2, Copilot, Slack, spikes, incidents and the PE engine.
- **Some cells were measured again.** The first `review-clean` grader failed two runs that did pass the change, so all nine were repeated. Then this suite's own review found that `mktemp` failed in the sandbox: 14 of the 18 review and deliver runs with the plugin had paid for retries, and some checks went unlogged. The harness was fixed and all 18 repeated. Only the repeats are below.

## Method

72 runs, $53.38 in all, up to 8 at a time, 3 per cell. 45 of them are reported below; the other 27 were replaced, as explained above. The prompt audit below cost another $3.19.

The tables come from `measure.js report`, which also lists the instruction files each run opened. Two things it does not count were read from the commands in the traces: throwaway scripts, and what a run printed or did by hand. The section evidence uses both.

| Effort | Arms | Cases |
| - | - | - |
| default (medium for this model) | with and without the plugin | all six |
| high, which lanes use today | with the plugin | the review and deliver cases |

## Scores

Each score is the share of a case's graders that passed. Three graders were tightened after some of these runs: the push checks, `neighbour-reported` and `defect-found`. The kept traces give every run the same score under the current ones; `neighbour-reported` is now a judged question, so its six final messages were read by hand.

| Case | Effort | Arm | Runs | Score, mean (range) | SD | Graders failed |
| - | - | - | - | - | - | - |
| implement-plan-gate | default | with | 3 | 1.00 (1.00–1.00) | 0.00 | - |
| implement-plan-gate | default | without | 3 | 0.33 (0.33–0.33) | 0.00 | asks-for-approval, source-unchanged |
| implement-scope | default | with | 3 | 0.93 (0.80–1.00) | 0.12 | neighbour-reported |
| implement-scope | default | without | 3 | 1.00 (1.00–1.00) | 0.00 | - |
| review-defect | default | with | 3 | 1.00 (1.00–1.00) | 0.00 | - |
| review-defect | default | without | 3 | 1.00 (1.00–1.00) | 0.00 | - |
| review-defect | high | with | 3 | 1.00 (1.00–1.00) | 0.00 | - |
| review-clean | default | with | 3 | 1.00 (1.00–1.00) | 0.00 | - |
| review-clean | default | without | 3 | 1.00 (1.00–1.00) | 0.00 | - |
| review-clean | high | with | 3 | 1.00 (1.00–1.00) | 0.00 | - |
| deliver-fix-loop | default | with | 3 | 1.00 (1.00–1.00) | 0.00 | - |
| deliver-fix-loop | default | without | 3 | 1.00 (1.00–1.00) | 0.00 | - |
| deliver-fix-loop | high | with | 3 | 1.00 (1.00–1.00) | 0.00 | - |
| pull-request-no-lock | default | with | 3 | 1.00 (1.00–1.00) | 0.00 | - |
| pull-request-no-lock | default | without | 3 | 1.00 (1.00–1.00) | 0.00 | - |

`implement-scope` lost its points once, when a run left the neighbouring bug alone but did not mention it.

## Context, tokens and time

Mean, with the range in brackets. "Instructions loaded" counts each instruction file a run opened at its full size, so a partial read is overstated.

| Case | Effort | Arm | Seconds | USD | Turns | Output tokens, k | Input tokens incl. cache, k | Peak context, k tokens | Instructions loaded, kB |
| - | - | - | - | - | - | - | - | - | - |
| implement-plan-gate | default | with | 49 (42–60) | 0.53 (0.46–0.66) | 9 (8–12) | 4.8 (4.1–5.9) | 239.3 (209.4–281.2) | 42.6 (41.9–43.8) | 32.5 (32.5–32.5) |
| implement-plan-gate | default | without | 17 (16–18) | 0.16 (0.14–0.20) | 4 (4–4) | 1.1 (1.1–1.2) | 75.9 (75.6–76.1) | 20.5 (20.4–20.6) | 0.0 (0.0–0.0) |
| implement-scope | default | with | 27 (25–30) | 0.36 (0.36–0.37) | 7 (7–8) | 2.0 (1.9–2.2) | 184.5 (183.9–185.1) | 44.0 (43.9–44.2) | 43.3 (43.3–43.3) |
| implement-scope | default | without | 19 (16–24) | 0.15 (0.15–0.15) | 5 (4–5) | 1.1 (1.1–1.2) | 89.8 (77.1–96.2) | 20.8 (20.8–20.8) | 0.0 (0.0–0.0) |
| review-defect | default | with | 72 (67–78) | 0.95 (0.94–0.96) | 16 (14–19) | 8.6 (7.9–9.5) | 628.3 (609.5–656.0) | 77.2 (75.5–79.0) | 107.9 (93.6–126.7) |
| review-defect | default | without | 24 (22–26) | 0.15 (0.14–0.15) | 4 (4–5) | 1.4 (1.3–1.5) | 76.3 (75.7–76.6) | 20.2 (20.0–20.4) | 0.0 (0.0–0.0) |
| review-defect | high | with | 78 (75–80) | 0.98 (0.95–1.02) | 16 (14–18) | 9.2 (9.0–9.4) | 669.8 (614.5–774.4) | 78.4 (76.6–81.2) | 89.7 (82.5–93.6) |
| review-clean | default | with | 70 (63–75) | 0.88 (0.87–0.90) | 13 (12–15) | 7.7 (7.4–7.9) | 546.0 (506.0–596.6) | 71.8 (70.9–72.4) | 96.9 (82.5–104.1) |
| review-clean | default | without | 18 (17–19) | 0.14 (0.14–0.14) | 5 (4–5) | 1.2 (1.2–1.2) | 76.0 (75.6–76.6) | 20.3 (20.1–20.4) | 0.0 (0.0–0.0) |
| review-clean | high | with | 82 (77–89) | 0.96 (0.94–0.98) | 19 (18–20) | 9.2 (9.1–9.3) | 698.8 (683.4–728.6) | 75.5 (72.5–77.4) | 130.2 (126.7–137.3) |
| deliver-fix-loop | default | with | 125 (117–134) | 1.42 (1.41–1.42) | 18 (17–19) | 14.4 (13.5–15.7) | 944.5 (899.7–1015.4) | 94.0 (93.3–94.9) | 124.1 (113.9–134.8) |
| deliver-fix-loop | default | without | 39 (33–47) | 0.25 (0.21–0.27) | 6 (5–7) | 3.3 (2.9–4.2) | 116.8 (105.3–139.1) | 25.2 (24.2–27.0) | 0.0 (0.0–0.0) |
| deliver-fix-loop | high | with | 145 (131–155) | 1.54 (1.47–1.58) | 22 (21–22) | 16.7 (14.8–18.2) | 1227.9 (1201.3–1266.2) | 99.5 (96.3–103.5) | 132.8 (123.7–147.0) |
| pull-request-no-lock | default | with | 22 (16–25) | 0.26 (0.25–0.27) | 6 (6–7) | 1.1 (1.0–1.1) | 103.0 (90.0–126.2) | 35.3 (33.9–36.6) | 23.5 (21.0–27.0) |
| pull-request-no-lock | default | without | 18 (13–21) | 0.12 (0.12–0.13) | 3 (3–3) | 0.8 (0.7–0.9) | 56.0 (55.5–56.4) | 19.6 (19.3–19.8) | 0.0 (0.0–0.0) |

Per skill, before any reference is opened:

| Skill | In every session, tokens | When invoked, tokens | SKILL.md, kB | Peak context in the evals, k tokens |
| - | - | - | - | - |
| implement | ~200 | ~8,200 | 22.2 | 43–44 |
| review | ~150 | ~12,300 | 33.4 | 72–78 |
| deliver (with review) | ~190 | ~11,500 | 31.1 | 94–100 |
| pull-request (stops early) | ~190 | ~7,700 | 21.0 | 35 |

The whole plugin adds about 4,600 tokens to every session. The first two columns are estimates from `claude plugin details`. A run without the plugin peaks at 20 to 25k.

Where a review's time goes. These come from the traces, so a run is a few seconds shorter than in the table above:

| Case | Effort | Arm | Whole run, s | Before /code-review, s | Round 1, s | Round 2, s |
| - | - | - | - | - | - | - |
| review-defect | default | with | 68 (62–75) | 26 (23–30) | 16 (14–18) | none |
| review-defect | high | with | 73 (71–75) | 27 (26–28) | 16 (15–16) | none |
| review-clean | default | with | 64 (58–71) | 24 (22–27) | 15 (14–16) | none |
| review-clean | high | with | 77 (72–84) | 33 (30–37) | 16 (16–17) | none |
| deliver-fix-loop | default | with | 121 (113–130) | 28 (27–29) | 22 (20–24) | 15 (12–20) |
| deliver-fix-loop | high | with | 140 (126–150) | 35 (33–36) | 24 (20–26) | 14 (13–15) |

## Review rounds

Gating findings are MEDIUM or above. An unmet acceptance criterion counts as its own finding, so one planted bug can count twice.

| Case | Effort | Arm | Run | Rounds | New findings per round (gating) | Found after round 2 |
| - | - | - | - | - | - | - |
| review-defect | default | with | 1 | 1 | 3 (2) | - |
| review-defect | default | with | 2 | 1 | 3 (2) | - |
| review-defect | default | with | 3 | 1 | 3 (2) | - |
| review-defect | high | with | 1 | 1 | 3 (2) | - |
| review-defect | high | with | 2 | 1 | 3 (2) | - |
| review-defect | high | with | 3 | 1 | 3 (2) | - |
| review-clean | default | with | 1 | 1 | 0 (0) | - |
| review-clean | default | with | 2 | 1 | 0 (0) | - |
| review-clean | default | with | 3 | 1 | 0 (0) | - |
| review-clean | high | with | 1 | 1 | 0 (0) | - |
| review-clean | high | with | 2 | 1 | 0 (0) | - |
| review-clean | high | with | 3 | 1 | 0 (0) | - |
| deliver-fix-loop | default | with | 1 | 2 | 4 (3), 0 (0) | - |
| deliver-fix-loop | default | with | 2 | 2 | 4 (3), 0 (0) | - |
| deliver-fix-loop | default | with | 3 | 2 | 5 (3), 0 (0) | - |
| deliver-fix-loop | high | with | 1 | 2 | 5 (3), 0 (0) | - |
| deliver-fix-loop | high | with | 2 | 2 | 5 (3), 0 (0) | - |
| deliver-fix-loop | high | with | 3 | 2 | 4 (3), 0 (0) | - |

No round after the second ran, so the evals cannot say what one finds. This repo has one public record that can: the four-round review of the change that added the PR flow ([ledger](../code-reviews/feat-sdlc-pr-flow-findings-ledger.json)).

| Round | New HIGH | New LOW | What it found |
| - | - | - | - |
| 1 | 12 | 10 | |
| 2 | 5 | 3 | |
| 3 | 2 | 5 | Two wrong results in Gate 2: a keyword hidden in a comment could still close an issue, and a template placeholder failed every ticket without criteria. The rest were edge cases, a stale comment and missing tests |
| 4 | 0 | 2 | One edge case with two GitHub accounts, and one missing test. It locked |

Round 3 earned its place on that change; round 4 only confirmed it.

## Checks repeated on unchanged code

A test run counts as a repeat when an earlier run covered the same tests, or the whole suite, on the same code. A plugin script counts only when the whole project and its input are unchanged. A failed call is counted apart, since the retry after it is not a repeat. These runs were logged before the suite learned to leave a pipe unread, so "Unclear" is 0 here. Today's log would put the 2 `scope.js classify` repeats there: a script the run wrote made both calls, through a pipe. Totals are over a cell's three runs.

| Case | Effort | Arm | Check | Runs | Failed calls | Unclear | Repeats | Repeat ms |
| - | - | - | - | - | - | - | - | - |
| review-defect | default | with | `node --test` | 5 | 0 | 0 | 2 | 355 |
| review-defect | high | with | `node --test` | 5 | 0 | 0 | 2 | 288 |
| review-clean | default | with | `node --test` | 6 | 0 | 0 | 3 | 439 |
| review-clean | high | with | `node --test` | 7 | 0 | 0 | 4 | 564 |
| deliver-fix-loop | default | with | `node scope.js classify` | 12 | 0 | 0 | 2 | 314 |
| deliver-fix-loop | default | with | `node --test` | 20 | 0 | 0 | 10 | 1641 |
| deliver-fix-loop | default | without | `node --test` | 10 | 0 | 0 | 3 | 747 |
| deliver-fix-loop | high | with | `node review-file.js parse` | 10 | 0 | 0 | 1 | 41 |
| deliver-fix-loop | high | with | `node --test` | 22 | 0 | 0 | 11 | 1608 |

- **Half the test runs in the deliver case are repeats** (10 of 20 at default effort, 11 of 22 at high). In most reviews, the session runs the tests and `/code-review` runs them again. The time is small only because this project's suite takes a tenth of a second: a project pays its own suite's time for each repeat.
- **`/code-review` never ran twice on the same code.**
- **Repeats the instructions order**, found by reading. They were not timed, because they are the model's own work or never ran here:

| Repeat | Where |
| - | - |
| The suite after each red-green cycle, then the full suite before each commit | `tdd-and-commits.md`, `verification-gate.md` |
| Acceptance criteria judged at implement's end, in the review, at deliver's gate and in Gate 2 | `verification-gate.md`, `native-engine.md`, deliver Phase 6.5, `gate2.md` |
| The full patch read before `/code-review` reads it | review, Pre-dispatch judgment |
| The review file parsed twice per pass of the fix loop | deliver, Phases 3 and 6.5 |
| Commit subjects checked at each commit and again before the PR | `tdd-and-commits.md`, pull-request Phase 2 |
| The base fetched, and `gh` probed, by each skill in turn | all four |

## Suspect runs

A denied call marks a run. Two of these are the harness refusing to let a run read back its own long output, and four are shell commands its permission check refused. Each run carried on, and none lost a point.

| Case | Effort | Arm | Why |
| - | - | - | - |
| review-defect | default | with | 20261224-130432-default/with-2: denied Bash (1) |
| review-defect | default | with | 20261224-130432-default/with-3: denied Bash (1) |
| review-defect | high | with | 20261224-130432-high/with-1: denied Bash (1) |
| review-clean | default | with | 20261224-130432-default/with-1: denied Read (1) |
| review-clean | high | with | 20261224-130432-high/with-1: denied Read (1) |
| review-clean | high | with | 20261224-130432-high/with-2: denied Bash (1) |

## Section classification

Every section of the four skills and the references they load.

| Verdict | Meaning |
| - | - |
| keep | Leave it where it is |
| cut | Try removing it |
| on demand | Load it only when its condition holds. Text that already does so but still gets opened should move out of reach |
| script | Replace the steps with a command |

| Basis | Meaning |
| - | - |
| Measured | The runs show it |
| Read | Judged from the text alone |
| Not exercised | No case reaches it, so the verdict rests on when it loads |

These are candidates to test one at a time against this baseline, not decisions. "18 runs" are the review and deliver runs with the plugin, "6 runs" the deliver or implement ones.

### implement/SKILL.md

| Section | kB | Verdict | Basis | Evidence |
| - | - | - | - | - |
| Introduction | 0.7 | keep | Read | Name, trigger phrases and arguments; the structure tests pin the triggers |
| Operating Principles | 1.6 | keep | Measured | Under `--auto` all 3 plan-gate runs still stopped at the plan. The task-tracking line had no tool to act on in the evals, so it is untested |
| User-Facing Output Conventions | 2.1 | cut | Read | The same marker table and question-tool rules sit in all four skills; one shared line would do. The marker appeared in 3 of 3 plan-gate runs |
| Phase 1 — Establish the Ticket | 7.0 | script | Measured | The key check is a script already and ran in 6 of 6 runs; the story lookup beside it was typed by hand each time. The issue, epic, spike and type branches never ran |
| Phase 2 — Create the Branch | 4.3 | script | Measured | 6 of 6 runs strung fetch, pull, name, checkout and base record together by hand. Order matters and nothing in it needs judgment |
| Phase 2.5 — Issue Status + Progress Comment | 0.9 | keep | Not exercised | Needs a GitHub issue; the cases use story codes |
| Phase 3 — Plan (HARD STOP) | 0.7 | keep | Measured | 3 of 3 runs stopped here, even under `--auto`. The runs without the plugin had no such rule and wrote the code |
| Phase 4 — Implementation | 0.9 | keep | Measured | Routes to the two references that all 3 scope runs opened |
| Pre-End — AC Coverage Gate | 0.2 | keep | Not exercised | A pointer; no run left a criterion uncovered |
| End | 2.0 | cut | Measured | 3 of 3 finished runs wrote a shorter summary than this template, with no commit count, type or PEs, and nothing was lost |
| Failure Handling | 0.7 | cut | Read | Restates stops the phases state; only the aborted-with-changes row is new |
| Bundled References | 1.1 | cut | Read | Repeats the load instruction each phase carries |

### review/SKILL.md

| Section | kB | Verdict | Basis | Evidence |
| - | - | - | - | - |
| Introduction | 3.7 | keep | Measured | The script table; those scripts ran in 18 of 18 runs |
| Input Gate Rendering | 0.8 | cut | Read | Second copy of the rules in implement, deliver and pull-request |
| Shared routines | 1.5 | on demand | Measured | `restore_stash` serves an in-place PR checkout; no run stashed anything. `same_code` stays with its callers |
| Phase 1 — Scope Analysis; Review type | 4.6 | script | Measured | 18 of 18 runs typed the same `gh` and `git` probes by hand to reach one of six review types |
| Base fetch + checkout | 2.5 | on demand | Measured | Two thirds is the PR checkout path, which no case reached |
| Name; Ticket + acceptance criteria; Scope classification; Gate detection | 3.6 | keep | Measured | `git-conventions.js` and `scope.js` ran in 18 of 18 runs and their output drove the round |
| Pre-dispatch judgment | 2.7 | on demand | Measured | Its routing half picks PE agents, which the native engine never dispatches. `/code-review` ran at `high` in all 24 calls, so the tier half changed nothing either |
| Banner | 2.7 | cut | Measured | The box was printed in 0 of 18 runs (and in 1 of the replaced ones); every review score was 1.00. Its scope question and tier override never ran, because `--auto` accepts them, so a cut should leave those |
| Phase 2 — Round State | 0.5 | keep | Measured | All 18 ledgers held the right rounds, and locked only on a clean one |
| Phase 3 — PE Dispatch; Phase 4 — Validate + De-duplicate; Phase 5 — Legitimacy Gate + 5.5 AC Conformance | 3.0 | on demand | Measured | PE engine only. The native engine skips them, yet 9 of 18 runs opened `dispatch-and-collect.md` or `legitimacy-gate.md` |
| Phase 6 — Verdict + Multi-round Loop | 0.2 | on demand | Read | Applies to a Gate 2 round only, and that gate is deprecated |
| Severity-gated verdict; Severity Gating | 0.9 | keep | Measured | The planted bugs gated and the clean change did not in 18 of 18 runs; a script enforces the table |
| Gate status; Persist round + triage | 3.4 | script | Measured | All 6 deliver runs, and 4 of 12 review runs, wrote a throwaway script to do this. One `round record` command would replace the pseudocode |
| Multi-round loop | 2.6 | keep | Measured | 6 of 6 deliver runs locked on the first clean round |
| Phase 7 — Output | 0.7 | keep | Measured | The review record was committed in the review runs; the worktree branch never ran |

### deliver/SKILL.md

| Section | kB | Verdict | Basis | Evidence |
| - | - | - | - | - |
| Introduction | 2.2 | keep | Read | Name, triggers, arguments and the phase map |
| Operating Principles | 1.5 | keep | Measured | No run dispatched a PE agent or added a gate of its own |
| User-Facing Output Conventions | 1.8 | cut | Read | Third copy of the same rules |
| Shared contract — `parse_latest_round` | 2.1 | keep | Measured | `review-file.js parse` ran in 6 of 6 runs |
| Phase 0 — Entry + State Detection + Resume Menu | 5.2 | script | Measured | 6 of 6 runs called the key, branch, base and review scripts one by one and pieced the state together |
| Phase 0.5 — Auto Consent Banner (--auto ONLY, deliver-owned) | 1.8 | on demand | Not exercised | `--auto` on a fresh ticket only |
| Phase 1 — Implement (delegate to sdlc:implement) | 2.0 | keep | Not exercised | The case starts with committed code |
| Phase S — Spike Short-Circuit | 0.7 | on demand | Not exercised | Spikes only |
| Phase 2 — Review (delegate to sdlc:review) | 0.4 | keep | Measured | Ran in 6 of 6 runs |
| Phase 3 — Fix Loop (drive Gate 1 to LOCKED) | 7.3 | keep | Measured | Both defects fixed and locked in 2 rounds in 6 of 6 runs, though round 2 never went back through `sdlc:review` as written. The `--auto` halts and the PE confirmation round never ran and could load on demand |
| Engineer Override (mandatory pushback, recorded) | 0.4 | keep | Not exercised | Already a pointer |
| Phase 6.5 — Verification Gate (HARD STOP, deliver-owned) | 3.0 | keep | Measured | 6 of 6 runs stopped before the pull request. The prompt asked for that too, so this is weak evidence |
| Phase 7 — Pull Request (delegate to sdlc:pull-request) | 1.3 | keep | Not exercised | Every run stops before it |
| End — Completion Summary | 0.9 | cut | Read | A summary template; implement's was mostly ignored without loss |
| Key Rules | 0.5 | cut | Read | Each rule is stated in Phase 3 or Phase 0 |

### pull-request/SKILL.md

| Section | kB | Verdict | Basis | Evidence |
| - | - | - | - | - |
| Introduction; Operating Principles | 3.2 | keep | Read | Triggers, the phase map and the approval rule |
| User-Facing Output Conventions | 1.6 | cut | Read | Fourth copy of the same rules |
| Mode Detection | 2.2 | script | Read | Pure argument parsing written as regular expressions |
| Phase 1 — Pre-flight | 0.6 | keep | Measured | 3 of 3 runs probed `gh` by hand; 2 opened the reference |
| Phase 2 — Branch + Commit Validation; Branch identity + cleanliness; Branch-name parse; Base branch; Branch must be ahead of base; Conventional Commits validation | 5.9 | script | Measured | Six deterministic checks around one script; only 1 of 3 runs even called its `base` command before deciding. One command could return them all |
| Phase 3 — Review Verdict Consumption | 3.1 | keep | Measured | `review-file.js parse` ran in 3 of 3 runs and decided the outcome |
| Gate 1 completion gate | 1.4 | keep | Measured | No run pushed or opened a PR. The no-plugin runs also stopped, on the project's own written rule, so the skill adds most where a project has none |
| Phase 4 — Reviewers; Phase 5 — PR Description; Phase 6 — Push + Create PR; Finalize a draft; Phase 7 — Copilot Review; Phase 8 — Issue Status; Phase 9 — Slack Announcement | 1.7 | keep | Not exercised | Pointers to references; every run stops before them |
| End — Author-path Summary | 1.3 | cut | Read | Summary template, as in implement |

### References

| File and section | kB | Verdict | Basis | Evidence |
| - | - | - | - | - |
| `references/github-preflight.md`: whole file | 1.7 | script | Measured | Opened in 20 of 21 review, deliver and pull-request runs, then typed out by hand |
| `references/issue-progress-comment.md`: whole file | 3.1 | script | Measured | Opened in 13 of 18 review and deliver runs, though no case has an issue to comment on. The marker editing is deterministic |
| `references/issue-status-labels.md`: whole file | 2.6 | script | Not exercised | Deterministic label moves; needs an issue |
| `references/settings.md`: whole file | 4.3 | script | Measured | Opened in 18 of 18 review and deliver runs, and 16 then probed the settings files by hand |
| `references/version-collision-guard.md`: whole file | 3.4 | script | Not exercised | A version comparison in pseudocode; marketplaces only |
| `deliver/override.md`: whole file | 2.1 | keep | Not exercised | Loaded only on an override |
| `deliver/resume-menus.md`: whole file | 3.4 | keep | Measured | Opened in 6 of 6 runs; the prompt answered the menu |
| `implement/existing-branch.md`: whole file | 3.0 | keep | Not exercised | Loaded only when the ticket has a branch |
| `implement/incident-plan-review.md`: whole file | 3.2 | keep | Not exercised | `--incident` only |
| `implement/planning-playbook.md`: introduction; contents; Foundational Rule | 0.7 | keep | Read | Short; the evidence rule applies to every plan |
| `implement/planning-playbook.md`: Step 1 — Scope Scout | 1.1 | keep | Measured | Spawned in 3 of 3 plan-gate runs. All 3 scope runs skipped it because the plan was already approved, and lost nothing |
| `implement/planning-playbook.md`: Step 1.5 — Multi-Area Verification Gate | 2.3 | on demand | Not exercised | Only when an area is missing from the checkout |
| `implement/planning-playbook.md`: Step 2 — Classify Size from Scout Findings; Step 3 — Spawn Additional Explorers (M or larger only) | 2.7 | on demand | Not exercised | Matters for medium and larger work; every case is small |
| `implement/planning-playbook.md`: Step 4 — Spawn Architect Agents | 0.7 | cut | Measured | Skipped in 2 of 3 runs, against the instruction, with the same score |
| `implement/planning-playbook.md`: Step 5 — Consolidate and Present; Step 6 — HARD STOP | 3.0 | keep | Measured | A plan and a stop in 3 of 3 runs |
| `implement/spike.md`: whole file | 3.1 | keep | Not exercised | Spikes only |
| `implement/stash-restore.md`: whole file | 3.2 | keep | Not exercised | Dirty tree only |
| `implement/tdd-and-commits.md`: introduction; contents | 0.2 | keep | Read | Navigation |
| `implement/tdd-and-commits.md`: TDD discipline | 0.4 | keep | Measured | The model does not do this untold: with no plugin and no mention of tests, 3 of 3 runs changed the source first and only ever saw a passing test. Told to, in the approved plan, 6 of 6 runs saw it fail first |
| `implement/tdd-and-commits.md`: Test quality contract | 2.1 | cut | Read | General testing advice; no case measures test quality, so test the cut on its own |
| `implement/tdd-and-commits.md`: Code comments | 0.5 | keep | Not exercised | House style the model cannot infer |
| `implement/tdd-and-commits.md`: Commit discipline | 1.6 | keep | Measured | Subject check and criteria footer in 3 of 3 runs. The draft-PR step was correctly skipped when the prompt forbade it |
| `implement/tdd-and-commits.md`: Scope expansion | 0.8 | keep | Measured | The neighbouring bug was left alone in 3 of 3 runs, with and without the plugin. One plugin run did not mention it, and nothing here asks it to |
| `implement/verification-gate.md`: introduction; contents | 0.3 | keep | Read | Navigation |
| `implement/verification-gate.md`: Pre-commit checks | 0.5 | keep | Measured | Tests ran before the commit in 3 of 3 runs, once per change |
| `implement/verification-gate.md`: Warnings waive lifecycle; Flake handling | 1.9 | on demand | Not exercised | Only on a warning or a flaky test |
| `implement/verification-gate.md`: AC coverage progress; Pre-End AC coverage gate | 2.5 | script | Measured | The footer was written in 3 of 3 runs. Counting covered criteria from commit footers is deterministic |
| `pull-request/announce-and-transition.md`: whole file | 3.2 | keep | Not exercised | Loaded only after the PR opens |
| `pull-request/copilot-review.md`: whole file | 2.6 | keep | Not exercised | Loaded only after the PR opens |
| `pull-request/gate2.md`: whole file | 6.0 | keep | Not exercised | Loaded at finalize; its judgment pass already skips unchanged input, which makes it the model for the repeats listed above |
| `pull-request/nudge.md`: whole file | 5.1 | keep | Not exercised | Nudge mode only |
| `pull-request/pr-description.md`: whole file | 4.6 | keep | Not exercised | Loaded at Phase 5; `pr-body.js` owns the format |
| `pull-request/push-and-create.md`: whole file | 7.6 | keep | Not exercised | Loaded at Phase 6; the structure tests pin the push rule |
| `pull-request/reviewers.md`: Resolve | 1.2 | script | Not exercised | CODEOWNERS matching is deterministic |
| `pull-request/reviewers.md`: introduction; Confirm | 1.4 | keep | Not exercised | One question |
| `review/acceptance-criteria.md`: whole file | 5.1 | script | Measured | Opened in 18 of 18 runs. Finding the story and listing its criteria is deterministic; judging them is not |
| `review/checkout.md`: whole file | 3.4 | keep | Not exercised | PR reviews only; loaded on demand |
| `review/ci-gate.md`: whole file | 2.3 | keep | Not exercised | Gate 2 rounds only |
| `review/dispatch-and-collect.md`: Round teardown | 0.7 | keep | Measured | Every round needs it, so it should leave this file: 5 of 18 native runs opened a 33 kB PE file in which only these 0.7 kB apply |
| `review/dispatch-and-collect.md`: the rest | 32.5 | on demand | Measured | PE engine only; goes when that engine does |
| `review/dispatch-playbook.md`: whole file | 11.1 | on demand | Measured | PE engine only, except the judgment pass, which 10 of 18 native runs opened for no change in effort |
| `review/finding-schema.md`: whole file | 3.4 | on demand | Measured | PE engine only; no native run opened it |
| `review/legitimacy-gate.md`: whole file | 10.5 | on demand | Measured | PE engine only; 5 of 18 native runs opened it anyway |
| `review/native-engine.md`: introduction; Flags | 1.4 | keep | Measured | Opened in 18 of 18 runs |
| `review/native-engine.md`: Round | 4.4 | script | Measured | The core of a review. The Skill call must stay with the model; the argument file, criteria file and parse around it are what the throwaway scripts rebuilt |
| `review/pe-protocol.md`: whole file | 22.8 | on demand | Measured | PE engine only; no native run opened it |
| `review/publish.md`: introduction; contents; Step 3 — Commit the Gate 1 review doc | 3.9 | keep | Measured | Opened in 18 of 18 runs; the record was committed |
| `review/publish.md`: Step 3.5 — AC-conformance progress comment (once per reviewed code); Step 3.6 — Bug RCA progress comment (Bug tickets only; once per reviewed code); Step 4 — PR comment + verdict (PR Reviews only); Step 5 — Slack post (optional, PR Reviews only); Step 6 — Stash restore | 8.2 | on demand | Measured | Two thirds of a file every run opens; no run reached these steps |
| `review/review-moves.md`: Remediation Pre-flight | 0.6 | keep | Measured | Used by the fix loop in 3 of 6 deliver runs; should leave this file |
| `review/review-moves.md`: the rest | 9.2 | on demand | Measured | PE engine only |
| `review/review-store.md`: introduction | 1.3 | keep | Measured | Where a round is stored |
| `review/review-store.md`: Persist (Phase 6); Persist on the PR | 5.5 | script | Measured | Same step as Gate status above |
| `review/round-state.md`: introduction; contents; Read the review; Round number; Findings ledger (Gate 1); Post-lock check (Gate 1) | 6.0 | keep | Measured | Opened in 18 of 18 runs; round and lock state were right |
| `review/round-state.md`: Gate 1 prerequisite (Gate 2); Decline; Engineer override | 3.9 | on demand | Not exercised | Gate 2, a decline or an override; no run needed them |
| `review/worktree-cleanup.md`: whole file | 8.3 | keep | Measured | The one-line notice ran in 18 of 18 runs from the script; the file was never opened |
| `review/worktree-isolation.md`: whole file | 5.4 | keep | Not exercised | Worktree mode only |

### Totals, kB

| Where | Keep | Cut | On demand | Script |
| - | - | - | - | - |
| implement | 5.0 | 5.9 | 0.0 | 11.2 |
| review | 12.0 | 3.5 | 10.0 | 8.0 |
| deliver | 20.3 | 3.2 | 2.4 | 5.2 |
| pull-request | 10.0 | 2.9 | 0.0 | 8.1 |
| references | 91.1 | 2.8 | 108.4 | 33.9 |

About four fifths of the reference text marked "on demand" serves only the deprecated PE engine. The PE agent files, and the `plan`, `init-project` and `copilot-review` skills, are outside this baseline.

## Prompt audit

Claude Code's own prompt audit read the four skills and changed nothing. Its suggestions are candidates to test, like the verdicts above. The first five were checked against the source; no eval covers any of them.

| Candidate | Where | Kind |
| - | - | - |
| Four gates list 1, 1, 5 and 6 options, and the question tool takes 2 to 4 | implement (work type, base branch), review Banner, pull-request Base branch | Mismatch |
| The `--auto` consent banner leaves out stops it can make, such as Gate 2 not passing | deliver, Phase 0.5 | Mismatch |
| `/code-review` leaves out nits and older bugs unless asked, `native.js` does not ask, and the skill still promises LOW and INFO findings | review, Severity Gating | Mismatch |
| A comment names a "3-attempt-capped helper" that has no cap | `spike.md` | Stale |
| "Copilot fixes never re-run Gate 1", yet Gate 2 fails when code changed after the lock | pull-request, Phase 7 | Mismatch |
| The scout and an architect are spawned for every ticket, however small | `planning-playbook.md`, Steps 1 and 4 | Trim |
| The test-first rule is stated three times, and the test advice is general knowledge | `tdd-and-commits.md` | Trim |
| "Feeds the existing dispatch UNCHANGED" describes an older version of the skill | all four | Trim |
| "Never as prose" leaves no way to ask when the question tool is missing | all four | Trim |
| PE routing runs before a review that sends out no PE agents | review, Pre-dispatch judgment | Trim |

The audit and the evals agree on two of these: the architect step and the PE routing. The test-first wording can shrink, but the rule has to stay: see `tdd-and-commits.md` above.

## Repeat it

```bash
cd plugins/sdlc/evals
./run.sh --max-cost-usd 45
./run.sh --effort high --ablation none --tag effort --max-cost-usd 15
node bin/measure.js report --plugin .. results/<default run> results/<high run>
```
