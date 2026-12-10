### Added
- **live-stock** herd run files carry a Practices table (edge answers, reuse, PR size, test sources, iteration checks, round and usage budgets) that the conductor applies at the plan gate and on each review round, and the end-of-run summary reports efficiency per story (`herd`).

### Fixed
- **live-stock** herd stops a patch chain, where review rounds keep finding new MEDIUM+ issues in one area, by asking the lane for one rule over the class, a property sweep and a fallback chosen in advance (`herd`).
