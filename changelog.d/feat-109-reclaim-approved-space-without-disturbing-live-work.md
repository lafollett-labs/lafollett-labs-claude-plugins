### Added
- **disk-janitor** removes the items you approve from its report (`--reclaim`). Each is checked again right before it goes, and one that became live is skipped with the reason. Package caches are cleared by their own tool, and the space freed is reported (`disk-janitor`).

### Changed
- **disk-janitor** marks the Homebrew, Cargo, Gradle and CocoaPods caches as the operator's decision, because no command is known to clear only them (`disk-janitor`).

### Fixed
- **disk-janitor** keeps build output in use in three more cases: live work outside git beside the folder that links to it, a live project linking to a folder above itself, and work on a volume mounted inside the home folder (`disk-janitor`).
