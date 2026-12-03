### Added
- **live-stock** herd lanes survive a herdr or laptop restart. `herd-lane.js start` and `restart` merge the lane's deny rules, model and effort into the worktree's `.claude/settings.local.json` (kept out of git through `info/exclude`), so a lane relaunched without herd's flags keeps its guardrails. `herd-lane.js adopt` takes back a lane herdr restored unnamed: it names the pane, then relaunches it with the lane flags when it runs without them and is idle, or reports it unguarded until it settles. The settings file also disables bypass permissions mode.
- **live-stock** `defaults.lane_deny_extra` adds permission rules every lane denies on top of the built-in push guards.

### Changed
- **live-stock** lane prompts keep drafts under the worktree's `.claude/scratch/`, never in `/tmp`.
