### Fixed
- **live-stock** herd no longer waits for a GitHub approval that can never come. Lanes author PRs as the stand-in, and GitHub refuses self-approval, so every merge used to wait on a human. `herd-pr.js ready` now ends in sdlc's `pr-checks.js merge-ready`, which requires a Gate 2 pass on the current code and body, the required checks and no unresolved threads. Before each merge, the conductor checks the diff and PR body against the full story and its ADRs, and comments what it checked.

- **live-stock** `herd-lane.js start` no longer races a new pane's shell. It passes `--settings` as a file (`~/.claude/herd/lane-settings/<lane>.json`), so the launch line stays under a canonical-mode terminal's 1024 bytes, and it retries `herdr agent start` while the shell is not ready, up to `HERD_SHELL_TIMEOUT_MS`.

### Changed
- **live-stock** the run file's Reviewer is optional. A new Approver row opts in to an approval and is refused when it names the PR author. `herd-pr.js` takes `--approver` in place of `--reviewer`.
- **live-stock** herd tracks draft PRs apart from open ones: `herd-watch.js` reports `draft` and a `draft` change. A draft is never announced or merged. The new lane prompt "pass gate 2" routes merge-ready's reasons back to the lane.
