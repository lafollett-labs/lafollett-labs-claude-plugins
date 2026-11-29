### Added
- **sdlc** review takes `--accept "<trade-off>"` (repeatable). Each accepted trade-off rides in the native `/code-review` arguments, which tell the review never to report it.

### Changed
- **sdlc** native fix rounds define "important" as a defect reachable in normal use that fails open. An edge that leaves today's behavior in place is a nit, so fix rounds converge instead of finding new edges every round.
