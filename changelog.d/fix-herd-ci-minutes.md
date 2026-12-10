### Fixed

- herd's "fix findings" prompt has the lane commit its fixes without pushing, so the Gate 1 re-lock round's push carries them and CI runs once per fix round.

### Added

- `update_paths` in a project's herd config: a PR changing a matching path, such as a numbered migration or a lockfile, merges only once it is level with its base, even when the repo does not require up-to-date branches.
