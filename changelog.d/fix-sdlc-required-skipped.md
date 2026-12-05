### Fixed

- `pr-checks.js merge-ready` and Gate 2's merge phase count a required check that is SKIPPED or NEUTRAL as passing, as GitHub's branch protection does, and name it in the check's detail. A check that failed, is pending or never reported still blocks.
