# herd trim: what loads on demand, and what it changed

`herd` before (live-stock 0.6.1) and after its lane restart, not-converging and escalation steps moved into files that load when one of them occurs. Measured on 2026-12-24 with Claude Code 2.1.358 and Opus 5.6 at default effort: 17 runs, $4.21.

- **Both texts chose the same actions, with one exception.** Given the same 78 events, each gave 87 answers. State and Hold matched every time. The steps matched in 86; the other is [explained below](#the-one-difference).
- **A conductor starts with 13% less instruction text.** That is about 2,000 tokens it no longer carries through the run.
- **The moved files stay closed until needed.** 13 routine events opened none of them. One restart, one lane that stopped converging and one escalation each opened only its own.
- **A 0.6.1 run file resumes.** Ten rows holding every kind of Hold that herd matches on a restart came out the same.

## Context size

| | Before | After | Change |
| - | - | - | - |
| SKILL.md, always loaded | 43.5 kB, 503 lines | 37.8 kB, 425 lines | −13% |
| gate-answers.md, loaded for a gate | 6.4 kB | 5.6 kB | −13% |
| Peak context over the 13 routine events | 28.1k tokens | 26.0k tokens | −7% |

| Loads when | File | Size |
| - | - | - |
| a lane is gone, wedged or wanted back, or has an "adopted" Hold | `lane-restart.md` | 3.0 kB |
| two counted review rounds in a row fail to converge | `not-converging.md` | 2.3 kB |
| something is escalated, or a reviewer asks for changes twice | `escalation.md` | 3.0 kB |

A run that meets all three loads slightly more than before, because each file needs a pointer to it.

## What moved

The text moved word for word, apart from pointers between sections and one row, explained below. `SKILL.md` keeps the test that says each situation has occurred, and every merge, approval and lane permission rule.

| Section | Now |
| - | - |
| Lane restart: the situation table, Adopt, Adopted Hold, the `adopt` script row | `lane-restart.md`. The rules for every restart stay |
| Not converging, from the red flag on | `not-converging.md`. How to judge a round and the two-round test stay |
| Escalate table, and Reviewer changes twice | `escalation.md`. A short list of what to escalate stays, with the stop for a secret or a force-push |
| Escalation message, in `gate-answers.md` | `escalation.md` |

One line is new. Claude Code's [skills documentation](https://code.claude.com/docs/en/skills) says a compaction keeps only the first 5,000 tokens of a skill, which would drop herd's Merge and Rules sections. A conductor has also been seen to keep the whole text. So herd now reads `SKILL.md` again after a compaction only when its last section is missing.

## The one difference

When the stand-in wants a lane's conversation back, the old text says to restart the lane but not which prompt to send. In 4 of 4 runs the old text sent none. The new text sent `resume` in 2 of 4. Sending none cannot work: `herd-lane.js restart` refuses an empty prompt. The row now names `resume`, as the row for a crashed lane does, and 2 of 2 runs then sent it.

## Method

The events are in [`herd-routing-events.json`](herd-routing-events.json): every row of the Event routing table, then the Merge outcomes, lane restarts, the answers to a lane that stops converging, and a resumed run file. Each run was a fresh session that could only read files, saw one of the two texts, and wrote down what the conductor would do.

| Run | Text | Events | Files opened besides SKILL.md | USD |
| - | - | - | - | - |
| E01 to E62, R01 | before | 63 | gate-answers, lane-prompts, finish, replanning, the run file | 0.60 |
| E01 to E62, R01 | after | 63 | the same, and the three new files | 0.62 |
| E63 to E77 | before | 15 | gate-answers, lane-prompts | 0.28 |
| E63 to E77 | after | 15 | lane-prompts and the three new files | 0.28 |
| E03, E05 to E07, E11, E31, E32, E35, E38, E45, E48, E51, E55 (routine) | before | 13 | lane-prompts | 0.23 |
| the same 13 | after | 13 | lane-prompts | 0.22 |
| E19 (restart) | after | 1 | lane-restart, lane-prompts | 0.19 |
| E04 (not converging) | after | 1 | not-converging | 0.16 |
| E53 (escalation) | after | 1 | escalation | 0.16 |
| E75, 3 runs | before | 1 | none | 0.48 |
| E75, 3 runs | after | 1 | lane-restart, lane-prompts | 0.61 |
| E75, 2 runs | after the fix | 1 | lane-restart, lane-prompts | 0.38 |

## Not measured

- **A live run.** The answers are decisions on written events, not lanes driven in herdr.
- **Spread between runs.** Each text saw the events once, and only the one that differed was repeated.
- **Corrections made after the runs.** Review found a wrong field name in E19 to E22, two rows of the run file at odds with its log, and a pointer that did not say to recompute the next rung. All were fixed, and the runs were not repeated.
- **The re-read after a compaction.** No run was long enough to compact.

`run-on-demand-tests.sh` keeps the rest in place: each pointer names its file, the file holds its guard text, `SKILL.md` no longer carries it, and every Hold and log line in a synthetic 0.6.1 run file is still matched.
