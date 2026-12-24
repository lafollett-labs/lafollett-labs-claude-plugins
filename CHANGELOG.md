# Changelog

All notable changes to this marketplace. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

From the first automated release on, the release workflow writes each entry
from the `changelog.d/` fragments: the heading is the marketplace version, and
**Plugins** lists the plugin versions it bumped. Unreleased work lives in
`changelog.d/`; never edit this file by hand.

## [1.36.4] — 2026-12-24

**Plugins:** live-stock 0.6.2

### Changed
- **herd** loads its lane restart, not-converging and escalation steps only when one of them occurs, so a run carries about 13% less instruction text from the start. After a compaction that dropped part of its instructions, it reads them again first (`live-stock`).

### Fixed
- **herd** names the prompt for a lane whose conversation you want back; it named none, and `herd-lane.js restart` refuses an empty one (`live-stock`).

## [1.36.3] — 2026-12-24

**Plugins:** sdlc 1.7.4

### Changed
- **sdlc** `implement`, `review`, `deliver` and `pull-request` load less: repeated output rules and summary templates are gone, and rare paths (pull request checkout, Gate 2 rounds, overrides, spikes, unattended consent) load only when they apply. A review reads about 30% less instruction text. `implement` presents one recommended plan and no longer spawns architect agents. Approval gates, merge guards and record formats are unchanged (`sdlc`).

## [1.36.2] — 2026-12-24

**Plugins:** disk-janitor 0.2.0

### Added
- **disk-janitor** removes the items you approve from its report (`--reclaim`). Each is checked again right before it goes, and one that became live is skipped with the reason. The npm, Go, pip and uv caches are cleared by their own tool, and the space freed is reported (`disk-janitor`).

### Changed
- **disk-janitor** marks the Homebrew, Cargo, Gradle, CocoaPods, Bun, pnpm, Yarn, NuGet and Playwright caches as the operator's decision, because no command is known to clear only them, and so is a cache whose tool is not installed (`disk-janitor`).

### Fixed
- **disk-janitor** keeps build output in use in four more cases: a process started with a path in the project, live work outside git beside the folder that links to it, a live project linking to a folder above itself, and work on a volume mounted inside the home folder (`disk-janitor`).

## [1.36.1] — 2026-12-24

**Plugins:** sdlc 1.7.3

### Changed
- **sdlc** `pe-governance` and review lens 4 judge an instruction file by the least instruction that works: plain intent is enough where a capable model can judge the case, and exact form is still required for commands, data contracts and ordering that must hold. They now also report a no-exceptions rule that only prose backs, and stale references to skills, commands and files. Permission and authority checks are unchanged (`sdlc`).

## [1.36.0] — 2026-12-24

**Plugins:** disk-janitor 0.1.0 (new)

### Added
- **disk-janitor** reports what is using the drive, largest first: build output, package caches, linked worktrees, and large games, model stores and virtual machines. Each is marked rebuildable, in use with the reason, or the operator's decision, with free space now and after. It changes nothing on disk (`disk-janitor`).

## [1.35.31] — 2026-12-24

**Plugins:** sdlc 1.7.2

### Added
- **sdlc** has a behaviour eval suite: six synthetic cases score `implement`, `review`, `deliver` and `pull-request` at their gates, with and without the plugin, and `measure.js` reports spread, tokens, time, review rounds and repeated test runs (`sdlc`).

## [1.35.30] — 2026-12-11

**Plugins:** live-stock 0.6.1, sdlc 1.7.1

### Fixed
- **live-stock** herd writes its review-convergence trigger as pseudocode, drops the run file's unread People Channel column, makes its README match the scripts, and trims restated or unused lines from its skill and finish reference (`live-stock`).
- **sdlc** review's instructions and PE agents now match what its scripts do: a files, folder or pasted-code review counts every finding in scope, a native round's lock and storage are described correctly, the generalist PE no longer drops files routed to it, and repeated rules keep one home (`sdlc`).
- **sdlc** skill instructions now match what the scripts and sibling skills do, and duplicated or dead instructions are trimmed (`sdlc`).

## [1.35.29] — 2026-12-11

**Plugins:** live-stock 0.6.0, sdlc 1.7.0

### Added
- **sdlc** a Gate 1 finding whose failure needs contrived input can be declined with a reason instead of fixed or overridden: `convergence.js decline` records it in the findings ledger, it never gates again, the next native round on that branch passes it to /code-review as an accepted trade-off, and its PR thread is resolved with the reason. CRITICAL and data-integrity, migration, auth, secrets and security findings are refused and stay gating. Native engine only. sdlc:review and sdlc:deliver offer it beside remediate and override, and deliver's `--auto` loop declines an unreachable finding instead of guarding against it (`sdlc`).
- **live-stock** a lane declines a Gate 1 finding that needs contrived input to fail, and herd's gate answers accept that decline (`live-stock`).

## [1.35.28] — 2026-12-11

**Plugins:** sdlc 1.6.3

### Fixed
- **sdlc** every native Gate 1 round, not only fix rounds, holds important code defects to a realistic-use bar (reachable in normal use without contrived input, breaking it or failing open); the remediation pre-flight asks for the minimal fix of the shown defect and no guards for inputs no finding showed reachable, and asks for ripple receipts only on `--engine pe`, the engine that reads them (`sdlc`).

## [1.35.27] — 2026-12-11

**Plugins:** sdlc 1.6.2

### Fixed
- **sdlc** a PR body whose criteria are settled but one is deferred to the PR's own issue or story code writes `Refs #N` instead of `Closes #N`, so merging a partial delivery no longer closes the story (`sdlc`).

## [1.35.26] — 2026-12-11

**Plugins:** sdlc 1.6.1

### Fixed
- **sdlc** Gate 2 re-runs on unchanged code judge only the open findings and the PR body sections changed since the last judged run, so re-runs converge; with nothing changed since a clean run, only the script checks run (`sdlc`).
- **sdlc** a Gate 1 lock survives a rebase onto, or merge of, a newer base that leaves the PR's own change alone (the same `git patch-id --verbatim` against the base), so a merge to the base no longer sends every other ready PR back through review; Gate 2's tree and body binding is unchanged (`sdlc`).
- **sdlc** a native Gate 1 round on a docs-only change whose PR is out of draft checks each claim in the PR description against the head (citations, summary and conflict claims, defaults lists, criteria evidence) and reports a wrong one at its body section, so body errors surface before Gate 2 (`sdlc`).

## [1.35.25] — 2026-12-11

**Plugins:** sdlc 1.6.0

### Added
- **sdlc** `review.maxRounds` setting: the Gate 1 round cap per cycle (default 8). Open MEDIUM+ findings at the cap stop at HUMAN_GATE; a clean round still locks (`sdlc`).

## [1.35.24] — 2026-12-11

**Plugins:** sdlc 1.5.3

### Changed
- **sdlc** review's planning rubric is a closed checklist for the changed hunks of planning docs: contradictions with an epic rule, sibling story or accepted ADR; references to stories, files or decisions that do not exist; acceptance criteria that cannot be tested as written; and, for an ADR, a decision that does not follow from its problem or lacks alternatives or consequences (`sdlc`).

### Fixed
- **sdlc** review no longer treats a code PR as a planning PR because it ticked its story's checklist: a planning doc whose diff only ticks items or adds evidence notes gets no planning checklist, and the native engine raises effort to xhigh only when nothing but planning docs changed (`sdlc`).

## [1.35.23] — 2026-12-10

**Plugins:** live-stock 0.5.0

### Added
- **live-stock** herd run files carry a Practices table (edge answers, reuse, PR size, test sources and iteration checks). Lanes get it in their prompts, the plan gate checks it, and the end-of-run summary reports efficiency per story (`herd`).
- **live-stock** herd lanes fix a defect class, not the instance, when a review round finds a new instance of the class their previous fix addressed: one rule over the class, a property sweep and a fallback chosen in advance (`herd`).

## [1.35.22] — 2026-12-10

**Plugins:** live-stock 0.4.1

### Fixed
- A lane whose local check fails on its base branch's own code (a suite the base CI may skip) now confirms it on a clean checkout of the base. It then asks, instead of fixing it on its branch: the check, the base sha, the failing lines and options (revert the newest merge, fix forward, not a real failure). The conductor never answers that question itself; it goes to the stand-in.

## [1.35.21] — 2026-12-10

**Plugins:** live-stock 0.4.0

### Added
- `update_paths` in a project's herd config: a PR changing a matching path, such as a numbered migration or a lockfile, merges only once it is level with its base, even when the repo does not require up-to-date branches.

### Fixed
- herd's "fix findings" prompt has the lane commit its fixes without pushing, so the Gate 1 re-lock round's push carries them and CI runs once per fix round.

## [1.35.20] — 2026-12-05

**Plugins:** live-stock 0.3.3, sdlc 1.5.2

### Fixed
- herd's preflight (`herd-env.js check`) now fails when the installed sdlc is older than 1.5.0 and has no `pr-checks.js merge-ready`, which herd's merge gate runs. Before, the run started and every merge was blocked.
- `pr-checks.js merge-ready` and Gate 2's merge phase count a required check that is SKIPPED or NEUTRAL as passing, as GitHub's branch protection does, and name it in the check's detail. A check that failed, is pending or never reported still blocks.

## [1.35.19] — 2026-12-05

**Plugins:** sdlc 1.5.1

### Fixed
- **sdlc** `pull-request` (and `implement`'s draft PR through it) runs `git push` and each `pr-body.js` command in its own Bash call. Auto mode denied the chained push-and-create with no reason. A skill-structure lint keeps `git push` from being chained with another command.

## [1.35.18] — 2026-12-05

**Plugins:** live-stock 0.3.2

### Changed
- **live-stock** the run file's Reviewer is optional. A new Approver row opts in to an approval and is refused when it names the PR author. `herd-pr.js` takes `--approver` in place of `--reviewer`.
- **live-stock** herd tracks draft PRs apart from open ones: `herd-watch.js` reports `draft` and a `draft` change. A draft is never announced or merged. The new lane prompt "pass gate 2" routes merge-ready's reasons back to the lane.

### Fixed
- **live-stock** herd no longer waits for a GitHub approval that can never come. Lanes author PRs as the stand-in, and GitHub refuses self-approval, so every merge used to wait on a human. `herd-pr.js ready` now ends in sdlc's `pr-checks.js merge-ready`, which requires a Gate 2 pass on the current code and body, the required checks and no unresolved threads. Before each merge, the conductor checks the diff and PR body against the full story and its ADRs, and comments what it checked.
- **live-stock** `herd-lane.js start` no longer races a new pane's shell. It passes `--settings` as a file (`~/.claude/herd/lane-settings/<lane>.json`), so the launch line stays under a canonical-mode terminal's 1024 bytes, and it retries `herdr agent start` while the shell is not ready, up to `HERD_SHELL_TIMEOUT_MS`.

## [1.35.17] — 2026-12-04

**Plugins:** sdlc 1.5.0

### Added
- **sdlc** opens a draft PR after `implement`'s first commit (`sdlc:pull-request --draft`); a spike pushes and opens none.
- **sdlc** posts each Gate 1 review round on the branch's PR: one COMMENT review with a thread per finding and a round record. A thread resolves only when a later round verifies the fix. `review.advisoryThreads` (`resolve` | `open`) decides LOW/INFO threads.
- **sdlc** Gate 2 checks the PR, not the code (`pr-checks.js gate2`, `/sdlc:pull-request gate2`): Gate 1 locked on this code, criteria with evidence or deferrals, citations and blob links at the head, closing keywords, 0 unresolved threads, required checks and the project's `merge.extraChecks`, plus one judgment pass against the full story. A draft becomes ready only on a PASS, which a later change to the code or the PR body makes stale.
- **sdlc** `pr-checks.js merge-ready --pr N` answers whether a PR can merge, from any checkout, and prints the guarded `gh pr merge --match-head-commit` command.

### Changed
- **sdlc** PR bodies are written only between `<!-- sdlc:NAME -->` markers, fill the project's PR template, reach GitHub on stdin, and are updated from GitHub's copy; blob links re-pin to the head when the file is unchanged.
- **sdlc** `copilot-review` waits for Copilot's review in a background task, and keeps waiting (up to an hour) while GitHub's timeline shows Copilot still reviewing, instead of giving up after 12 minutes.
- **sdlc** review records are read from the PR (`review-file.js parse --pr`), so `deliver` and `pull-request` work on a fresh clone; with a PR, only the findings ledger is committed.

### Deprecated
- **sdlc** the peer-review Gate 2 of `sdlc:review`, now replaced by `sdlc:pull-request`'s Gate 2; it is removed in a later release.

## [1.35.16] — 2026-12-03

**Plugins:** live-stock 0.3.1

### Fixed
- **live-stock** herd lanes may push with `--force-with-lease` to their own branch, which a project that rebases before merge needs. Bare `--force` and `-f` (quoted, redirected or bundled), `--all`, `--mirror`, `+refspec` pushes and any push naming a protected branch stay denied. Protected branches are main, master, each configured project's default branch and the lane's base, in every form: a plain name, a `:` refspec, `refs/heads/`, or quoted. The settings merge drops the broader force rules an earlier version wrote into `.claude/settings.local.json`. A lane that is still running keeps its old rules until it is restarted.

## [1.35.15] — 2026-12-03

**Plugins:** live-stock 0.3.0

### Added
- **live-stock** herd lanes survive a herdr or laptop restart. `herd-lane.js start` and `restart` merge the lane's deny rules, model and effort into the worktree's `.claude/settings.local.json` (kept out of git through `info/exclude`), so a lane relaunched without herd's flags keeps its guardrails. `herd-lane.js adopt` takes back a lane herdr restored unnamed: it names the pane, then relaunches it with the lane flags and `--resume` when it runs without them, interrupting a running turn first. The settings file also disables bypass permissions mode.
- **live-stock** `defaults.lane_deny_extra` adds permission rules every lane denies on top of the built-in push guards.

### Changed
- **live-stock** lane prompts keep drafts under the worktree's `.claude/scratch/`, never in `/tmp`.

## [1.35.14] — 2026-11-29

**Plugins:** sdlc 1.4.1

### Fixed
- **sdlc** native review reads prior findings only from the current branch's rounds. A split story's second PR, which shares the first PR's review record, no longer inherits that PR's open findings (which the prior-severity floor would otherwise make gate).

## [1.35.13] — 2026-11-29

**Plugins:** sdlc 1.4.0

### Added
- **sdlc** review and deliver take `--accept "<trade-off>"` (repeatable). Each accepted trade-off rides in the native `/code-review` arguments, which tell the review never to report it.

### Changed
- **sdlc** native fix rounds define "important" as a defect reachable in normal use that breaks it or fails open. An edge that leaves today's behavior in place is a nit, so fix rounds converge instead of finding new edges every round.

### Fixed
- **sdlc** a prior finding that /code-review re-reports at a lower severity keeps its ledger severity, and stays in scope when re-reported as pre-existing, so it keeps gating until it is fixed.

## [1.35.12] — 2026-11-29

**Plugins:** sdlc 1.3.3

### Fixed
- **sdlc** review skips acceptance criteria marked deferred to another ticket both in the branch's ticket and outside the diff (the issue, or the target branch's story file). It lists them as ⏭️ deferred and keeps them open as advisory findings, so a split story's later criteria no longer block Gate 1.

