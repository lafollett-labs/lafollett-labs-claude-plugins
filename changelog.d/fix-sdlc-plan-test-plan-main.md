### Added
- **sdlc** plan's `create`, `create-standalone` and `update` take `--no-test-plan`, which publishes each file as it stands without writing a Test Plan into it.

### Fixed
- **sdlc** plan's `update` no longer writes a Test Plan into story files when their checkout is on the default branch or a detached HEAD, so an after-merge sync on main publishes each file as it stands.
- **sdlc** plan's Test Plan turns a parent criterion with nested bullets into one item per nested leaf, prefixed with its parents, instead of an empty checkbox. Bullets under a numbered item are not harvested.
