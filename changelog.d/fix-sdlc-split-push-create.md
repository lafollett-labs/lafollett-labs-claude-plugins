### Fixed
- **sdlc** `pull-request` (and `implement`'s draft PR through it) runs `git push` and each `pr-body.js` command in its own Bash call. Auto mode denied the chained push-and-create with no reason. A skill-structure lint keeps `git push` from being chained with another command.
