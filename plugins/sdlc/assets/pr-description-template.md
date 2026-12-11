# PR Description Template

The pull-request body `sdlc:pull-request` writes (and `sdlc:deliver` through it). `bin/pr-body.js` owns it: it renders, creates, updates and parses it, so never hand-assemble a body. A body reaches GitHub only on stdin (`gh pr create|edit --body-file -`), never through a file.

## Regions

sdlc writes only between its markers and leaves every other byte alone (hand-filled checklists, receipts, notes):

```markdown
<!-- sdlc:summary -->      … <!-- /sdlc:summary -->
<!-- sdlc:criteria -->     … <!-- /sdlc:criteria -->
<!-- sdlc:review -->       … <!-- /sdlc:review -->
<!-- sdlc:test-plan -->    … <!-- /sdlc:test-plan -->
<!-- sdlc:closes -->       … <!-- /sdlc:closes -->
```

| Repo has | Body |
| - | - |
| `.github/pull_request_template.md` (or `pull_request_template.md`, `docs/pull_request_template.md`) | that template, filled: its own markers where it has them, else an owned heading's section becomes the region, else the region is appended under its heading |
| no template | sdlc's own, below |

## sdlc's own template

```markdown
## Summary

<!-- sdlc:summary -->…<!-- /sdlc:summary -->

## Acceptance Criteria

<!-- sdlc:criteria -->…<!-- /sdlc:criteria -->

## Code Reviews

<!-- sdlc:review -->…<!-- /sdlc:review -->

## Notes

{notes}

## Test Plan

<!-- sdlc:test-plan -->…<!-- /sdlc:test-plan -->

<!-- sdlc:closes -->…<!-- /sdlc:closes -->

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

`## Acceptance Criteria` is omitted when the ticket states none, `## Notes` when there are none, and the closes region when there is no issue.

## vars.json

The input to `pr-body.js render | create | update`. `update` rewrites only the regions whose key is present.

| Key | Source | Region |
| - | - | - |
| `title` | `session.first_commit_subject` (create only) | — |
| `summary` | one bullet per logical change, clustered from `git log --no-merges 'origin/{base}..HEAD' --format=%s` | summary |
| `criteria` | `[{n, text, status, evidence, deferred_to}]`: the latest Gate 1 round's `ac_results` when it has them, else the ticket's criteria with `status: "open"` | criteria |
| `review` | `{round, verdict, url}`: the round's summary review URL on the PR, else a blob URL pinned to the head SHA; null when no round | review |
| `advisory` | the round's advisory list `[{severity, id, title, location}]` | review |
| `notes` | design decisions, trade-offs, migration steps | — (own template only) |
| `test_plan` | the ticket's `## Test Plan` verbatim (`extract-test-plan.js`), else null for the generic bullet | test-plan |
| `issue` | the ticket's issue number, else null | closes |
| `code` | the ticket's story code (`LT-02`), else null; pass it with every `issue`. A criterion deferred to it or to `issue` writes `Refs` for `Closes` (Gate 1 never settles such a criterion: only caller-built criteria or a live body carry one) | closes |

`status`: `satisfied` (needs a `path:line` in `evidence`) · `deferred` (needs `deferred_to`: `#<issue>` or a story code) · `not-satisfied` · `not-verifiable` · `open`.

## Criterion lines

The format is sdlc's own; Gate 2 parses it (`pr-body.js criteria`):

```markdown
- [x] AC-<n> — <text> — evidence: <path:line>[, <path:line>]
- [ ] AC-<n> — <text> — deferred to <#issue | CODE>
- [ ] AC-<n> — <text>                                   # open; also "— not satisfied: …" / "— not verifiable: …"
```

A draft's criteria are open. `Closes #<issue>` is written only when every criterion is ticked with evidence or deferred, and never without an issue.

## Rules

- The footer line (`🤖 Generated with [Claude Code](https://claude.com/claude-code)`) is verbatim, never templated.
- `## Test Plan` always holds at least `- [ ] Verify the changes locally and in the deployed environment`.
- `pr-body.js update` re-pins this repository's blob links to the head commit when the linked file's blob is identical there; a link to a changed file stays for Gate 2 to fail.
