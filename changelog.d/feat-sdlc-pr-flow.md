### Added
- **sdlc** opens a draft PR after `implement`'s first commit (`sdlc:pull-request --draft`); a spike pushes and opens none.
- **sdlc** posts each Gate 1 review round on the branch's PR: one COMMENT review with a thread per finding and a round record. A thread resolves only when a later round verifies the fix. `review.advisoryThreads` (`resolve` | `open`) decides LOW/INFO threads.
- **sdlc** Gate 2 checks the PR, not the code (`pr-checks.js gate2`, `/sdlc:pull-request gate2`): Gate 1 locked on this code, criteria with evidence or deferrals, citations and blob links at the head, closing keywords, 0 unresolved threads, required checks and the project's `merge.extraChecks`, plus one judgment pass against the full story. A draft becomes ready only on a PASS, which a later change to the code or the PR body makes stale.
- **sdlc** `pr-checks.js merge-ready --pr N` answers whether a PR can merge, from any checkout, and prints the guarded `gh pr merge --match-head-commit` command.

### Changed
- **sdlc** PR bodies are written only between `<!-- sdlc:NAME -->` markers, fill the project's PR template, reach GitHub on stdin, and are updated from GitHub's copy; blob links re-pin to the head when the file is unchanged.
- **sdlc** `copilot-review` waits for Copilot's review in a background task, and keeps waiting (up to an hour) while GitHub's timeline shows Copilot still reviewing, instead of giving up after 12 minutes.
- **sdlc** review records are read from the PR (`review-file.js parse --pr`), so `deliver` and `pull-request` work on a fresh clone; with a PR, only the findings ledger is committed.

### Deprecated
- **sdlc** the peer-review Gate 2 of `sdlc:review`, now replaced by `sdlc:pull-request`'s Gate 2; it is removed in a later release.
