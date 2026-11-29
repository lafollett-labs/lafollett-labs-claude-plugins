### Changed
- **live-stock** `herd refresh` also sends `/reload-plugins` to working sessions, which queue it for their next turn, and reloads the conductor's own pane the same way; only blocked panes and drafts are skipped.
