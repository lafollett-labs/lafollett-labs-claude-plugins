### Added
- **sdlc** `sdlc:review --branch-diff` reviews the branch against its open PR's base, or its own base when it has no PR, and asks nothing, so an unattended lane can re-lock Gate 1 with `--auto` after its PR opens.

### Fixed
- **sdlc** `sdlc:review` reads acceptance criteria from the branch's story file before the linked issue, falling back to the issue when the file states none. The issue is synced from the base branch and missed criteria the branch amended, which failed them falsely. `sdlc:pull-request` builds the PR body's checklist from the review's criteria rows; without a review AC table, from the story file's criteria, else the issue's. Issue-numbered branches now find their story file too.
- **sdlc** `sdlc:review` no longer creates `status:*` labels in the repo; it never sets one.
- **sdlc** Choosing Branch Diff at `sdlc:review`'s open-PR question reviews against the PR's base, not the default branch.
