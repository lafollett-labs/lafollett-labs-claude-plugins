### Fixed
- **sdlc** the Gate 1 lock rule lives in `convergence.js`: `record --engine native|pe` names the engine that produced the round and the script picks its lock (native one clean round, pe two; unnamed two). The `--lock-at` flag is removed. Auto mode's safety check blocked it as an agent loosening its own gate.
