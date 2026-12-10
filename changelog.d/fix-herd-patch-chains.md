### Added
- **live-stock** herd run files carry a Practices table (edge answers, reuse, PR size, test sources, iteration checks, and round and usage budgets). Lanes get it in their prompts, the plan gate checks it, and the end-of-run summary reports efficiency per story (`herd`).
- **live-stock** herd stops a patch chain, where review rounds keep finding new issues in one defect class, by asking the lane for one rule over the class, a property sweep and a fallback chosen in advance (`herd`, `references/review-rounds.md`).
