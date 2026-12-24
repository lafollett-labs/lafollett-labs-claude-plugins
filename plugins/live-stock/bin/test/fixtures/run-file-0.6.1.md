# herd run: octo search

## Goal

Ship the search stories.

Done-when: every story in Scope is finished (its issue closed as completed), or its row is parked with only Octavia items open

## Work plan

| Field | Value |
| - | - |
| Path | /work/octo/plan.md |
| Owner name for next_work | Octavia |

## People

| Role | Name | GitHub login | Slack user id |
| - | - | - | - |
| Stand-in | Octavia | octavia | - |
| Reviewer | Mona | monalisa | none |

## Progress

| Field | Value |
| - | - |
| Channel | none |
| Thread | none |

## Projects in play

octo

## Scope

- #40

## Candidates

1. #61

## Settings

| Setting | Value |
| - | - |
| max_lanes | 3 |
| Watch CI | octo:main@1111111111111111111111111111111111111111 |
| Lane ceiling | opus/high |
| Base | none |

## Practices

| Practice | Value |
| - | - |
| Reuse | default: the plan names the existing code paths it reuses; a new path beside an existing one goes back to the lane |

## Lanes

| Lane | Key | Project | Base | After | Model/effort | State | PR | Announcement | Session |
| - | - | - | - | - | - | - | - | - | - |
| lane-51 | #51 | octo | main | none | R3 opus/high | implementing | | off | s-51; w1:p1 |
| lane-52 | #52 | octo | main | none | R3 opus/high | implementing | | off | s-52; w1:p2 |
| lane-53 | #53 | octo | main | none | R3 opus/high | reviewing | octo#153 | off | s-53; w1:p3 |
| lane-54 | #54 | octo | main | none | R3 opus/high | parked | octo#154 | off | s-54, s-54b; w1:p4 |
| lane-55 | #55 | octo | main | none | R3 opus/high, reviewers by tier | parked | | off | s-55; w1:p5 |
| lane-56 | #56 | octo | main | none | R3 opus/high | parked | octo#156 | off | s-56; w1:p6 |
| lane-57 | #57 | octo | main | none | R3 opus/high | parked | octo#157 | off | s-57; w1:p7 |
| lane-58 | #58 | octo | main | none | R4 opus/high (ceiling) | parked | octo#158 | off | s-58; w1:p8 |
| lane-59 | #59 | octo | main | none | R1 sonnet/medium | finished | octo#159 | off | s-59; w1:p9 |
| lane-60 | #60 | octo | main | none | R3 opus/high | pr-open | octo#160 | | s-60; w1:p10 |

## Holds

| Subject | Reason | Owner | Unparks when |
| - | - | - | - |
| lane-51 | #51 adopted (asked) since 10:04 | herd | the lane replies |
| lane-52 | #52 adopted (unknown) since 10:05 | herd | the lane settles |
| lane-53 | #53 adopted (retry 1) since 10:06 | herd | the lane settles |
| lane-54 | #54 not converging | Octavia | the stand-in answers |
| lane-55 | #55 lane lost: transcript missing | Octavia | the stand-in restarts the lane or clears it |
| lane-56 | #56 reviewer requested changes twice | Octavia | the stand-in answers |
| lane-57 | #57 base CI failed for 1111111111111111111111111111111111111111 | Octavia | the pinned commit's CI succeeds |
| lane-58 | #58 merge refused: protected branch | Octavia | the stand-in clears it |
| lane-59 | lane kept: dirty — uncommitted files | Octavia | the stand-in clears it |
| lane-60 | #60 announcement not posted | Octavia | the stand-in fills the row's Announcement or clears the Hold |

## Carries

| File | Goes in | Source |
| - | - | - |

## For Octavia

- #55: lane lost, transcript missing. Restart it, or clear the Hold
- #56: the reviewer requested changes twice. One more fix round, take it over, or rescope
- #57: base CI failed at the merge commit
- #58: merge refused, protected branch
- #59: lane kept, uncommitted files in its worktree
- #60: the announcement could not be posted

## Decisions

- 08:01 | rung | #54 | R2 sonnet/high | small and fully specified
- 08:20 | reviewer-changes | #58 | round 1 | review PRR_3
- 08:30 | rerequest | #58 | monalisa | after review PRR_3
- 08:50 | reviewer-changes | #58 | round 2 | review PRR_4
- 08:52 | reviewer-changes | #58 | allow round 2 | stand-in's call
- 09:05 | rerequest | #58 | monalisa | after review PRR_4
- 09:08 | red-flag | #54 | R2 sonnet/high not converging | rounds 1-2, in-scope MEDIUM+ 3, 4, 2 open, 41000 output tokens
- 09:09 | rung | #54 | R3 opus/high from round 3 | stand-in's call
- 09:10 | reviewer-changes | #56 | round 1 | review PRR_1
- 09:20 | rerequest | #56 | monalisa | after review PRR_1
- 09:40 | reviewer-changes | #56 | round 2 | review PRR_2
- 09:50 | red-flag | #54 | R3 opus/high not converging | rounds 3-4, in-scope MEDIUM+ 4, 4, 3 open, 88000 output tokens
- 09:55 | spec-check | #58 | 2222222222222222222222222222222222222222 | gate2 run 7
- 09:56 | merge-refused | #58 | protected branch | head 2222222222222222222222222222222222222222
- 09:57 | spec-gap | #60 | 3333333333333333333333333333333333333333 | gate2 run 8 | no test for the empty query
- 09:58 | finish | #59 | step 1 done
- 09:58 | finish | #59 | step 2 done
- 09:58 | finish | #59 | step 3 done
- 09:59 | finish | #59 | step 4 done
- 09:59 | finish | #59 | step 5 done
- 09:59 | finish | #59 | step 6 done
