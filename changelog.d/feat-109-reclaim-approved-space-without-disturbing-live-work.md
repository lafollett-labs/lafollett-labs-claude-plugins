### Added
- **disk-janitor** removes the items you approve from its report (`--reclaim`). Each is checked again right before it goes, and one that became live is skipped with the reason. The npm, Go, pip and uv caches are cleared by their own tool, and the space freed is reported (`disk-janitor`).

### Changed
- **disk-janitor** marks the Homebrew, Cargo, Gradle, CocoaPods, Bun, pnpm, Yarn, NuGet and Playwright caches as the operator's decision, because no command is known to clear only them, and so is a cache whose tool is not installed (`disk-janitor`).

### Fixed
- **disk-janitor** keeps build output in use in four more cases: a process started with a path in the project, live work outside git beside the folder that links to it, a live project linking to a folder above itself, and work on a volume mounted inside the home folder (`disk-janitor`).
