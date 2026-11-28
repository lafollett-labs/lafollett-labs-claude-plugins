### Added
- **sdlc** review runs the native `/code-review` at `xhigh` when a change touches epics, stories or ADRs (`epics/`, `architecture/`, `adr/`, `decisions/`, `adr-*.md`, any case). It checks them against the epic, sibling stories and earlier decisions: contradictions, missing dependencies, criteria that say how or cannot be tested, and criteria without BDD scenarios.
- **sdlc** review's `review.rulesFiles` setting names repo rules (an ADR rules table, a domain guide) that the native review enforces.

### Changed
- **sdlc** native review effort follows the tier: TRIVIAL `medium`, STANDARD `high`, DEEP `xhigh`. `--effort` overrides it for every round. From round 2 on it reviews the fix diff in full and reports only important findings outside it, so nits in unchanged code no longer reopen the loop.
