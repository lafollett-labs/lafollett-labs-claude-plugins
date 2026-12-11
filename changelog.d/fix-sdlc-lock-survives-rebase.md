### Fixed
- **sdlc** a Gate 1 lock survives a rebase onto, or merge of, a newer base that leaves the PR's own change alone (the same `git patch-id --verbatim` against the base), so a merge to the base no longer sends every other ready PR back through review; Gate 2's tree and body binding is unchanged (`sdlc`).
