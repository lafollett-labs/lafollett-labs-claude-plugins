### Fixed
- **sdlc** native review reads prior findings only from the current branch's rounds. A split story's second PR, which shares the first PR's review record, no longer inherits that PR's open findings (which the prior-severity floor would otherwise make gate).
