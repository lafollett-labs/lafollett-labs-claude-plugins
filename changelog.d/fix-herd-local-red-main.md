### Fixed

- A lane whose local check fails on its base branch's own code (a suite the base CI may skip) now confirms it on a clean checkout of the base. It then asks, instead of fixing it on its branch: the check, the base sha, the failing lines and options (revert the newest merge, fix forward, not a real failure). The conductor never answers that question itself; it goes to the stand-in.