## [1.35.11] — 2026-11-29

**Plugins:** live-stock 0.2.4

### Fixed
- **live-stock** `herd refresh` runs `claude plugin update` for each installed plugin from the marketplace after `claude plugin marketplace update`, which refreshes only the catalog; before, sessions reloaded the plugin versions they already had.

## [1.35.10] — 2026-11-29

**Plugins:** live-stock 0.2.3

### Changed
- **live-stock** `herd refresh` also sends `/reload-plugins` to working sessions, which queue it for their next turn, and reloads the conductor's own pane the same way; only blocked panes and drafts are skipped.

## [1.35.9] — 2026-11-29

**Plugins:** live-stock 0.2.2, sdlc 1.3.2

### Changed
- **live-stock** lane prompts re-review an open PR's branch with `/sdlc:review --auto --branch-diff`, so a restarted lane and a findings fix run unattended instead of stopping at review's interactive branch-or-PR question.

### Deprecated
- **sdlc** `sdlc:review`'s PE engine (`--engine pe`, or `review.engine: "pe"`) prints a deprecation warning and will be removed in a future release; the default native `/code-review` engine replaces it. Ad-hoc pasted-code reviews still use the PE agents until native has a path for them.

### Fixed
- **sdlc** the Gate 1 lock rule lives in `convergence.js`: `record --engine native|pe` names the engine that produced the round and the script picks its lock (native one clean round, pe two; unnamed two). The `--lock-at` flag is removed. Auto mode's safety check blocked it as an agent loosening its own gate.

## [1.35.8] — 2026-11-29

**Plugins:** live-stock 0.2.1

### Fixed
- **live-stock** `herd refresh` updates the marketplace with `claude plugin marketplace update` instead of typing it into a pane, so a working refresh is no longer reported as failed; reloads are sent only to idle panes with an empty prompt.

## [1.35.7] — 2026-11-29

**Plugins:** live-stock 0.2.0

### Added
- **live-stock** `/live-stock:herd refresh` updates the plugin marketplace once and reloads plugins in every idle herdr Claude session, the conductor's own pane last; busy panes and drafts are skipped.

## [1.35.6] — 2026-11-29

**Plugins:** sdlc 1.3.1

### Changed
- **sdlc** Gate 1 locks on the first clean native review round (`--engine pe` still needs two in a row). A native fix round reviews the fix in full and, elsewhere, reports only important new findings plus every prior finding still present.

## [1.35.5] — 2026-11-29

**Plugins:** sdlc 1.3.0

### Added
- **sdlc** `sdlc:review --branch-diff` reviews the branch against its open PR's base, or its own base when it has no PR, and asks nothing, so an unattended lane can re-lock Gate 1 with `--auto` after its PR opens.

### Fixed
- **sdlc** `sdlc:review` reads acceptance criteria from the branch's story file before the linked issue, falling back to the issue when the file states none. The issue is synced from the base branch and missed criteria the branch amended, which failed them falsely. `sdlc:pull-request` builds the PR body's checklist from the review's criteria rows; without a review AC table, from the story file's criteria, else the issue's. Issue-numbered branches now find their story file too.
- **sdlc** `sdlc:review` no longer creates `status:*` labels in the repo; it never sets one.
- **sdlc** Choosing Branch Diff at `sdlc:review`'s open-PR question reviews against the PR's base, not the default branch.

## [1.35.4] — 2026-11-28

**Plugins:** sdlc 1.2.0

### Added
- **sdlc** review runs the built-in `/code-review` by default. The story's acceptance criteria and the prior round's open findings go into its arguments, and its findings feed the same verdict, findings ledger and review doc. `--effort low|medium|high|xhigh|max` (default: from the review tier), `--max-findings <n>|all`, `--fix` and `--comment` (PR reviews) pass through; `--engine pe`, or `review.engine: "pe"`, keeps the PE agents.
- **sdlc** review runs the native `/code-review` at `xhigh` when a change touches epics, stories or ADRs (`epics/`, `architecture/`, `adr/`, `decisions/`, `adr-*.md`, any case). It checks them against the epic, sibling stories and earlier decisions: contradictions, missing dependencies, criteria that say how or cannot be tested, and criteria without BDD scenarios.
- **sdlc** review's `review.rulesFiles` setting names repo rules (an ADR rules table, a domain guide) that the native review enforces.
- **sdlc** plan's `create`, `create-standalone` and `update` take `--no-test-plan`, which publishes each file as it stands without writing a Test Plan into it.

### Changed
- **sdlc** native review effort follows the tier: TRIVIAL `medium`, STANDARD `high`, DEEP `xhigh`. `--effort` overrides it for every round. From round 2 on it reviews the fix diff in full and reports only important findings outside it, so nits in unchanged code no longer reopen the loop.

### Fixed
- **sdlc** plan's `update` no longer writes a Test Plan into story files when their checkout is on the default branch or a detached HEAD, so an after-merge sync on main publishes each file as it stands.
- **sdlc** plan's Test Plan turns a parent criterion with nested bullets into one item per nested leaf, prefixed with its parents, instead of an empty checkbox. Bullets under a numbered item are not harvested.

## [1.35.3] — 2026-11-28

**Plugins:** sdlc 1.1.2

### Fixed
- **sdlc** review reads a Stack Map that has prose between its heading and its table, instead of ignoring it and routing every file by the built-in globs.

## [1.35.2] — 2026-11-28

**Plugins:** sdlc 1.1.1

### Deprecated
- **sdlc**: `review`'s Gate 2 (peer review of someone else's PR). For an outside
  review, use `copilot-review`. Gate 2 still runs, with a warning, and will be
  removed in a later release. `pull-request` no longer tells reviewers to run it.

### Fixed
- **sdlc**: `review` PEs stop talking real bugs out of the report. A suspected bug
  is demoted to a non-gating receipt only after the PE runs the code on the input
  that should trigger it. Agent output and other model-written data count as
  untrusted input. The lifecycle move covers every invocation mode and history
  rewrites, and passing suites no longer end the review.

## [1.35.1] — 2026-11-28

**Plugins:** code-reviewer 2.14.2, sdlc 1.1.0

### Added
- **sdlc** reviews real-time audio and DSP paths with the `pe-audio` domain PE, dispatched beside each file's stack PE and running no suites (`sdlc`).
- **sdlc**: two review agents. `pe-rust` reviews Cargo workspaces, idiomatic Rust,
  `unsafe` and FFI, and WebAssembly via wasm-bindgen, checks each exported signature
  against its TypeScript call sites, and runs `cargo fmt --check`, clippy with
  `-D warnings`, `cargo test` and the wasm32 build. `pe-devtools` reviews local dev
  scripts, git hooks and hook config under a single-operator threat model, and hands
  workflows and infrastructure to `pe-github-actions` and `pe-aws-infra`. `review`
  routes `*.rs`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain*` and `.cargo/config(.toml)`
  to `pe-rust`, and shell scripts under `scripts/dev/`, `.githooks/**`, `.husky/**`, lefthook config and any
  `scripts/**/*.sh` with a `# pe: devtools` header to `pe-devtools`.
- **sdlc**: `review` tracks finding lineage. Each finding lists its `siblings`, the other
  places that state or repeat what its fix changes, and from round 2 names what
  `introduced_by` it (a prior finding's fix, still present, new, missed or pre-existing).
  Round 2+ dispatches carry the fix diff and the remediator's ripple receipts, and the
  review shows each round's fix cascade. After a round with gating findings, `review`
  prints a remediation pre-flight.
- **sdlc**: `review` PEs apply seven review moves after their five passes: ripple, lifecycle,
  inputs, attack the guard, failure path, falsify the test and fact check. Each finding names
  its move, and each PE accounts for every move in `moves_coverage`. A PE that leaves it
  incomplete is re-dispatched once; a gap that remains is recorded in the review.
- **sdlc**: `sdlc:review` reads a repo's `## Stack Map` table before its built-in globs (rows route or `(skip)` paths, add `pe-audio` domain files, and give each PE its test commands, which its test budget applies to), and the new `sdlc:init-project` skill scans the repo and writes that table after you approve it (`sdlc`).
- **sdlc**: `review` gives each PE a test budget. Author test receipts at HEAD's SHA
  (`<command> → pass @ <sha>`) stand in for rerunning those suites, a fix round runs tests
  only for what the fix touched, and a failing receipt forces a full run. At most
  `review.maxParallelPes` (default 2) suite-running PEs run at once; the rest start as
  slots free.

### Changed
- **sdlc**: the Go, Vue, general-purpose, AWS infrastructure, GitHub Actions, and governance PE
  agents gain the stack checks only code-reviewer's agents carried (service-worker and WASM
  pitfalls for Vue, IndexedDB writes for standalone modules, IAM, encryption, alarm and cost
  checks for AWS, masked step failures in workflows). `review` routes `vite.config.*` and
  `*.webmanifest` to `pe-vue` inside a project whose `package.json` depends on `vue`.

### Deprecated
- **code-reviewer**: use `sdlc:review` and `sdlc:init-project`, which now carry its PEs,
  review moves, finding lineage, test budget and Stack Map. It stays installable for one
  more minor release.

## [1.35.0] — 2026-11-28

**Plugins:** issue-manager 1.1.0, live-stock 0.1.0 (new), sdlc 1.0.0 (new)

### Added
- **live-stock**: a new plugin. `herd` runs a work plan's GitHub issues or local
  story codes as parallel Claude Code lanes in herdr, each in its own worktree and
  each going through `sdlc:implement`, `sdlc:review --auto` and `sdlc:pull-request`.
  It answers lane gates as the engineer would, merges approved PRs behind a head-SHA
  guard, finishes each issue and stops when the run file's goal holds.
- **sdlc**: a new plugin for the delivery loop on GitHub. `plan` writes issues and
  sub-issues, `implement` builds a ticket test-first, `review` runs principal-engineer
  agents and keeps the review in the repo, `pull-request` opens the PR and gates on
  its checks, `copilot-review` triages Copilot's review threads, and `deliver` runs
  the loop end to end. Slack is optional and off by default.

### Changed
- **sdlc**: the PE-agent contract suite runs its mutation cases in parallel, so it finishes in
  seconds rather than minutes. Test-only; the plugin's behaviour is unchanged.

### Deprecated
- **issue-manager**: use `sdlc:plan`, which covers its templates, quality checklist
  and `gh-issues.js` sync.

## [1.34.1] — 2026-11-26

Everything through marketplace 1.34.1, recorded by hand before automated
releases. Each entry names the versions it shipped.

### Fixed
- **code-reviewer ripple receipts must cite a hex commit SHA (`code-reviewer` v2.14.1, marketplace 1.34.1).** In 2.14.0 a receipt counted when `git rev-parse <sha>` resolved to the reviewed SHA. That also accepted `HEAD` or a branch name, so a receipt left in a PR body matched every later round, and the token reached a shell unvalidated.
  - A receipt now counts only when its SHA, lowercased, is 7–40 hex characters and a prefix of the reviewed SHA; a ref is not a receipt. The format reads `@ <7–40 hex sha>` in SKILL.md, the review-moves asset, all seven PE Inputs bullets and the README.
  - The caller drops every other receipt line, and the round header reports `, M dropped — no hex SHA of the reviewed commit`, so a dropped receipt is no longer silent.
  - The 2.14.0 headline now says later rounds say *whether* a prior fix caused each finding, and the Spec Coverage example's stack finding carries `introduced_by`.

