### Fixed

- herd's preflight (`herd-env.js check`) now fails when the installed sdlc is older than 1.5.0 and has no `pr-checks.js merge-ready`, which herd's merge gate runs. Before, the run started and every merge was blocked.
