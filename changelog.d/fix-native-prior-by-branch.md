### Fixed
- **sdlc** native review reads prior findings only from the current branch's rounds. A split story's second PR, which shares the first PR's review record, no longer inherits that PR's open findings (which 1.4.0's severity floor would otherwise make gate).