### Added
- **code-reviewer stops remediation-round churn: findings list their siblings, later rounds say whether a prior fix caused each finding, and remediation runs a ripple pre-flight (`code-reviewer` v2.14.0, marketplace 1.34.0).** This came from a multi-round docs review where every MEDIUM in rounds 3–5 was caused by the previous fix. Each finding named one location. The fix changed only that location, so every other restatement of the rule stayed stale, and each fix's new edge cases went unchecked.
  - Every finding carries `siblings:`. When its fix would change a rule, contract, definition or repeated value, or the same defect recurs elsewhere, that is every other `path:line` stating or repeating it; otherwise it is `[]`. Action Items render "fix <location> + N siblings".
  - From round 2, every finding carries `introduced_by:`:
    - `<prior finding id>` when a fix from the latest prior round caused it;
    - `still-present` when it re-flags an unfixed prior finding;
    - `new` when its lines did not exist at the prior SHA;
    - `missed` when it was present at the prior SHA but unreported;
    - `pre-existing` when it is out of scope.
  - Each round reports a **Fix cascade** (introduced-by-a-prior-fix count over in-scope findings) and its **Ripple receipts**.
  - A round that ends CHANGES REQUESTED or BLOCKED prints a remediation pre-flight: fix each in-scope CRITICAL, HIGH or MEDIUM finding and its siblings, ripple and edge-check each changed rule, commit, and record one `RIPPLE RECEIPT` per rule (`<rule> → N restatements checked[; kept <path:line> — <why>] @ <sha>`). From round 2 the caller passes `RIPPLE RECEIPTS:` like `AUTHOR RECEIPTS`, bound to the reviewed SHA, and reviewers spot-check them under M1. Without receipts, M1 runs exhaustive over every rule the fix diff touches, and the report says so.
  - `valid()` requires `siblings` on every finding except Spec Coverage `SPEC-*`, and from round 2 an `introduced_by` from the enum above. Findings the calling agent raises carry both keys too.
  - The halt message at the round cap shows the last round's fix cascade, so the operator can tell churn from progress.
  - Spec Coverage `extract_section` now states three edge cases: no heading match returns empty, a line inside a code fence is never a heading or an item, and a bold-only line does not end a `#` section.
  - The six synced PEs replace "THE PHASE 5 VALIDATION BAR" with an inline checklist, and their Pass 4 severity block drops its SKILL.md pointer and states the INFO default inline.
- **code-reviewer applies seven review moves in every PE and in the generic review, and every result shows what it checked (`code-reviewer` v2.13.0, marketplace 1.33.0).** Reviews approved changes that an external reviewer then caught. The misses clustered: a fix that covered only the cited case, a guard reviewed only against the inputs it targets, consumers left out of step with a changed contract, files routed to a PE that does not fit them, and reports that said "clean" without saying what was checked.
  - New `skills/code-reviewer/assets/review-moves.md` defines the moves, each with a trigger and a procedure:
    - M1 Ripple: every producer, consumer, restatement and sibling of a change, the repo's hard rules applied literally, and every other instance of a pattern a fix fixes;
    - M2 Lifecycle: state through every entry point, retry, rollback, interruption and deploy order, with a second actor between check and use;
    - M3 Inputs: empty, one, many, duplicate, malformed and wrong-typed values, limits and the last element;
    - M4 Attack the guard: a valid input each check rejects and an invalid one it accepts, canonicalised as the sink sees it;
    - M5 Failure path: every dependency failed and what the caller then sees;
    - M6 Falsify the test: the defect that would make each test fail;
    - M7 Fact check: claims verified against the primary source, unverifiable ones reported `UNVERIFIED`.
  - The skill passes the asset to every PE as an absolute `REVIEW_MOVES` path. Asset paths now come from the skill's base directory, since `$CLAUDE_PLUGIN_ROOT` is often unset in Bash calls.
  - Each PE gains a § Review Moves probe table for its stack and applies the moves between Pass 4 and Pass 5.
  - Every finding carries `move:`. Every PE result must carry `moves_coverage` with each move `applied` (and what was checked) or `n/a` (and why). A result without it, or with a placeholder `checked`, in single- or multi-PE dispatch, is re-pinged once and then recorded MISSING with the failed check, which makes the verdict INCOMPLETE. The generic review's own coverage passes the same check. The report gains a Moves Coverage table.
  - The generic review runs the moves too. Besides `domain_only` files, it now covers files no PE matches (docs, specs) and server-side files routed to `pe-vue` (Nuxt `server/` stays with `pe-vue`). When no PE matches, it also runs Spec Coverage itself.
  - Phase 4.5 covers any linked issue with an acceptance-criteria checklist, not only story-labeled ones, using the protocol's own AC parser (now case-insensitive, with an optional colon and bold heading, and `[X]` checkboxes). A local `# Task:` or `# Bug:` file now links when it has acceptance criteria. Issue labels are compared by name, and a failed issue fetch reports `SPEC-LINK-UNVERIFIED` instead of skipping silently.
  - Review docs never quote private user data or user content verbatim.
  - init-project warns when a Stack Map row routes server-side code to `pe-vue`, and proposes a `Generic` row for its test command.
  - `pe-governance` also reviews `**/skills/*/assets/*.md` and `**/skills/*/references/*.md`, the protocols, templates and reference docs a skill hands to agents at runtime. They previously matched no PE.
  - PE intros and Constraints say five passes plus § Review Moves, and table separators in the touched files use `| - |`.
- **code-reviewer reviews Rust, WebAssembly and real-time audio, covers Vite-built PWAs, and checks story coverage without GitHub (`code-reviewer` v2.12.0, marketplace 1.32.0).** Rust fell through to the generic three-pass review, nothing checked real-time audio or DSP correctness, and pe-vue assumed Nuxt. Spec Coverage needed a story-labeled GitHub issue and an open PR, so unpublished repos and stories that exist only as local markdown never got it.
  - New `pe-rust` stack PE covers:
    - Cargo workspaces and features, error handling, `unsafe` and FFI;
    - the wasm-bindgen boundary: export shape, async init, payload size;
    - determinism across native and wasm32, float and cast safety, and hot-path allocation.
  - `pe-rust`'s Pass 2 runs `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` and the wasm32 build. It is suite-running, so it counts against `max_parallel_pes`.
  - New `pe-audio` **domain** PE, dispatched beside `pe-rust` or `pe-vue` on the same files rather than instead of them. It checks:
    - audio-thread rules and the actual block length;
    - window sizing against the project's declared lowest fundamental (e.g. 27.5 Hz for contrabassoon), and sample-rate independence;
    - denormals, click-free fades and drone loop seams;
    - audio-clock scheduling;
    - mic capture, including voice-processing constraints on analysis streams, interruptions and iOS Safari pitfalls;
    - cents, just-intonation and transposition math, and octave errors;
    - ground-truth fixture coverage and accuracy-baseline regressions.
  - `pe-audio` is routed by its default globs (`**/{audio,dsp,pitch}/**`, `**/*worklet*`) plus any Stack Map row naming it, and receives the matched files as literal paths. It runs no suites (`TEST BUDGET: none`) and is uncapped.
  - `pe-vue` now covers Vite-only Vue 3 SPAs and PWAs:
    - service-worker updates that never reload mid-session;
    - precache, manifest and installability, including a `.wasm` that Workbox's default `globPatterns` or 2 MiB cap leaves out;
    - IndexedDB durability: `persist()`, migrations from every prior version, writes confirmed on transaction completion, atomic restore;
    - Wake Lock re-acquisition and permission UX;
    - WASM init, load-failure UI and `.free()`.
  - Nuxt-only checks are gated on `nuxt.config.*`; Nuxt coverage is otherwise unchanged.
  - Cross-PE verification adds three pairs: `pe-rust` ↔ `pe-vue` at the WASM boundary, `pe-rust` ↔ `pe-audio` for real-time rules inside Rust DSP, and `pe-vue` ↔ `pe-audio` for the AudioWorklet and TypeScript audio graph.
  - init-project detects Cargo workspaces, wasm32 crates, Vue + Vite without Nuxt, PWAs, and audio paths (by content signals and fixture directories). It emits `pe-rust` test commands and a `pe-audio` domain row, and the YAML template gains matching examples.
  - Phase 4.5 resolves the story in this order:
    1. an explicit story file or code in the invocation;
    2. a story code from the branch — or the one resolving code named by `feat` PR titles and commit subjects — matched to a `**Code:** <CODE>` line under `docs/epics/`. A code beats a bare issue number; any file except a `# Task:` or `# Bug:` links, unless the story is already checked off at the target;
    3. the GitHub issue path, unchanged.
  - Without `gh`, a remote or a PR, the GitHub paths are skipped silently. Acceptance-criteria claims then come from the newest branch commit message carrying the checklist.
  - Deferrals may name a story code or a file under `docs/epics/`. It must resolve to a story with a `**Code:**` line, other than the one under review, that is not checked off in its epic. Deferral and evidence paths are limited to a safe character set and checked without a shell.
  - Every stack PE's issue-linkage check accepts a branch story code in place of a PR body `Closes #NNN`.
  - Reviews of `<type>/<CODE>-<desc>` branches are named by `CODE`.
