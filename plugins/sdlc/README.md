# sdlc

The delivery loop on GitHub: plan the work as issues, implement a ticket test-first,
review it with principal-engineer agents, open the pull request, triage Copilot's
review, or run the whole thing with `deliver`.

```
/plugin install sdlc
```

Needs `gh` (authenticated, recent enough for `gh api --slurp`), `node` and `git`.
Slack is optional and off by default.

## Skills

| Skill | What it does |
| - | - |
| `/sdlc:plan` | Write epics and stories as Markdown in `docs/epics/`, publish them as GitHub issues with stories as sub-issues, and keep both in sync. Replaces `issue-manager` |
| `/sdlc:implement` | Take `#42` (or a local story code such as `LT-02`), plan behind an approval gate, then build it test-first on a conventional branch, opening a draft PR after the first commit |
| `/sdlc:review` | Review the branch or a PR with the built-in `/code-review`, checking the story's acceptance criteria too (or, with the deprecated `--engine pe`, the principal-engineer agent for each stack), and post each round on the PR as review threads (the review doc stays in the repo when there is no PR) |
| `/sdlc:init-project` | Scan the repo and write a Stack Map to `AGENTS.md` or `CLAUDE.md`: which agent reviews each path, which paths review skips, and each stack's test command |
| `/sdlc:pull-request` | Push, open or update the PR from the issue's acceptance criteria, run Gate 2 and mark it ready, request reviewers, gate on its checks, hand off to Copilot. `gate2 [#N]` runs Gate 2 alone |
| `/sdlc:copilot-review` | Request a Copilot review, wait for it, then fix, defer or answer each thread and resolve it |
| `/sdlc:deliver` | Chain implement → review (until it locks) → a human verification gate → pull-request |

```text
/sdlc:plan init --name "Book Search"
/sdlc:plan create --docs-path docs/epics/004-book-search
/sdlc:deliver #42
/sdlc:review
/sdlc:pull-request
/sdlc:copilot-review #7
node "$PLUGIN/bin/pr-checks.js" merge-ready --pr 7   # exit 0 prints the guarded gh pr merge command
```

## The PR flow

| Step | What happens |
| - | - |
| Draft | `implement` opens a draft PR after its first commit, criteria open |
| Gate 1 | each `review` round is one COMMENT review on the PR: a thread per finding, and a round record. A thread resolves only when a later round verifies the fix |
| Gate 2 | `pull-request` checks the PR, not the code: Gate 1 locked on this change (a rebase or base merge that leaves it alone keeps the lock), criteria ticked with evidence or deferred, citations and blob links at the head, no stray closing keyword, 0 unresolved threads, the project's extra checks, and one judgment pass against the full story (a re-run on the same code judges only open findings and the body sections that changed). A PASS, bound to the head's tree and the PR body, marks the draft ready |
| Merge | `pr-checks.js merge-ready` adds CLEAN, required checks passing (SUCCESS, SKIPPED or NEUTRAL) and the merge-phase extra checks; it needs no checkout of the PR |

The PR body's generated parts sit between `<!-- sdlc:NAME -->` markers; a project PR template is filled, never replaced, and updates rewrite only those regions.

## Review agents

With `--engine pe` (deprecated: it will be removed in a future release), `review` dispatches one agent per stack the diff touches: `pe-go`, `pe-rust`, `pe-vue`, `pe-angular`,
`pe-csharp`, `pe-sql-server`, `pe-aws-infra`, `pe-github-actions`, `pe-governance`, `pe-devtools`
(local dev scripts and hooks, under a single-operator threat model), and
`pe-general-purpose` for anything no specialist owns. `pe-audio` is a domain PE: it reviews
audio and DSP paths (`audio/`, `dsp/`, `pitch/`, worklets) beside their stack PE and runs no
suites. A `## Stack Map` table (written by `init-project`) routes or skips paths before these
built-in patterns. `plan-reviewer` answers
`implement`'s plan gate under `--incident`.

## Behaviour evals

[`evals/`](evals/README.md) scores the skills at their gates with `claude plugin eval`, with and without the plugin. Run it before and after changing a skill's instructions; it costs real tokens and never runs in CI.

## Tickets, branches and status

| | |
| - | - |
| Ticket | `#42` (a GitHub issue) or a story code like `LT-02` (`**Code:** LT-02` in `docs/epics/`) |
| Branch | `<type>/42-<slug>` or `<type>/LT-02-<slug>`, e.g. `feat/42-add-login` |
| Commits | Conventional Commits; acceptance criteria referenced as `AC: 1, 3` |
| Status | One `status:*` label per issue: `todo` → `in-progress` → `in-review` → `done`. The skills set the first three; `done` is yours or your automation's, and a closed issue counts as done. Missing labels are created on first use |
| Base | The PR's base, else the base `implement` recorded for the branch, else `origin/HEAD`, else `main` |
| Progress | One issue comment, edited in place as the work moves |

## Settings

Optional. `.claude/sdlc.json` in the repo (committed) wins over `~/.claude/sdlc.json`.

```json
{
  "pullRequest": { "reviewers": ["octocat"], "draft": false },
  "slack": { "enabled": false, "channel": "#eng" },
  "review": { "engine": "native", "effort": "", "maxFindings": "all", "rulesFiles": [], "searchRoots": [], "modelByTier": true, "maxParallelPes": 2, "advisoryThreads": "resolve", "maxRounds": 8 },
  "merge": { "extraChecks": [{ "name": "receipt", "command": "npm run receipt", "expect": "passed at {head}", "when": "merge" }] }
}
```

`review.advisoryThreads: "open"` leaves LOW/INFO threads for you to decide. `merge.extraChecks` is read from your
`~/.claude/sdlc.json` and the base branch's `.claude/sdlc.json`, never a PR's own copy.

Without `pullRequest.reviewers`, reviewers come from `CODEOWNERS`, or you are asked.

## Tips

- Review commits (the findings ledger, or the review doc without a PR) are ordinary
  commits, never `[skip ci]`, so required checks always report on the head.
- GitHub won't let you approve your own PR, so on your own PR the review verdict is
  posted as a comment.
- Copilot review needs Copilot code review quota; when it runs out, `copilot-review`
  says so and stops.
