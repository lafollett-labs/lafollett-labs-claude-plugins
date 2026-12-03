### Fixed
- **live-stock** herd lanes may push with `--force-with-lease` to their own branch, which a project that rebases before merge needs. Bare `--force` and `-f`, pushes to main and `+refspec` pushes stay denied. The settings merge drops the broader force rules an earlier version wrote into `.claude/settings.local.json`.