- **The code-reviewer PEs follow a test budget, and the skill caps concurrent suite-running PEs (`code-reviewer` v2.11.0, marketplace 1.31.0).** Every PE re-ran its full Pass 2 — `go test ./... -race`, `npm ci && npm test`, `cdk synth` for every stack — at a SHA whose pre-push hook had already run those suites. The skill also dispatched every matching PE at once. On a 14-core, 36 GB laptop, parallel reviews alongside agent pushes helped drive the machine out of memory (corebizy #2179).
  - The skill derives `TEST BUDGET: none | targeted | full` for each PE from author receipts. `targeted` requires a passing receipt, at the reviewed SHA, for every test command of that stack; a failing receipt forces `full`.
  - Round 2 and later rounds pass a `FIX DIFF` and default to `targeted`.
  - pe-go, pe-vue and pe-aws-infra gain § Test Budget:
    - `targeted` cites the receipts, still runs the static checks no receipt names, and allows at most 3 narrow runs, each on one package or file;
    - every budget reports `test_budget` and `pass2_evidence` in the YAML, which the report template's new Test Evidence section records.
  - `npm ci` is skipped only when `node_modules` exists and `package.json` and `package-lock.json` are unchanged.
  - PEs no longer hand-start database containers.
  - pe-aws-infra reads templates from the Test Commands synth rather than synthesizing each stack again, and synthesizes prod only when a stage-conditional grep matches.
  - `multi_pe` dispatches suite-running PEs in batches of `settings.max_parallel_pes`, default 2.
  - pe-governance and pe-devtools are uncapped, since both run lint-only Pass 2s. pe-devtools is also left unbudgeted, a deliberate departure from #15. (#15)

### Fixed
- **The code-reviewer and init-project READMEs name both import forms (`code-reviewer` v2.10.3, marketplace 1.30.3).** The skills treat a `CLAUDE.md` of only `@AGENTS.md` or `@./AGENTS.md` lines as import-only, but the READMEs named just the first. A repo using the relative form would follow the `AGENTS.md` path while its README said otherwise.

### Added
- **init-project writes the Stack Map to `AGENTS.md` when that is the project's instruction file (`code-reviewer` v2.10.2, marketplace 1.30.2).** It always targeted `CLAUDE.md`, so in an `AGENTS.md`-only repo it put the Stack Map in a new `CLAUDE.md` — and under Claude Code's default `instructionFiles` mode a `CLAUDE.md` stops `AGENTS.md` from loading at all. Phase 4 now resolves `target`: an existing Stack Map is updated where it lives (`CLAUDE.md` first, matching code-reviewer's read order); otherwise `AGENTS.md` when it exists and `CLAUDE.md` is absent or only imports `@AGENTS.md`; otherwise `CLAUDE.md`, as before.
- **code-reviewer routes from an `AGENTS.md` Stack Map (`code-reviewer` v2.10.1, marketplace 1.30.1).** Selection Priority read only `CLAUDE.md`, so a repo governed by `AGENTS.md` alone — its Stack Map included — fell through to file-pattern matching and generic test commands. Step 2 now takes the first `## Stack Map` table in the repo-root instruction files, `AGENTS.md` before `CLAUDE.md`. When both exist, `CLAUDE.md` goes first unless every non-blank line of it is an `@AGENTS.md` import. `.code-reviewer.yml` still outranks both.
- **`pe-governance` reviews `AGENTS.md` (`code-reviewer` v2.10.0, marketplace 1.30.0).** Claude Code 2.1.281 loads a project's `AGENTS.md` wherever it would load `CLAUDE.md` when the project has no `CLAUDE.md`, so an `AGENTS.md` is governance the model reads every session. `**/AGENTS.md` joins `**/CLAUDE.md` in pe-governance's file patterns, its audience and structural checks, and its Pass 5 cross-file grep, and in the matching rows of the code-reviewer PE table and init-project's detection table and Stack Map template. A `CLAUDE.md` that only imports `@AGENTS.md` is exempt from the structural check, which would otherwise demand a project description from a one-line file.

### Fixed
- **issue-manager `create` duplicated or wiped an epic's Story Breakdown (`issue-manager` v1.0.7, marketplace 1.29.9).** The section regex ended on `\Z`, which JavaScript reads as a literal `Z`, not end-of-input. When the breakdown was the epic's last section, it never matched and a second, flat breakdown was appended. When it did match, the list was regenerated from `.github-state.json` as all `- [ ]`, dropping checked items, phase subheadings and hand-written titles. Either result was then pushed to the GitHub epic. The anchor is now `(?![\s\S])`, and the heading matches with a suffix, trailing space or CRLF, any of which also duplicated the section. Existing lines are kept as written, only children not yet referenced are appended, `init`/template placeholders are replaced, and GitHub is not edited when nothing changed. The GitHub push now happens before the local write, so a failed push leaves the file unmerged and the next `create` retries rather than finding nothing to do. SKILL.md step 7 tells the model to file appended lines under their phase and push the epic with a scoped `update`. 12 `node:test` cases, 5 of which fail on the old algorithm; CI runs them with a floor, since `node --test` counts an empty file as one passing test.

### Changed
- **round-5 remediation: two shapes the guard chain still mishandled (`plugin-janitor` v0.1.9, marketplace 1.29.8).** A non-string `installPath` — an object, a list, a number, a boolean — passed the `if not raw` emptiness check, because all of them are truthy, and reached `Path(raw)`, which raised a bare `TypeError` traceback rather than the schema-drift exit every other unrecognised shape produces. Nothing was ever deleted, so this was only a broken contract, but a registry whose `installPath` became an object is precisely the drift that message exists for. It now exits like the rest.
  - The relative-path guard added an hour earlier was itself too broad: `~/...` is not absolute either, so one such entry hard-exited before any report and disabled the tool outright, where the previous version had reported it dangling and carried on. `~` names the home directory unambiguously, so it is expanded and then treated like any other absolute path. What remains relative after expansion still aborts.
  - 47 -> 49 tests.
- **a relative `installPath` deleted a live install, silently (`plugin-janitor` v0.1.8, marketplace 1.29.7).** Found by continuing to attack the round-4 fix rather than by any reviewer: a relative path resolves against the process working directory, so whether an install looked reachable depended on where janitor happened to be run from. Alone it was harmless — the reachability guard refused the run. Beside a single absolute entry it was not: something *was* reachable so the guard stayed quiet, the relative entry's live install was classed stale and deleted, and the self-check stayed silent too, because that path had already been counted as dangling and was therefore excluded from the "did I just delete something live" comparison. Exit 0, no warning. Every earlier probe of this shape had used a single-entry registry, where the guard masked it — the blind spot was in the test matrix, not only in the code. An `installPath` is absolute; a relative one is a shape this tool does not recognise, and now aborts like every other unrecognised shape. 46 -> 47 tests.
- **round-4 remediation: the identity fix could delete what it could not identify (`plugin-janitor` v0.1.7, marketplace 1.29.6).** `ident()` returns `None` when `stat` fails, and `None` was filtered out of `installed_ids` — but the filter protects the set and the *predicate* is what decides. `ident(v.path) not in installed_ids` is true for `None`, so a version that could not be stat'ed between the directory walk and the staleness test fell straight through to stale and `--yes` deleted it, with `THIS IS A BUG — janitor removed a live install` printed afterwards. Reproduced by failing `stat` for exactly one live install's path, with a second reachable install present so the unreachable-registry guard could not mask it. Reachable in practice through a transient failure — `ESTALE` on a network home, an autofs timeout, a concurrent `marketplace update` — since `is_dir()` and `os.stat` are the same syscall, so this is a race rather than a steady state. Not knowing what a directory is cannot be grounds for removing it: the test is now `(i := ident(v.path)) is not None and i not in installed_ids`.
  - The identity change had also quietly narrowed two path forms, both found by re-running the full matrix rather than by reading. `os.stat` cannot walk through a missing intermediate component, so an `installPath` of `<cache>/mk/nothere/../keep/1.0.0` — which the string comparison normalised lexically — failed to stat, was classed dangling, and the reachability guard then refused the entire run over one entry. `ident()` now resolves before stat'ing, and the dangling classification tests the resolved path rather than the raw one, which is what every other comparison in the file already used.
  - 44 -> 46 tests. The guard matrix is now eleven path forms — absolute, differing case, trailing separator, `..`, `/.`, live-beside-dangling, all-dangling, relative, tilde, empty string, no entries — each asserting four things at once: whether the run was refused, that the live install survived, that a genuinely stale version still went, and that the self-check never fired.
- **round-3 remediation: janitor decided staleness by spelling, and deleted a live install because of it (`plugin-janitor` v0.1.6, marketplace 1.29.5).** Reported as awareness-only because it predates this work and reproduces identically two commits back — fixed anyway, because the failure is a deleted install on the filesystem this most often runs on. macOS is case-insensitive by default, so a registry recording `.../cache/MKT/plug/1.0.0` for a directory on disk at `.../cache/mkt/plug/1.0.0` passes `is_dir()` — the install is reachable and the new guard is correctly silent — and then fails `str(...resolve())` equality, so the version is classed stale and removed. The self-check catches it and says `THIS IS A BUG`, which is true, and says it after the deletion. Staleness is now decided by `(st_dev, st_ino)`, which settles case, symlinks, trailing separators and `..` in one move rather than four. 41 -> 44 tests; the guard matrix was re-run across all nine path forms to confirm identity did not make everything look installed.
  - The round-1 entry above named `--allow-empty-registry` as the escape hatch and the round-2 entry announced renaming it. Nothing here has been released, so this whole block is one release note and a reader would have met two names for one flag; it now names only the one that exists.
  - One more justification paragraph cut from janitor's SKILL.md — the table row directly above it already stated the same behaviour verbatim.
- **round-2 review remediation — 1 HIGH, 3 MEDIUM, 3 LOW (`watchwith` v1.0.3, `plugin-janitor` v0.1.5, marketplace 1.29.4).** Round 2 existed to confirm the round-1 fixes; it found that one of them was incomplete and that two of them introduced new defects. Both reviewers reproduced the HIGH again, independently, on a fix that had already been shipped.
  - **HIGH: the round-1 guard tested the wrong invariant.** It refused when the registry named *no* installs. A registry that names sixteen, all of whose paths point at a home directory that has since been renamed, parses fine, passes the shape validation, and is equally useless as a reachability oracle — every version on disk looks unreachable and `--yes` took the whole cache, `exit 0`, `verified: 0/3 installs intact`. The same hole swallowed a relative `installPath` and an unexpanded `~`. The test is now whether *any* install resolves to a directory that exists: `reachable = live - dangling`. This is a moved cache, a restored backup, or a changed path scheme — not a hypothetical.
  - **MEDIUM: restoring stage 4's accumulators broke the guard above them.** `if the user asked a question: answer inline, ask nothing` became a bare `if` with the accumulator falling through, so a question-asker accumulated both rows and `AskUserQuestion` fired one line under the words "ask nothing". Now an `else`.
  - **MEDIUM: consolidating the span question made it unreachable in the only case that needs it.** Whether a page is wanted is unknown while the page question is still open, so `if a page is wanted: open += "which span"` never fires on the path where the user says nothing, answers both rows, and picks a published Artifact. The span is asked again after that answer comes back — which is what the round-1 text did before it was folded into one call.
  - **MEDIUM: the registry table said "abort" four times for two different behaviours.** Rows 1-3 abort on every path; row 4 aborts only on `--yes` and still prints the report. Measured, then stated.
  - LOW: a benign schema addition aborted with a bare "refusing to guess", which reads as a bug in the registry rather than a tool a version behind the format — it now says which; "the notes" collided with the `summary / notes` artifact and `docs/notes/` in the same stage, so the gate names stage 3 instead of a noun; two justification paragraphs went, one folded into the comment it explained and one deleted as a duplicate of a comment in `janitor.py`; `--yes` stopped being documented twice; janitor's resolver regained the `find ~/.claude/skills` fallback watchwith has, for parity on a manual install.
  - 39 -> 41 janitor tests: the all-dangling registry, and one resolvable install being enough to proceed so the guard cannot fire on the common case of a healthy registry that merely also carries a dangling entry.
- **round-1 review remediation — 1 HIGH, 6 MEDIUM, 4 LOW (`watchwith` v1.0.2, `plugin-janitor` v0.1.4, marketplace 1.29.3).** Full findings in `docs/code-reviews/watchwith-rename-and-janitor-code-review.md`.
  - **HIGH: a registry that parsed but named no installs deleted the entire plugin cache.** `installed()` aborted on unreadable and non-dict, but `data.get("plugins") or {}` turned `null` into empty and `for entry in entries or []` silently skipped a dict- or string-shaped entry, so `live` came back empty, every version looked stale, and `--yes` took all of them — with `exit 0` and `verified: 0/0 installs intact` printed as success, because the self-check is vacuous exactly when the bug fires. Reproduced on four shapes against the real schema. The shape is now validated and every unrecognised form exits; separately, an install-less registry beside a populated cache is refused, because that state is what "the user uninstalled everything" looks like and equally what "this tool can no longer read the registry" looks like, and only the second is unrecoverable by the person who would have to notice. `--allow-unreachable-registry` is the escape hatch, deliberately its own flag rather than a widening of `--yes`, and gated below the dry run so the plan stays visible either way. Found independently by both reviewers, neither by reading.
  - **MEDIUM: janitor swept directories it said in the same breath it would not touch.** `_holds_only` is vacuously true on an already-empty directory, so a dangling entry's `<plugin>` directory went while the run printed "janitor does not touch these". Directories some `installPath` still points into are now left alone, which makes the report and the behaviour agree; genuinely unclaimed litter still goes.
  - **MEDIUM: janitor's own documented command never ran.** `JAN="$CLAUDE_PLUGIN_ROOT/skills/..."` expands to `/skills/...` when the variable is unset, which it is in the Bash calls a skill's commands actually execute through — measured, not assumed. Every successful run this session used a hand-resolved absolute path instead. Now falls back to the registry resolver watchwith has always used, and fails loudly rather than silently. The review initially framed this the other way round, as watchwith carrying a redundant reimplementation; measuring the variable inverted it.
  - **MEDIUM: stage 4 swallowed the page question again.** `395dee9` split shape and page into independent accumulators; `bad0352` collapsed them back into one predicate and deleted the sentence explaining why they were separate, so a post-scribe "now write me notes" answered the shape and the page question never fired — the exact defect `395dee9` existed to prevent. Accumulators restored, with the span question folded into the same call.
  - **MEDIUM: `index --json` documented two fields that do not exist.** `pruned` is a survivor of the `--frames-only` era removed in 0.7.0; `reclaimable` is a real key in *janitor's* JSON, carried across. The real keys, measured: `channel, url, duration, bytes, last_used, path`.
  - **MEDIUM: the spec quality gate and the universal `Watch:` rule were stranded inside `### A page to look at`.** Neither is about pages — the first governs specs, the second governs every artifact — so a model that skipped the subsection because no page was wanted skipped the citation rule with it. Both lifted to stage 4 top level.
  - **MEDIUM: "the scribe" meant two things, and the wrong one inverted stage 4's gate.** Read as `BUNDLE.md`, "before the scribe existed" is satisfied the moment `build` finishes, so every post-build instruction counts as an answer and the gate collapses to always-honour. Stage 4 now says "the notes"; the library holds bundles. This is 0.3.0's LOW-005 returning with a consequence attached — the rename was supposed to free the word.
  - LOW: a refused removal left the printed plan unfulfilled with nothing reconciling it; the two remaining bare invocations in the stage 2 table gained their `"$PY" "$SC"` prefix; "the rows further down" now names the table it means, which the span table had come to sit in front of; janitor's flag list stopped documenting `--yes` and `--json` twice.
  - 31 -> 39 janitor tests. Each new one covers a failure reproduced first: every unrecognised registry shape, the install-less refusal and its escape hatch, a dangling entry's directory surviving, unclaimed litter still going, and a plan reconciled after a refusal.
- **every plugin has a `README.md` at its root, and the repo README links to them (marketplace 1.29.2).** Six of seven had no plugin-level documentation at all — `code-reviewer` and `watchwith` had one a level down under `skills/`, and `init-project`'s README had been linking to `../../README.md`, a plugin-root file that never existed. The new ones are usage and tips: how to invoke the skill, what to say to it, and the things that are not obvious until you have been bitten by them — that `extract` should write a file rather than flood the context, that `create` is idempotent but `update` is the command once issues exist, that `.design/` lives beside the `package.json` it belongs to and not at the repo root, that a `plugin-janitor` run aborts rather than guessing when the registry is unreadable.
  - Audience is a human reading GitHub, which is the opposite of `SKILL.md` and worth stating: these files are never loaded into a model's context, so they are written to be read rather than to be cheap. Design rationale stays where it already lives — the `skills/*/README.md` files keep the measurements and the rejected approaches, and the plugin README links to them.
  - The root README stops duplicating them. It had carried a bullet list per plugin that drifted out of date, was missing `plugin-janitor` entirely, listed four of seven plugins under Installation, and shipped a repository tree with neither new plugin in it. It is now an index: one table row per plugin pointing at its README, install and update commands for all seven, a table of which plugins need `gh`/`node`/`ffmpeg`/Playwright, and a structure tree written as the shape a plugin takes rather than an enumeration that goes stale on the next one.
  - `## Adding a New Plugin` gains the README step, so the next plugin does not repeat this.
- `plugin-janitor` (v0.1.2, marketplace 1.29.1): **it swept the versions and left the shelf.** Removing a plugin's last version leaves the `<plugin>` directory those versions lived in, empty — and `versions()` only names things exactly three levels under `cache/`, so no later run would ever mention it again. Found by running it: the screenscribe to watchwith rename removed two versions and left `cache/lafollett-labs-claude-plugins/screenscribe/` behind as a hollow shell, which is the same stale cache entry the tool exists to remove, in the one shape it could not see. `<marketplace>` directories have it too, when their last plugin goes.
  - The sweep is `rmdir`, never `rmtree`, and that is the safety property rather than a stylistic preference: a directory still holding anything — a stray file, a symlink, a version whose removal was refused — cannot be taken, so an error in the arithmetic above costs a printed refusal instead of a plugin. A depth check bounds it from the other side, refusing the cache root and anything deeper than `<marketplace>/<plugin>`.
  - Directories that were already empty before the run count too. They got that way by the same route, and nothing else was ever going to name them.
  - The dry run predicts them rather than discovering them mid-delete, and no-stale-versions no longer short-circuits past them. `--json` gains an `emptied` array. 13 tests (18 -> 31), covering the stray file, the symlink, the surviving sibling version, the cache root, and a `prune` call aimed outside the cache entirely.
  - SKILL.md said deletion was limited to directories exactly three levels under `cache/`. That is now false, and a governance file that describes a narrower blast radius than the tool has is worse than one that says nothing.
- **`screenscribe` is now `watchwith` (v1.0.0, marketplace 1.29.0).** The old name described the mechanism — sample the screen, scribe what it said — and the mechanism is the least interesting part. The capability is that a model which cannot see or hear gets handed a facsimile dense enough to learn from: a frame per second, each one married to the words spoken over it. `watchwith` names that. It also survives being said out loud, which the previous name did not.
  - The plugin, the skill, the script and the tests all move: `/screenscribe:screenscribe` becomes `/watchwith:watchwith`, `screenscribe.py` becomes `watchwith.py`, `$SCREENSCRIBE_BUNDLES` becomes `$WATCHWITH_BUNDLES`, and the bundle root moves from `~/.screenscribe/bundles` to `~/.watchwith/bundles`.
  - **No legacy fallback reads the old root.** A permanent `if the old path exists` branch is cruft paid for on every invocation to serve a one-time move. Bundles carry no absolute paths — verified across four bundles totalling 640 MB, zero hits for a home-directory prefix in `meta.json` or `BUNDLE.md` — so `mv` is the whole migration. The venv is the exception and cannot move: its shebangs and `pyvenv.cfg` hard-code the old prefix, so it is deleted and `bootstrap` rebuilds it, which is what `bootstrap` already existed to do.
  - Version resets to 1.0.0 rather than continuing 0.7.8. The identity is new, and eight releases and two review rounds is past the point where a leading zero is honest about the stability on offer.
  - CHANGELOG history and `docs/code-reviews/screenscribe-*.md` keep the old name. Those entries and those reviews describe releases that shipped as `screenscribe`, pinned to the SHAs they were written against; rewriting them would make the log lie about what happened. Only `docs/plans/` — live work, not a record — was renamed.
  - Fixes LOW-005 from the v0.3.0 review as a side effect: `the scribe` named BUNDLE.md, pipeline step 3 and stage 3 at once, an overload the plugin name was feeding. With the plugin named for watching, `scribe` is free to mean only the stage-3 verb, and `Watch:` citation lines now echo the plugin instead of competing with it.
- `screenscribe` (v0.7.8): **the user is not the reader.** They have usually watched the video already — the point is to teach a session that has not, and to accumulate notes worth coming back to. Stage 3 now says to write for a later session with no memory of the video rather than a recap for the person who shared it: keep the mechanism, the syntax, the numbers and the exact commands; cut "the speaker explains that…" and say what was shown. The frontmatter description picks up the same case, so a request to add an already-watched video to a growing set of notes triggers the skill.
  - A page needs a span, and stage 4 was not asking for one. It now asks a second time when a page was chosen without one, offering the screen-share segments (the default — where the payload is), a range the user names, or the whole video for short ones, with the 12 MB publish ceiling stated where the choice is made.
- `screenscribe` (v0.7.7): **the stage 3 to stage 4 boundary is always a stop.** Previously the skill only asked about what to produce when the user had not already said. But what the user said before the scribe existed was a guess: they had not seen the frames yet, and neither had the model. "Scribe this and write me notes" answers a question nobody could answer at the time it was asked. An instruction now counts as an answer only if it was given with the scribe in hand; otherwise both questions are asked in one `AskUserQuestion` call, including the one the opening message appeared to settle.
  - A third branch guards the case this would otherwise have broken: when the user asked a question rather than for an artifact, the answer is inline and nothing is asked. That rule already existed further down the section and is now the first branch instead of a sentence duplicating it.
  - Stage 3 says to report what was found, not just how many frames were read — that report is what the stage 4 question is asked against.
- `screenscribe` (v0.7.6): **the page question fires independently of the shape question.** v0.7.3 put both behind one branch — `if the user named what they want: build exactly that` — so "write me notes on this video" answered the shape and silently skipped the page entirely. They are two decisions and naming one does not answer the other: whether the artifact is a spec or a summary says nothing about whether a page should come with it. Stage 4 now collects whichever are open and asks them in a single `AskUserQuestion` call before writing anything, so the post-processing choice is offered even when the shape was named up front.
  - The page section stopped contradicting itself. It ended with "Then publish it with the Artifact tool" while the table above it said the destination was the user's call — a leftover from before the local-file option existed. The destination is now read off the answer rather than asked a second time, which also removes a round trip.
- `screenscribe` (v0.7.5): **`index` shows a CUES column, and says when a bundle has none.** `fetch_subtitles` is deliberately non-fatal — YouTube rate-limits the caption endpoint far harder than the media one, and two builds died on HTTP 429 there before it was made recoverable — so a build can finish with every frame and no transcript. Nothing downstream said so, and a bundle whose whole premise is pairing frames with the narration spoken over them is worth flagging before someone reads it and concludes the video was silent. `none` in the column, a footer line naming the cause and the fix, and `cues` in `index --json`. SKILL.md tells the model to say so before reading such a bundle rather than after.
- `plugin-janitor` (v0.1.1): `argument-hint` in the frontmatter, matching screenscribe.
- `screenscribe` (v0.7.3, marketplace 1.28.1): the skill declares what it takes and asks before it emits.
  - `argument-hint` in the frontmatter: a YouTube URL, a bare video id, a video already scribed, or nothing. `build` accepts a URL and a bare id equally — verified against yt-dlp, both resolve to the same id — so pasting the URL straight from the address bar needs no conversion, which is the common case.
  - A `## The argument` section routes it: a name already in the index starts at stage 2, a URL or id starts at stage 1, and anything else starts at stage 3 authoring from the idea. It sits below `## Script Location` because it invokes `$PY`/`$SC`, which that section binds.
  - Stage 4 now calls `AskUserQuestion` when the user has not said what they want, instead of picking an artifact shape for them — one call covering both the shape and whether a page is wanted.
  - The page section names its destination as a choice rather than assuming publication: a local HTML file in the bundle, or a published Artifact. The page embeds another author's frames, so publishing is republishing; the local file is the default when the answer is unclear.
  - Two conditionals in the new sections were written as prose and are now pseudocode: the argument that carries both a video and an instruction, and the fallback to a local file when the page destination stays unclear. The argument block also had the branches in the wrong order — the video/instruction split has to happen before the routing that consumes it.
  - `disable-model-invocation` was considered and deliberately not set. Screenscribe's citation discipline depends on a later session auto-triggering on a `Watch:` span it finds in a spec; disabling that would leave it working from the prose summary, which the same section forbids.

### Added
- **`plugin-janitor` (v0.1.0, marketplace 1.28.0): a new plugin.** `/plugin marketplace update` fetches the whole marketplace repo, then copies each plugin whose version changed into `cache/<marketplace>/<plugin>/<version>/`. It copies; it never sweeps. Measured on one machine: 72 version bumps across six plugins, every one of them still a directory on disk unless someone removed it by hand.
  - `installed_plugins.json` records one `installPath` per installed plugin, so reachability is decidable: a version directory no `installPath` resolves to is dead. Janitor removes exactly those.
  - Dry run by default; `--yes` deletes; `--json` reports and never deletes. Stdlib only, so it runs on a bare `python3` before any venv exists — the machine whose plugins are broken is the one this runs on.
  - Deletion is limited to directories exactly three levels under `cache/`, symlinked version directories are skipped rather than followed, `remove()` re-derives that shape instead of trusting its caller, and a missing or unparseable `installed_plugins.json` aborts the run — without it every version looks unreachable.
  - It also reports plugins registered as installed whose directory is gone, and does not touch them. Found one such entry on the author's machine.
  - 18 tests. One of them caught a real defect before the first run: the post-delete self-check recovered a path by re-parsing its own display string, so a *pre-existing* dangling install was reported as "janitor removed a live install" wherever the raw and resolved paths differ — `/var` vs `/private/var` on macOS was enough. Dangling entries are now carried as structured records, not re-parsed text.

### Fixed
- `screenscribe` (v0.7.2, marketplace 1.27.2): `prune`'s one-line help still read "evict frames, keeping the scribe" — the behaviour removed in v0.7.0. It is the line `--help` shows for the subcommand, so the only description of `prune` a user sees without drilling in described the wrong command.
- `screenscribe` (v0.7.1, marketplace 1.27.1): `assets/spec-template.md` told an agent to re-open a cited span with `window <video_id> 12:04-14:30`, which argparse rejects — `window` takes `start` and `end` as two arguments. The hyphenated form is correct for the `Watch:` citation and wrong as a command, and the template used it for both, so every agent following it hit "the following arguments are required: end". Carried as INFO-002 since the v0.3.0 review; verified failing, then fixed.

### Removed
- `screenscribe` (v0.7.0, marketplace 1.27.0): **`prune --frames-only` is gone.** It evicted a bundle's frames and kept its scribe, on the argument that the scribe is 0.05% of the bytes. That argument was real and beside the point: it was never asked for, and a bundle that exists as half of itself made every consumer reason about a scribe describing frames that were not there. Across two review rounds it generated five findings — a stale `BUNDLE.md` claiming a missing frame meant the screen was unchanged (MEDIUM-004), the grep path having no recovery for that state (MEDIUM-005), the `-` column over-claiming (LOW-006), a window where a crash destroyed the scribe after the frames were already deleted (R2-002), and a banner displacing the document title (R2-003). None of the machinery survives: `mark_scribe_pruned`, `pruned_note`, `PRUNED_MARK`, the `pruned` key in meta.json, `Entry.pruned`, `Entry.reclaim`, `gain()`, the zero-gain filter in `prune_targets`, the `pruned` column in `index`, and the `pruned`/`reclaimable` fields in `index --json`.
  - `prune` now has one behaviour: it removes the bundle directory. A pruned video is gone from the library and comes back by building it again.
  - `require_frames` no longer distinguishes an evicted bundle from a broken one, because only one of those can happen now.
  - 13 tests removed as dead (249 -> 236); the suite is green on both interpreters.

### Fixed
- `screenscribe` (v0.6.1, marketplace 1.26.1): **round-1 review of the library layer — one HIGH and seven MEDIUM, all remediated.** Every finding was reproduced by execution before it was fixed, and each carries a regression test that covers the reproduced failure.
  - **HIGH — `prune --yes` deleted directories that were never bundles.** `library()` accepted any directory holding a JSON object named `meta.json`, and `drop()` then `rmtree`'d it. `meta.json` is one of the most common filenames on a developer's disk. Reproduced by destroying an npm-shaped package (`index.js` included) and a photo folder through a `--root` pointed at an ordinary directory; the only tell on screen was an empty TITLE column. A bundle now also requires the `BUNDLE.md` that `build_bundle` writes on every build, plus a `meta` naming the video, and `drop()` re-derives that signature rather than trusting its caller. The old test looked like it covered this: it rejected `.DS_Store`, `_staging` and `notes.txt` — every one of them for *lacking* a `meta.json`, so the predicate had never met a directory that had one.
  - **MEDIUM — a pruned bundle's scribe kept asserting its frames existed.** Every `BUNDLE.md` says "a missing frame means the screen was unchanged, NOT that nothing was on screen. Read the nearest earlier frame." `drop(frames_only=True)` rewrote `meta.json` and never the scribe, and `BUNDLE.md` is written in exactly one other place — build time — so a pruned bundle kept that claim until it was rebuilt. Since the grep path reaches the file without passing `window`'s guard, nothing else would have corrected it. Reproduced on a copy of a real bundle: byte-identical after pruning, first `FRAME` pointer dead. `prune` now swaps that note for one naming the rebuild command. Raised by `pe-governance` as a cross-file note from a file it was not asked to review.
  - **MEDIUM — the lazy-frame-walk optimisation did not exist.** `cmd_search`'s comment claimed frames were walked only for a bundle that matched; `library()` had already walked every bundle's frames via `dir_bytes` before a single comparison ran (instrumented: 6 walks for 3 bundles). `search` never uses the byte counts. Sizes are now measured on first access, so `search` and the name resolver touch no frames at all — verified by a test that fails if `os.walk` is called during a search.
  - **MEDIUM — `search --limit` printed bundle headers with no rows under them**, which reads as "matched, nothing to show". Matching and rendering are now separate passes: counting is cheap and happens for everything, so the limit stops the rendering without making the "N more" figure a lie. The hint now names `--limit 0`.
  - **MEDIUM — network-derived titles reached the terminal unsanitised.** `clip()` normalised whitespace via `str.split()`, which drops `\r` and `\n` but not `\x1b`. The surface is `prune`'s dry-run plan: the text a person reads before authorising a delete, where ANSI erase and cursor sequences can rewrite rows. Control characters are now stripped. Same untrusted-title class as the v0.3.1 HTML-injection fix.
  - **MEDIUM (SKILL.md) — the grep path had no pruned-bundle recovery.** Stage 2 leads with `grep "$BUNDLE"` and stated the missing-frame rule unconditionally, while the new pruned guidance was wired only into `window`. A model that grepped a pruned bundle got dead paths and was then told the screen had not changed, with no exit.
  - **MEDIUM (SKILL.md) — the Library table handed out three copy-paste `--yes` commands** while the guardrail twenty lines below said to print the plan and stop. The table is the faster-matching form, so a model routing on "one video gone" would delete before parsing the guardrail. `--yes` now appears once in the file, in the guardrail.
  - **MEDIUM (SKILL.md) — `--root` was undocumented**, so bundles built with the `-o` flag Stage 1 sanctions were unreachable by `index`, `search` and `prune`. Verified: `--root` appeared zero times in the file.
  - Ten LOW: `drop()` reported and continued instead of exiting mid-loop (a containment refusal used to abandon a prune half-applied and unsummarised); `search -C` no longer repeats context shared by adjacent hits; a cue carrying `text` but no `start` is skipped rather than raising a bare `KeyError`; "the first one given wins" was false in both SKILL.md and the `prune_targets` docstring — precedence is fixed (`--id` > `--older-than` > `--keep` > `--over`), not argument order; "`-` means the frames were pruned" over-claimed; "any words from the title" implied token matching where `matches()` is a contiguous substring test; the "do NOT work from the prose summary" guardrail had lost its first branch to an inserted `elif`; and the section shed its design-justification prose and a triplicated routing table while gaining `--json`, `--root` and `--limit` — 72 lines to 62 covering strictly more.
  - 24 regression tests (220 -> 244).
- `screenscribe` (v0.6.2, marketplace 1.26.2): **round-2 review — three defects, every one of them in the code written to fix round 1.** SKILL.md was approved with no HIGH or MEDIUM; the Python was not.
  - **A matching cue printed without its `>` marker.** The context de-duplication added in v0.6.1 keyed the marker on the loop index, so two hits closer together than `--context` shared a window and the second was rendered as the first's context — visually identical to a line that never matched, while the footer still counted it. The v0.6.1 test passed throughout: it counted occurrences and never asserted the markers, written to confirm the fix rather than attack it. Now keyed on membership in the match set, with two tests asserting that marker count equals reported hit count.
  - **`mark_scribe_pruned` could lose the scribe.** It overwrites `BUNDLE.md` after `drop()` has already deleted the frames, so a partial write destroyed the one copy of the artifact the design calls permanent. Every other `write_text` in the file creates a file whose source still exists. Now a temp file plus `os.replace`.
  - The pruned banner was prepended above the `# heading` on bundles built before the note was named; it now goes after it, so a scribe still opens with its title.
  - From `pe-governance`: a `(title)`-tagged search hit legitimately prints a header with no rows — the exact shape round 1 called confusing — now documented; and the `index --json` comment named three of its extra fields rather than four.
  - 5 regression tests (244 -> 249). Round-1 verdict of BLOCKED cleared.

### Added
- `screenscribe` (v0.6.0, marketplace 1.26.0): **library maintenance — `index`, `search`, `prune`.**
  - **`index`** — every bundle in the library: id, frames on disk, size, length, last read, title, with a reclaimable-bytes total. `--json` for the machine-readable form, which carries the URL each bundle was built from.
  - **Naming a video.** Every command that takes one — `window`, `artifact`, `prune --id`, `search --id` — accepts the id, the URL in any shape, or any words from the title or channel, matched case-insensitively. An exact id beats a title that happens to mention it, and an ambiguous name is refused with the candidates listed rather than guessed, because `prune` deletes and a guess there deletes the wrong video. `index` needs no maintenance: it scans the bundle root, so a new `build` appears in it with no bookkeeping and there is no list file to fall out of step.
  - **`search <term>`** — one grep across every scribe. Each hit prints the timestamp and `frames/HH-MM-SS.jpg` for the frame that was on screen when that line was spoken (the last frame sampled at or before the cue, because dedupe means cues rarely land on one exactly). `-C N` for surrounding cues, `--id` to restrict, `-e` for a regex, `--limit` to bound the output. Fixed-string and case-insensitive by default.
  - **`prune`** — removes bundles: frames, scribe, directory. Selectors do not combine, first given wins: `--id`, `--older-than DAYS`, `--keep N`, `--over SIZE`, defaulting to `--over 2G` with least-recently-read pruned first. **Dry run unless `--yes`.**
  - **`prune --frames-only`** — the cache-eviction mode. A bundle is two things with a 2000:1 size ratio: the scribe (`BUNDLE.md` + `meta.json`, tens of KB, holding the transcript and the URL it was built from) and the frames (~5 MB per minute). Measured across three bundles: 156 KB of scribe against 300 MB of frames, 0.05%. So evicting only the frames reclaims essentially all of the disk while the video stays searchable and rebuildable from its URL.
  - v0.4.0 had these two the wrong way round — `prune` evicted frames and `--purge` removed the bundle — which inverted what "prune a scribed video" means. Corrected here, one commit later; `--purge` is gone.
  - `window` and `artifact` now record a read (`.last_used`, so LRU reflects reading rather than only building) and, on a pruned bundle, exit with the literal `build <url>` command that restores it — recoverable failure, named as one, instead of an empty span that reads as "nothing was on screen".
  - Frame-timestamp parsing was duplicated across `emit_window` and `frames_in_span`, which is how the artifact filter drifted from the window filter in v0.3.0. Search would have been a third copy; all three now go through one `bundle_frames` reader.
  - 49 tests (155 -> 204), including the two defects found by running the new code against the author's real library: `.DS_Store` sitting in the bundle root (a bundle is now a directory holding a readable meta.json *object* — nothing else is listed, and emphatically nothing else is deleted), and `prune --keep 0` re-selecting an already-stripped bundle, printing bytes freed that no eviction produced and never settling on "nothing to prune".

### Fixed
- `screenscribe` (v0.3.1, marketplace 1.23.1): **round-1 code review of the artifact subsystem — one HIGH and six MEDIUM, all remediated.** That code shipped unreviewed in v0.1.0 and had been carried as known debt through two releases; this is the first time anyone looked at it, and every finding below was reproduced by execution before being fixed.
  - **HIGH — HTML injection via the video title.** `build_artifact` substituted the title into `<title>__TITLE__</title>` by raw string replacement. A bundle whose title is `</title><script>alert(document.domain)</script>` produced that script tag live in the output, in a page the skill then tells you to publish. The title is network-derived third-party metadata from the same source that already required `safe_dest()` after a real path traversal. Now escaped with `html.escape(..., quote=True)`. The JSON payload never needed it — the template assigns every field with `textContent` and `</` is neutralized — so this was the one place raw substitution survived.
  - **MEDIUM — narration inside the span silently dropped.** Rows paired cues with `f.ts <= c.start < nxt`, so anything spoken before the *first surviving frame* matched no row and never reached the page. Reproduced: frames at 10/15/20s, span 0-30, narration at t=3 absent with no warning. Row 0 now reaches back to the span start. This is content loss on an artifact whose only purpose is pairing narration with the screen it was spoken over.
  - **MEDIUM — the link filter ate the technical links it exists to protect.** `LINK_NOISE` substring-matched the whole URL: `"amazon."` dropped `docs.aws.amazon.com/lambda/...` and `"x.com/"` dropped `phoenix.com/engineering/blog`. Replaced with `NOISE_HOSTS` matched against the parsed hostname (exactly or as a subdomain), `NOISE_HOST_PATHS` for promotional paths on hosts that also serve real content — which is why `amazon.com` is a path rule and `docs.aws.amazon.com` now survives — and `NOISE_MARKERS` for unambiguous substrings.
  - **MEDIUM — `window_header_estimate` was an unbound name gating a dead branch.** SKILL.md deleted the sentence that bound the term but kept the conditional consuming it, and the branch was unreachable regardless: `emit_window` exits on the size guard *before* printing the header, so that estimate is unobservable without `--force`, which SKILL.md never mentioned. Replaced with the signal the script actually emits, and with an instruction not to reach for `--force`.
  - **MEDIUM — "**any** timestamp maps to `frames/HH-MM-SS.jpg`" was false**, in SKILL.md and in the BUNDLE.md banner. `dedupe` deletes visually-identical frames: measured on bundle `XV2PAHWnJN0`, 339 frames over 415 seconds, so 76 seconds have no file at all; `--fps 2` additionally produces `HH-MM-SS_02.jpg`, which no timestamp derives. The consequence was a wrong inference rather than a failed read — a missing frame means the screen did not change, but a model promised every timestamp resolves reads absence as "nothing was on screen", which is the exact conclusion this plugin exists to prevent. Both files now state the rule and its limit.
  - **MEDIUM — the grep recipes named `BUNDLE.md` with no resolvable path.** Stage 2 makes grep the primary read path, but bundles live at `<root>/<video_id>/` and never in the working directory, so the commands failed on every invocation. `$BUNDLE` is now bound from the absolute path `build` prints on its `[done]` line.
  - **MEDIUM — the untrusted-content guard named a subset of the bundle.** It enumerated "frames and transcript"; `build_bundle` also writes the raw author description verbatim plus 25 extracted URLs, and this release had replaced a bounded read with "read it or grep it" pointing at the section where that description sits. The guard now covers the whole artifact, description and links included.
  - Also fixed from the same review: `$PY` is validated with `[ -x ]` after binding (a noisy `python3` shim would otherwise corrupt it silently three sections later), the first-run bootstrap timeout is called out, the `./bundles/<id>` window form Stage 1 still recommends was restored, costume-prose and a duplicated remedy were collapsed while restoring the dropped `batch in parallel` hint, "the scribe" stopped naming three different things, and README.md's stale venv-then-fallback paragraph was corrected.
  - 8 regression tests (147 -> 155), one per defect, each covering a failure reproduced before it was fixed.
- `screenscribe` (v0.2.0, marketplace 1.22.0): **perceptual dedupe was a no-op on any video with a webcam overlay, and the frames it kept were unreadable in bulk.** Measured on the 58-minute podcast from the previous entry: whole-frame phash retained **99.8%** of the screen-share frames (944 of 946). The cause is not threshold calibration — it is that the metric was measuring the wrong pixels. Two circular face cams sit in the bottom corners of *every* frame, screen-share frames included, and a face moves every single frame, so each one hashed as a new screen forever. The 89.99% retention flagged last release was the same bug seen from the outside. `dedupe` now hashes `HASH_BOX` (the centre 72% x 66%) instead of the whole frame; the full frame is still what gets saved and read, only the similarity decision ignores the corners. Same input: 946 -> 520 frames. `--whole-frame-hash` restores the old behaviour for footage whose edges are the content. The retention warning drops 0.90 -> 0.85 and no longer recommends `--crop`, which never helped here: `--crop` is applied in ffmpeg's filter chain and so discards those pixels permanently, and the cams are overlaid *on* the screen-share rather than beside it.
- Verified by measurement, not by reading: a synthetic static screen with block noise in the excluded corner scores **54-88** apart on a 256-bit whole-frame hash (threshold 10) and **exactly 0** apart on the centre hash. An earlier version of that fixture used scattered single pixels and did not reproduce the bug at all — phash downscales to 64x64 before its DCT, and single pixels average away to nothing at that size.
- `screenscribe` (v0.2.0): **the transcript was a paraphrase, not a transcript.** YouTube publishes two English tracks for an auto-captioned video: `en-orig` ("English (Original)") is the ASR of what was actually said, and `en` is a processed rendering of it. Requesting `en` first returned prose the speaker never spoke — disfluencies and `>>` speaker markers stripped, connectives inserted ("Of course, if you work alone"), acronyms helpfully expanded ("because of what we did with reinforcement learning (RL)" for "because of what we've done during RL"), "publicly traded companies" reworded to "public companies", "series B plus fintech companies" to "fintech startups of Series B and above". Measured on the same 58-minute video: 3333 cues and 61,556 characters against the original's 1980 cues and 71,446 — more cues, 14% less text, and none of it verbatim. A transcript that rewrites the speaker is derived evidence, which is precisely what this plugin refuses to cite and why `--gemini` was cut before release. Languages are now tried `en-orig` -> `en` -> `en-US`, and a test asserts that order. Videos with author-uploaded subtitles have no `en-orig` and fall through unchanged.
- `screenscribe` (v0.2.0): **a rate-limited subtitle fetch no longer destroys the video download.** yt-dlp runs `_write_subtitles` *before* the media download inside `process_info`, so `HTTP 429` on the caption endpoint raised `DownloadError` and killed the entire run — twice in a row on the 58-minute video. YouTube rate-limits `timedtext` far harder than the media endpoint, and the old options asked for three language variants of both the manual and automatic track: up to six hits on the tenderest endpoint per build. Subtitles now download in their own pass after the video, one language at a time stopping at the first that lands, with three attempts and 5s/10s backoff; a failure warns and continues, and the pipeline already handled a bundle with no cues. A transcript is worth much less than the 587 MB video it annotates.
- `screenscribe` (v0.2.0): **the frame classifier hid real content, and now declines to judge when it cannot.** Introduced earlier in this same unreleased version and caught by running the real `build` on a second video rather than by reading the code: on a git tutorial that draws diagrams over blurred b-roll, a **git branch diagram** (Feature/Main with commit nodes) scored 0.1418 and was filed as camera footage — the exact failure this tool exists to prevent. Content drawn over photographic backgrounds lands mid-scale, and there is no valley to cut at: within +/-0.05 of the threshold sit 0.19% of the podcast's frames but 6.89% of that screencast's, a 36x difference. `separates()` now measures that occupancy before the classification is trusted, and when the frames do not fall into two groups `build` says so, records nothing, and every frame is kept and shown — the same path a bundle built before classification existed already took. Otsu's method was measured and rejected for choosing the cut: it picks 0.41 on the podcast, which files a hand-verified screen at 0.243 as camera footage.
- `screenscribe` (v0.2.0): **the shareable page carried the same two defects, in its own copy of the logic.** `pick_for_display` hashed the whole frame, so corner webcams held every frame alive exactly as they did in `dedupe` — 2072 of 2771 frames survived the display cull and the page came out at **94.43 MB against a 16 MB cap**. It now hashes `HASH_BOX` too. Separately, `build_artifact` predated frame classification and never consulted it, so a page spent its byte budget on webcam stills; it now applies the same read-time filter `window` does, with the same fallback to every frame when a span holds no screen. Together: 94.43 MB -> 17.98 MB, 2072 screens -> 377, on the same input. Measured per screen-share segment the page is 0.58-2.11 MB, so a segment is the unit that publishes; a 58-minute video in one page still exceeds the cap and needs `--display-distance` (15.81 MB at 55, 13.35 MB at 70) or narrowing. Found by measuring the real command rather than trusting that the earlier `dedupe` fix covered both call sites — it did not.
- `screenscribe` (v0.2.0): piping a long `build` through `| tail` reports the exit status of `tail`, so a run that died on `DownloadError` was recorded as exit 0. Not a code change — a note for anyone verifying a build.

### Added
- `screenscribe` (v0.3.0, marketplace 1.23.0): **`bootstrap` subcommand — a fresh plugin install now provisions itself.** The skill previously resolved `$PY` to the venv *if it happened to exist* and otherwise fell back to a bare `python3` that had none of the dependencies; `build` then failed with a list of commands for the operator to run by hand and retry. On a fresh install that is the guaranteed first experience. `python3 screenscribe.py bootstrap` creates `~/.screenscribe/venv`, installs `yt-dlp`/`imagehash`/`pillow`/`curl_cffi`, and prints the interpreter path on stdout so SKILL.md binds it directly with `PY=$(python3 "$SC" bootstrap)`. It imports only the standard library, because on a fresh install nothing else is there to import. Idempotent: a second run installs nothing and prints only the path. Self-healing: a package removed from an existing venv is detected and reinstalled, so adding a dependency in a later release does not strand anyone. Optional packages are installed but never fatal — `curl_cffi` failing to build must not block a video — while a missing *required* package after install exits non-zero. `ffmpeg` and `deno` cannot be pip-installed and are reported as warnings with what each absence costs. pip's stdout is redirected to stderr: stdout carries exactly one thing, and a pip upgrade notice landing in it would silently corrupt `$PY`. Verified on a genuinely empty directory with system python3: venv created, all four packages installed, path bound, all four importable; second run silent; a deliberately uninstalled `imagehash` detected and healed. 7 tests (140 -> 147).
- `screenscribe` (v0.2.0): `curl_cffi` and `deno` added to the documented dependencies. Neither is imported by the script and neither is preflighted; yt-dlp uses them when present and warns when absent — "no impersonate target is available" means requests do not match a browser's TLS fingerprint and draw rate limits sooner, and "extraction without a JS runtime has been deprecated" means formats may not be offered at all, which can quietly defeat the 1080p selection this plugin depends on. Cookie authentication (`--cookies-from-browser`) is documented as the deliberate non-default: it makes requests look signed-in, but attaches the download to a real Google account that YouTube suspends for automated use, where impersonation carries no such risk.
- `screenscribe` (v0.2.0): **frames are now classified as screen content or camera footage**, because on conversational video the overwhelming majority carry no payload. Flatness — the fraction of near-white/near-black pixels in `HASH_BOX` — separates them: UI is flat white or flat dark with sharp text, a face is continuous midtone. Across 3165 frames of the podcast the distribution is **bimodal with an empty valley**: 1991 frames below 0.05, only 10 in the 0.10-0.25 band, 940 above. Any threshold inside that valley gives the same answer within 6 frames, so `CONTENT_FLATNESS = 0.19` is not a fitted constant. Labelled spot-checks over 16 hand-verified frames: every real screen scored >= 0.243, every face <= 0.127. Edge density and colour saturation were both measured and both **rejected** — the corner webcams contaminate every whole-frame metric (screen 0.114-0.121 vs face 0.096-0.101, with over half the population inside that gap), and saturation false-positived on faces against pale walls. Scores ride in `meta.json`; nothing is deleted, because extraction cannot know what a later read will want.
- `window` reads content frames by default and reports how many camera frames it hid; `--all` shows everything. A span containing **no** screen at all falls back to showing camera frames with an explicit note rather than returning empty — silence there would read as "the video has no footage here" instead of "no screen was shared here". A bundle built before classification existed has no scores and shows every frame, so old bundles are unaffected.
- **`BUNDLE.md` is now the scribe**, not just a navigation map: the transcript is interleaved with the frames that were on screen while each line was spoken. A `SCREEN` line names the frame, so `grep` for a term returns the narration *and* the picture path together, and `grep SCREEN` lists every screen in the video. A content frame with nothing said over it still gets a line — a silent screen is exactly the payload a transcript omits. No separate index file: frames are named `HH-MM-SS.jpg`, so any timestamp in the transcript already maps to its own frame, and a second copy of that mapping could only drift from the first. For the 58-minute video the whole scribe is ~34k tokens, so it fits in one read and the 245 MB of frames stay on disk for on-demand lookup.
- **Screen-share segments** and **derived sections**. Contiguous runs of content frames are recorded in `meta.json` and tabulated in `BUNDLE.md` with a per-span token estimate: the podcast carries 22m13s of screen across 17 spans, largest 176k tokens, so every span fits under the window cap and the whole video is readable span by span instead of not at all (3165 frames is ~4.7M tokens against a 1M context — it was never watchable). When the author published no chapters, boundaries are derived from those spans and labelled with the first words spoken over each, marked in the file as navigation only rather than the author's own outline.
- 28 tests for the above (95 -> 123), covering flatness bands, `HASH_BOX` geometry, corner-motion hashing in both modes, segment merge/split/minimum, derived-section labelling and truncation, the window filter with its `--all` and no-content fallback, and the interleaved BUNDLE.md.
- `screenscribe` (v0.1.1, marketplace 1.21.1): `bestvideo[height<=1080]` selected YouTube's premium vp9 stream, which pulled **over 1 GB** for a 58-minute video where the same title offers av01 at 587 MB with identical 1920x1080 pixels. Source *resolution* is load-bearing and source *bitrate* is not: frames are scaled to `FRAME_WIDTH` (1408), so a 1920-wide source is downscaled — a low-pass filter that discards exactly the high-frequency detail a high bitrate buys — while a 1280-wide source is **upscaled**, inventing pixels that were never there. Measured on a 1080p screen-share holding both body text and a diagram with near-sub-pixel labels, all three run through the real pipeline and read back as images: premium vp9 (>1 GB) and av01 (587 MB) are character-for-character identical, while 720p (265 MB) loses `spec/actions_specs/zip_spec.rb`, `bundle exec rspec` and `12 examples, 0 failures` entirely. Now `format_sort: ["res:1080", "+size", "+br"]` — resolution first, then the smallest encode of it. Verified across three videos: all still select 1920x1080, only the 58-minute one changes.
- Found by stress-testing a 58-minute video through the installed plugin: 7m15s wall clock, 3517 frames sampled -> 3165 kept, 245 MB bundle, `_staging` cleaned up, and the no-chapters path rendered without an empty heading. That run also surfaced a calibration issue **not** fixed here — retention was 89.99%, one frame under the >90% threshold that warns about whole-frame phash being defeated, and two circular face cams over a screen-share is precisely the case that warning exists for.

### Changed
- Repository moved to `lafollett-labs/lafollett-labs-claude-plugins` — transferred from the `clafollett` account to the org, then renamed to hyphenate `lafollett-labs` in line with the other company-scope repos. `.claude-plugin/marketplace.json` (5 `homepage` fields), all 5 `plugins/*/.claude-plugin/plugin.json` `repository` fields, and the README install line now point at the new URL. GitHub redirects both old paths, so an already-added marketplace keeps resolving (verified: `git ls-remote` against each old URL returns the same HEAD).
- **Marketplace identifier renamed** to `lafollett-labs-claude-plugins`, completing the alignment. Claude Code's marketplace namespace treats the two spellings as the **same key** — hyphens are filesystem-ignorable in its collision check — so `claude plugin marketplace add` refuses the new name while the old registration exists, even once `claude plugin marketplace list` has stopped showing it. If an install ends up in a mixed state, the recovery is `claude plugin marketplace remove lafollettlabs-claude-plugins`, then `add`, then `claude plugin install <plugin>@lafollett-labs-claude-plugins` for each of the five. Kept at a minor version rather than major: nothing that consumed the identifier is left broken, because the resolver fix below ships in the same release and reads both identifiers.
- `issue-manager` (1.0.4) and `session-analyzer` (1.0.2): script resolution no longer hardcodes the marketplace identifier. Both SKILL.md resolvers now match on the **plugin** name (`key.split('@')[0]`) rather than the full `plugin@marketplace` key, so they resolve under the old identifier and the new one — no migration window — and no future marketplace rename can orphan them. Resolution also now **fails loudly**: previously a miss yielded `{}`, the `KeyError` was swallowed by `2>/dev/null`, and the `find ~/.claude/skills` fallback only matched manual installs, so the skill carried on with an empty script path. It now writes to stderr and exits 1. The check uses `if`, not a trailing `[ -z ] && { … }` — a trailing test that is false returns 1, which reported failure on the success path.
- `.claude-plugin/marketplace.json`: dropped the unknown `metadata.license` field. `claude plugin validate` now passes with **zero** warnings, so the next real warning is visible instead of buried under a standing one. The MIT license is still declared in every `plugin.json` and in `LICENSE`.

### Added
- `.gitignore`: Python ignores (`__pycache__/`, `*.py[cod]`, `.venv/`, `.pytest_cache/`, `.ruff_cache/`, `.mypy_cache/`, coverage output) and `bundles/`, since a screenscribe bundle runs roughly 100-240 MB per hour depending on how much the frame actually changes.
- `screenscribe` (v0.1.0, marketplace 1.21.0): new plugin — **automates the watching and the scribing** of a video, so Claude can write down what was actually on screen and build whatever you need from it: a spec, a review of the video, a summary, or the list of commands actually run. Every artifact cites re-openable `Watch:` spans rather than a remembered timestamp. Transcripts are the wrong artifact for a screencast: the payload is on screen (terminal commands, file trees, IDE state, diagrams) and the narration around it is filler. `scripts/screenscribe.py` has two modes. `build` samples the video at a configurable rate (default 1 fps, matching the granularity transcripts are cut at), drops visually-identical frames by perceptual hash, and names every survivor `HH-MM-SS.jpg`. `window <bundle> <start> <end>` reads a span back — printing bare absolute frame paths interleaved with the narration spoken over them — so the context budget is spent at **read** time by something that knows the question, rather than at extraction time by a heuristic that does not. A 10-minute span at 1 fps runs ~150k tokens, so a full-length tutorial is watchable in sections across one session. `BUNDLE.md` is a navigation map (chapters, per-minute frame density, full transcript) and deliberately inlines **no** frames: at 1 fps that file would be thousands of images long, and `![](frames/x.jpg)` in a file Claude reads is inert text that loads nothing. Specs emitted against `assets/spec-template.md` carry a `Watch:` span rather than a bare timestamp, so a disputed requirement is settled by re-opening the source; `references/spec-quality.md` requires every acceptance criterion to be runnable or observable (`cmd exits 0` beats "works correctly"), makes non-goals mandatory (agents creep scope because every adjacent improvement is defensible in isolation), and lists anything Claude inferred rather than the user stating it. Emit stays conversational and NOT automated: the video is a source of ideas, not a requirements document. Named `screenscribe` end to end — plugin, skill, and script — because the durable capability is watching and scribing; the spec is one consumer of the bundle, not the point of it. Stays at v0.1.0 / marketplace 1.21.0 through every rename and revision in this entry: none of it has been published, so this is all one unreleased change and the first release is the first thing anyone can install. Bundles default to `~/.screenscribe/bundles`, overridable by `$SCREENSCRIBE_BUNDLES` or `-o <path>`. The default sits under `$HOME` rather than the working directory because a bundle runs 100-240 MB: a cwd-relative default drops that into whatever repo the user is standing in and obliges every one of them to carry a `bundles/` gitignore entry, and one video informing three projects would be downloaded three times. with the env var set, `window` also accepts a bare video id, so a spec's `Watch:` line resolves from any working directory and one video informing several repos is downloaded once rather than per checkout. A direct path that is already a bundle always wins over the library. **First plugin in this marketplace with external dependencies** — `ffmpeg` on PATH plus `yt-dlp`/`imagehash`/`pillow`. 55 stdlib-`unittest` tests cover the VTT parser, frame sampling, dedupe, timestamp naming, and windowed read-back; those needing ffmpeg or Pillow skip themselves. **Validated end-to-end against a live YouTube tutorial** (a 7:24 git-rebase screencast): 29s wall clock, 138 transcript cues, 444 frames sampled -> 312 kept, 30 MB on disk, chapters extracted. Frames at 1408px were legible down to individual commit SHAs in a `git-rebase-todo` buffer and a full `git bisect` command sequence — both moments where the narration says nothing usable ("is S for a squash."), which is the thesis the plugin exists to serve.
  - **Path traversal fixed before release (found by adversarial review, reproduced end-to-end).** `fetch()` returned yt-dlp's `info["id"]` verbatim and `cmd_build` built the output directory from it with no validation. That id is network-derived, not a constrained token: for any URL falling through to yt-dlp's generic extractor it is `unquote(<last path segment>)`, so `https://host/..%2f..%2fwork.mp4` yields the literal id `../../work`. Confirmed against installed yt-dlp 2026.8.19 and reproduced with the real `cmd_build`: frames and `meta.json` were written outside `--out`, a pre-existing `BUNDLE.md` at the traversed location was overwritten, and `sample_frames`' `shutil.rmtree` **destroyed a directory named `frames`** there — the run then reported `[done]` and exit 0. YouTube ids are `[A-Za-z0-9_-]{11}` so the documented happy path never triggered it, but nothing restricted input to youtube.com. Now: the id is sanitized to one path segment, the destination is asserted to resolve inside the output root, and `sample_frames` refuses to clear any directory containing non-`.jpg` entries. Underscore is deliberately NOT stripped during sanitization — it is legal in a YouTube id, and stripping it renamed the bundle away from the id a spec's `Watch:` line cites.
  - Found by the live run: yt-dlp's `quiet: True` does not suppress its progress bar, which writes straight to stdout and garbled the script's own output — `noprogress: True` added. The README's disk estimate was recalibrated from synthetic frames to the real run: retention depends heavily on production style, and a webcam-behind-translucent-terminal layout defeats perceptual dedupe almost entirely (70% kept, ~240 MB/hour) where a static screencast dedupes far harder.
  - Fixed before release, all three found by executing the code rather than reading it: `next(staging.glob("video.*"))` also matched `video.en.vtt` and handed the **subtitle file** to ffmpeg — on APFS `scandir` returned it first, so stage 1 would have failed on every video that has captions. The VTT rolling-duplicate strip only caught exact repeats, but YouTube's auto-captions *extend* the previous cue rather than repeating it, so a real transcript came out ~2.4x duplicated; cues are now merged against a running word tail (word-based, so a tail ending in "back" does not eat the "back" of "backend"). And `imagehash.phash()` at its default `hash_size=8` — a 32x32 grayscale DCT — cannot see screencast text at all: across six distinct terminal scenes the distinct-scene hamming distances were 0, 0, 4, 6, 14 while identical frames scored 0, so **no threshold separates them** and the shipped default of 6 discarded three of five real transitions while reporting success. `hash_size=16` scores 26 minimum between distinct scenes and 0 within identical ones.
  - Design changes from the drafted version: fixed-rate sampling replaced ffmpeg's `select='gt(scene,N)'` plus `pts_time` stderr parsing, whose file/timestamp zip was load-bearing and silently misaligned the whole bundle on any ffmpeg version difference — frame N is now at `(N-1)/fps` arithmetically, which also recovers the `t=0` opening frame scene detection never emitted. `FRAME_WIDTH` 1280 → 1408: Claude downscales anything over ~1.15 MP, so 1408x792 is the widest frame whose pixels survive, and 1280 was giving away 21% of them. JPEG q3 kept over PNG after measuring SSIM 0.995 / PSNR 42.7 dB on h264-sourced terminal text — token cost is set by pixel dimensions, so PNG's 2.8x disk buys only a faithful copy of h264's own artifacts. The build-time cull to 60 frames was removed entirely; `window` enforces the budget instead.
  - `--gemini` was **cut before release** rather than ported. It emitted `extraction.md` — Gemini's already-compressed reading of the video — which is derived evidence that fails for the same reason a transcript does: a spec citing it cites a claim, where a spec citing a frame cites a source. It also carried the plugin's only API key, its only second vendor, and a code path that had never executed. Verified against Google's live docs in the process: the Interactions API went GA in June 2026 and `generate_content` is legacy-but-supported (so the call was stale, not broken), and the plan doc's claim that text goes *after* the video part contradicts the current YouTube example, which puts text first. `docs/plans/screenscribe-gemini-ingestion.md` records the decision and the follow-up worth building — let Gemini pick *which timestamps matter*, then cut frames there with ffmpeg and read the pixels ourselves.
  - The skill's internal `PLAN.md` was deleted rather than shipped — it was a working status file distributed to every installer. Its surviving open questions moved to `docs/plans/screenscribe-gemini-ingestion.md`. References to a `/goal` command were removed from both READMEs: no such command exists in this marketplace.
- `code-reviewer` (v2.9.0, marketplace 1.19.0): **Spec Coverage pass** for story-linked PRs. New `skills/code-reviewer/assets/spec-coverage-protocol.md` asset holds the authoritative protocol — acceptance-criteria parsing, PR-description checklist parsing, evidence verification (commit SHA / file:line / keyword grep), deferral verification, and YAML output shape. SKILL.md's new Phase 4.5 is calling-agent-only: it detects story-link via `gh issue view <N> --json labels`, resolves the story file (caller-provided `STORY_FILE`, local `docs/epics/*/.github-state.json` mapping, or GH issue body fallback), and **enriches each dispatched PE's input with `STORY_LINKED: true`, `STORY_FILE: <path>`, `SPEC_COVERAGE_PROTOCOL: <absolute path>`, `PR_NUMBER: <N>`.** All 5 PE agents (`pe-go`, `pe-vue`, `pe-aws-infra`, `pe-governance`, `pe-devtools`) gain a slim "Spec Coverage" section that triggers on `STORY_LINKED: true` by Reading the asset and following its protocol — producing `SPEC-MISSING-*`, `SPEC-EVIDENCE-MISSING-*`, `SPEC-DEFER-INVALID-*`, `SPEC-DEFER-CLOSED-*`, `SPEC-WEAK-EVIDENCE-*`, and `SPEC-FORMAT-*` findings alongside their stack findings. PEs may optionally annotate stack findings with `discharges_ac: ["AC-N"]` metadata. The asset-based design keeps the protocol authoritative in ONE file while ensuring the reviewer agents (who do NOT see SKILL.md) actually have access to it — addressing the architectural concern that placing reviewer-facing rules in SKILL.md leaves them invisible to the agents that need them. Multi-PE dispatch produces duplicate SPEC findings; Phase 4 de-duplication consolidates them. Non-story PRs (chores, bugfixes, tasks) keep the four-pass protocol unchanged. Motivated by the Corebizy Phase 5/6 incident where Story #1435 PRs shipped without integrating the Story #1443 hardening payload they were contracted to ship — narrow code change passed all four reviewer passes, story acceptance criteria were not verified, gap discovered downstream.

### Fixed
- `issue-manager` (1.0.5) and `session-analyzer` (1.0.3): the script resolver's fail-loud path did not survive `set -e`. `VAR=$(python3 -c "…")` where the python exits 1 kills the shell **at the assignment**, so the guard never ran and the `find ~/.claude/skills` manual-install fallback was dead code — an agent that prepends `set -euo pipefail` (routine) got a bare exit 1 with no message. Both command substitutions now end in `|| true`. The `find` one needs it too: `find` exits 1 when `~/.claude/skills` is absent, and that assignment is the final command of its `&&` list, so the `set -e` exemption for AND-lists does not cover it.
- `issue-manager` (1.0.5) and `session-analyzer` (1.0.3): matching on plugin name alone made resolution first-match-wins in JSON insertion order. With both the old and new marketplace identifiers present — the exact post-rename state — a stale entry pointing at an older cached version could win permanently and silently, and an unrelated marketplace shipping a same-named plugin could shadow this one. Entries from this marketplace now sort first, with any other marketplace as fallback.
- `issue-manager` (1.0.5) and `session-analyzer` (1.0.3): `entry.get('installPath', '')` turned a missing `installPath` into a **CWD-relative** path, so `.is_file()` was evaluated against whatever directory the skill happened to run in and could resolve — and then execute — an unrelated file with exit 0. Entries without `installPath` are skipped, and the resolved path must be absolute.
- `issue-manager` (1.0.5) and `session-analyzer` (1.0.3): a structurally malformed registry (`plugins` as a list, entries as a string) raised an uncaught `AttributeError` and dumped a traceback ahead of the real message, now that `2>/dev/null` is gone. The guard catches any exception and rejects a non-dict `plugins`.
- Dropped the "canonical — always points to the active version" claim from both SKILL.md files. The resolver never guaranteed that, and after the changes above it explicitly does not.
- `code-reviewer` (v2.7.3, marketplace 1.17.3): all 5 PE agent definitions (`pe-go`, `pe-vue`, `pe-aws-infra`, `pe-governance`, `pe-devtools`) now grant the full lifecycle toolkit. Previously each PE was granted only 8 tools (`Read, Write, Bash, Grep, Glob, SendMessage, WebSearch, WebFetch`) — designed as one-shot YAML returners with no lifecycle awareness. With team-mode dispatch, multi-round review protocols, and round-to-round continuity contracts, that 8-tool baseline is structurally insufficient. New baseline: `Read, Write, Edit, Bash, Grep, Glob, WebSearch, WebFetch, SendMessage, ScheduleWakeup, TaskCreate, TaskUpdate, TaskList, TaskGet, ToolSearch, Skill` (16 tools). Added: `Edit` (efficient diff-mode edits to review docs), `ScheduleWakeup` (lightweight one-shot polling for multi-round dispatch), `Task*` (receipt-per-tick contract enforcement), `ToolSearch` (deferred-tool introspection), `Skill` (composable skill invocation, e.g., for slack-messaging during review). Deliberately NOT added: `Cron*` (heavy, ScheduleWakeup sufficient), `Monitor` (silent-failure mode), `Team*` (reviewers should not create teams), `AskUserQuestion` (reviewers report findings via SendMessage, not interactive user prompts). Brings plugin PEs to feature parity with project-level engineering agents.
- `code-reviewer` (v2.7.2, marketplace 1.17.2): all 5 PE agent definitions (`pe-go`, `pe-vue`, `pe-aws-infra`, `pe-governance`, `pe-devtools`) now bake the team-mode delivery contract into their own Workflow step. Previously the contract lived only in the calling-agent dispatch input (SKILL.md), so PEs invoked from custom calling-agents that omitted the delivery clause would render YAML in session and idle without SendMessage. Now PE definitions self-contain the contract: `match invocation_mode: foreground → return YAML as tool-result; background-teammate → SendMessage(to: "team-lead", message: <yaml>)`. PEs deliver correctly regardless of dispatch site.
- `code-reviewer` (v2.7.1, marketplace 1.17.1): SKILL.md `§ Dispatch Input` now specifies an explicit DELIVERY CONTRACT split by invocation mode. Previously, "Return YAML findings" was ambiguous — when calling agents dispatched PEs with `team_name` set (background teammate mode), PEs would render YAML in their session and idle without calling the SendMessage tool, leaving the calling agent with no findings. Now: foreground dispatch returns YAML as tool-result; background-team dispatch delivers YAML via SendMessage to the team lead. Calling-agent contract clarified to treat team-mode dispatches as async with SendMessage delivery, not synchronous tool result.

### Added
- `LICENSE` — MIT
- `CONTRIBUTING.md` — public-repo contribution flow + authoring style guide + sub-agent self-containment convention
- `CHANGELOG.md` — this file
- `license: MIT` and `repository` fields added to all five plugin manifests (`code-reviewer`, `context-handoff`, `issue-manager`, `session-analyzer`, `ux-designer`) and the marketplace metadata

### Changed
- `code-reviewer`: PE agents (`pe-go`, `pe-vue`, `pe-aws-infra`, `pe-governance`) inline the Pass 4 Common Lenses + Calibration Anchor + Apply Protocol directly in their agent files. Sub-agents are self-contained execution units — neither relative paths nor `${CLAUDE_PLUGIN_ROOT}` substitution work reliably for asset loading from sub-agent context. Inlining is leaner per-invocation than asset-loading (zero asset-load tool call overhead, no path resolution failure modes). Cross-PE sync convention documented in `CONTRIBUTING.md`. `pe-devtools` keeps its calibrated single-operator lens set (different threat model).
- `code-reviewer`: SKILL.md slimmed — `§ Common Adversarial Lenses` section removed; the four-pass protocol summary's Pass 4 line trimmed to bare essentials. Pass 4 is purely PE-domain; the calling agent that loads SKILL.md never executes it directly.
- `code-reviewer`: SKILL.md `§ Engineer-Driven Multi-Round Loop` reduced from ~115 lines (loop-mechanic prose, diminishing-returns, automation, engineer-as-reviewer-conflict justification) to ~10 lines. Methodology rationale moved to the skill's README.md. The calling agent doesn't loop — operator drives by re-invoking — so the methodology was README-shaped from the start.
- `code-reviewer`: SKILL.md `§ Phase 2 Scope Discipline` slimmed; `§ Four-Pass Protocol` reframed to scope Pass 1/2/3 prose explicitly to the generic-fallback case (when calling agent runs the review directly without a matching PE).
- `code-reviewer`: round-to-round continuity logic moved from SKILL.md to each production PE's Workflow section (PEs read prior review doc; that's PE-execution, not calling-agent territory).
- `code-reviewer`: Pass 4 Adversarial Re-read recalibrated against over-firing — added Calibration Anchor to `SKILL.md § Common Adversarial Lenses`, clarified that NEW Pass 4 findings must clear the Phase 5 Finding Validation bar, and that closed-set themes from prior rounds should not re-fire under fresh adversarial lenses
- `code-reviewer`: `SKILL.md § Round-to-Round Continuity` rewritten — round-to-round context comes from the committed review doc on the branch (`./docs/code-reviews/{name}-code-review.md`), not from a session-resume wrapper script
- `code-reviewer`: project-agnostic scrub — example file paths and Stack Map entries no longer reference any single project's repository layout

### Removed
- `code-reviewer`: dead references to wrapper scripts (`scripts/headless-review.sh`, `scripts/bg-launch.sh`) that were never shipped with the plugin
