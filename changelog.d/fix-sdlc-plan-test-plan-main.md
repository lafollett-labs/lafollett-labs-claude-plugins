### Fixed
- **sdlc** plan no longer writes a Test Plan into story files on the default branch or a detached HEAD, so an after-merge `update` on main changes no file and publishes each file as it stands. The new `--no-test-plan` flag on `create`, `create-standalone` and `update` skips the Test Plan anywhere.
- **sdlc** plan's Test Plan turns a parent criterion with nested bullets into one item per child, instead of an empty checkbox.
