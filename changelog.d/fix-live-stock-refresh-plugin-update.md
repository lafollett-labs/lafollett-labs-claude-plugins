### Fixed
- **live-stock** `herd refresh` runs `claude plugin update` for each installed plugin from the marketplace after `claude plugin marketplace update`, which refreshes only the catalog; before, sessions reloaded the plugin versions they already had.
