### Fixed
- **live-stock** herd no longer waits for a GitHub approval that can never come. Lanes author PRs as the stand-in, and GitHub refuses self-approval, so every merge used to wait on a human. `herd-pr.js ready` now ends in sdlc's `pr-checks.js merge-ready`, which requires a Gate 2 pass on the current code and body, the required checks and no unresolved threads. Before each merge, the conductor checks the diff and PR body against the full story and its ADRs, and comments what it checked.

### Changed
- **live-stock** the run file's Reviewer is optional. A new Approver row opts in to an approval and is refused when it names the PR author. `herd-pr.js` takes `--approver` in place of `--reviewer`.
- **live-stock** herd tracks draft PRs apart from open ones: `herd-watch.js` reports `draft` and a `draft` change. A draft is never announced or merged. The new lane prompt "pass gate 2" routes merge-ready's reasons back to the lane.
