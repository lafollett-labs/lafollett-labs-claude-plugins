### Added
- **live-stock** herd run files carry a Practices table (edge answers, reuse, PR size, test sources and iteration checks). Lanes get it in their prompts, the plan gate checks it, and the end-of-run summary reports efficiency per story (`herd`).
- **live-stock** herd lanes fix a defect class, not the instance, when a review round finds a new instance of the class their previous fix addressed: one rule over the class, a property sweep and a fallback chosen in advance (`herd`).
