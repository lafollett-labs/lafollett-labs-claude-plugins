### Changed
- **herd** loads its lane restart, not-converging and escalation steps only when one of them occurs, so a run carries about 13% less instruction text from the start. After a compaction that dropped part of its instructions, it reads them again first (`live-stock`).

### Fixed
- **herd** names the prompt for a lane whose conversation you want back; it named none, and `herd-lane.js restart` refuses an empty one (`live-stock`).
