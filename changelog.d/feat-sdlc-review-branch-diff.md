### Added
- **sdlc** `sdlc:review --branch-diff` reviews the branch against its base even with an open PR, and asks nothing, so an unattended lane can re-lock Gate 1 with `--auto` after its PR opens.

### Fixed
- **sdlc** `sdlc:review` reads acceptance criteria from the branch's story file before the linked issue, falling back to the issue when the file states none. The issue is synced from the base branch and missed criteria the branch amended, which failed them falsely. `sdlc:pull-request` builds the PR body's checklist from the same source. Criteria the branch changed or removed from the base branch's story file are listed as a warning.
- **sdlc** An unmet-criterion finding is named by the criterion's text, not its number, so inserting or reordering criteria no longer pairs different criteria across rounds. After the upgrade, an open finding under the old `#N` name is recorded resolved once, and a still-unmet criterion opens as a new finding under its text.
- **sdlc** `sdlc:review` no longer creates `status:*` labels in the repo; it never sets one.
