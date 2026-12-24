# Contributing

Thanks for your interest in improving the LaFollett Labs Claude Code plugins.

## Quick Start

1. Fork the repo and create a branch: `<type>/<short-summary>` where `<type>` is `feat`, `fix`, `chore`, `docs`, `refactor`, or `test`
2. Make your change — stay scoped (one logical change per PR)
3. Commit using [Conventional Commits](https://www.conventionalcommits.org/) format:
   - `feat: add X`
   - `fix: handle Y in /code-reviewer`
   - `docs: clarify Z`
4. If you changed anything under `plugins/`, add a changelog fragment: `changelog.d/<branch-slug>.md` ([format](changelog.d/README.md))
5. Open a PR whose title is a conventional commit, with a short description of the change and its motivation

Never edit an existing `version` field or `CHANGELOG.md`; a new plugin's `plugin.json` is the one
version a branch writes. After a PR merges, the release workflow bumps each plugin the PR touched by
its squash subject (`feat` minor, `fix`/`chore`/… patch, `!` or a `BREAKING CHANGE:` footer in a
commit message major), bumps the marketplace, folds the fragments into `CHANGELOG.md`, and tags the
release. CI fails a PR that edits a version, changes a plugin without a fragment, or has a
non-conventional title. A one-commit PR also fails when that commit's subject is not conventional or
its message releases at another level than the title.
Check before pushing: `bash scripts/ci/check-pr.sh origin/main HEAD` (`upstream/main` in a fork).

Optional local hooks: `git config core.hooksPath scripts/hooks` runs gitleaks v8.25+ on the staged
diff, and `git config labs.denylistScan <path>` adds a private denylist scanner over the staged diff
and the commit message.

## Plugin & Skill Authoring Style

Plugin agents and skills are markdown files loaded into model context on every invocation — token weight is paid every time. Keep prose lean:

- **Least instruction that works** — state the goal, the limits and what good looks like wherever a capable model can judge the case, branches included
- **Exact form where it must hold** — verbatim commands, schemas for data contracts (file trees, templates, input contracts), and pseudocode or numbered steps for ordering that must hold (gates, loops, side effects)
- **Enforce no-exceptions rules** with a hook, permission rule, CI check, script that refuses, or branch protection; prose alone does not hold
- **No stale references** — a rename or removal updates every file that names the skill, command or file
- **Cut filler** — "Why X" justifications, "Note:" paragraphs, summaries restating the steps above them, trailing "Important:" footers, redundant cross-references
- **Test before keeping a line:** if removing it does NOT change what the model does, cut it

## Project-Agnostic Skills

These plugins are intended to work for any project that installs them. When adding examples, use generic placeholders (e.g., `frontend/`, `infra/`) rather than names tied to a specific repository. Conventional Go layout (`pkg/`, `cmd/`, `lambdas/`) and CDK layout (`cdk/lib/`) are fine.

## Sub-Agent Self-Containment

Sub-agents (e.g., the PE reviewers in `code-reviewer/agents/*.md`) load their full agent definition file into context at dispatch time. They do NOT automatically inherit `SKILL.md` content, plugin paths, or `${CLAUDE_PLUGIN_ROOT}` substitution in arbitrary markdown body prose. Treat each sub-agent file as a self-contained unit:

- Keep all instructions a sub-agent needs to execute its task INLINE in its agent file, except skill assets the dispatcher passes as absolute paths (`REVIEW_MOVES`, `SPEC_COVERAGE_PROTOCOL`)
- Do NOT reference plugin assets via relative paths from sub-agent prose — the path resolution is unreliable from sub-agent context
- If multiple sub-agents share content (e.g., the six production PEs share the Pass 4 Common Adversarial Lenses + Calibration Anchor + Apply Protocol), inline the shared block in each agent file and document the sync convention below

### Sync convention for shared blocks

The six production PE files (`pe-go.md`, `pe-vue.md`, `pe-rust.md`, `pe-aws-infra.md`, `pe-governance.md`, `pe-audio.md`) carry an identical Pass 4 framing:
- Calibration Anchor
- Six common lenses (`hostile_attacker`, `scale_10x`, `junior_in_one_year`, `prod_incident_2am`, `partial_failure`, `silence_check`)
- How to Apply Pass 4 protocol

Stack-flavored examples for `silence_check` (and any stack-specific lenses) differ per file. The shared blocks must stay in sync. When editing any of those blocks, edit ALL SIX files together.

The § Test Budget `match` block is identical across `pe-go.md`, `pe-vue.md`, `pe-rust.md` and `pe-aws-infra.md`; only the static-check, narrow-run and `always:` lines vary by stack. Edit all four together.

`pe-devtools.md` runs a different lens set (single-operator local threat model) and is NOT part of this sync.

All seven PE files, `pe-devtools.md` included, carry an identical § Review Moves paragraph and identical `Review moves` / `Ripple receipts` Inputs bullets; only the Probes table varies by stack. The move procedures live once, in `skills/code-reviewer/assets/review-moves.md`, which the skill passes to each PE as an absolute `REVIEW_MOVES` path. Edit the paragraph in all seven files together, and keep the M1–M7 names in the asset, the probe tables, `SKILL.md` and the report template identical.

`server_side(f)` is identical in `skills/code-reviewer/SKILL.md` § PE Routing and `skills/init-project/SKILL.md` § 5a.1. Edit both together.

## Reporting Issues

Open a GitHub Issue with:
- What you expected to happen
- What actually happened
- Reproduction steps (the smaller the better)
- Plugin / skill name and version (see `plugins/<name>/.claude-plugin/plugin.json`)

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
