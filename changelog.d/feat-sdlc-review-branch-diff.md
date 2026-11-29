### Added
- **sdlc** `sdlc:review --branch-diff` reviews the branch against its base even with an open PR, and asks nothing, so an unattended lane can re-lock Gate 1 with `--auto` after its PR opens.

### Fixed
- **sdlc** `sdlc:review` reads acceptance criteria from the branch's story file before the linked issue. The issue is synced from the base branch and missed criteria the branch amended, which failed them falsely.
- **sdlc** `sdlc:review` no longer creates `status:*` labels in the repo; it never sets one.
