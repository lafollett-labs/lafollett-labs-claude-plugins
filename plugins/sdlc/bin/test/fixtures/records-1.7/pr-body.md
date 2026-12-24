## Summary

<!-- sdlc:summary -->
- `pe-governance` and review lens 4 accept plain intent wherever a capable model can judge the case; commands, data contracts and ordering that must hold still need exact form
- They now report a no-exceptions rule with no mechanical guard (MEDIUM when a hook, permission rule, CI check, script or branch protection could enforce it, LOW when none could) and stale references to skills, commands and files
- `CONTRIBUTING.md` states the same standard in place of "narrative decision trees are a defect"
- New eval case `governance-standard` plants one example of each; the contract suite guards the rules and the unchanged security checks
<!-- /sdlc:summary -->

## Acceptance Criteria

<!-- sdlc:criteria -->
- [x] AC-1 — Plain intent is accepted where a capable model can judge the case — evidence: plugins/sdlc/agents/pe-governance.md:57, plugins/sdlc/skills/review/references/dispatch-playbook.md:80-93, CONTRIBUTING.md:33
- [x] AC-2 — Exact form is still required for commands, data contracts, and ordering that must hold — evidence: plugins/sdlc/agents/pe-governance.md:59, plugins/sdlc/agents/pe-governance.md:125, CONTRIBUTING.md:34
- [x] AC-3 — A rule with no exceptions is flagged when nothing but prose enforces it — evidence: plugins/sdlc/agents/pe-governance.md:61, plugins/sdlc/agents/pe-governance.md:125, plugins/sdlc/agents/pe-governance.md:126, plugins/sdlc/skills/review/references/dispatch-playbook.md:89-92
- [x] AC-4 — Stale references to skills, commands or files are flagged — evidence: plugins/sdlc/agents/pe-governance.md:62, plugins/sdlc/agents/pe-governance.md:125, plugins/sdlc/skills/review/references/dispatch-playbook.md:92-93
- [x] AC-5 — The governance reviewer catches one planted example of each — evidence: plugins/sdlc/evals/governance-standard/scaffold.sh:20-45, plugins/sdlc/evals/governance-standard/graders/plain-intent-accepted.md:4, plugins/sdlc/evals/governance-standard/graders/over-prescription-flagged.md:4, plugins/sdlc/evals/governance-standard/graders/exact-form-required.md:4, plugins/sdlc/evals/governance-standard/graders/unenforced-rule-flagged.md:4, plugins/sdlc/evals/governance-standard/graders/unenforceable-rule-low.md:4, plugins/sdlc/evals/governance-standard/graders/stale-reference-flagged.md:4
<!-- /sdlc:criteria -->

## Code Reviews

<!-- sdlc:review -->
Local sdlc:review (round 3): ✅ APPROVED — see [round 3 summary](https://github.com/lafollett-labs/lafollett-labs-claude-plugins/pull/118#pullrequestreview-6500337891)

**Advisory findings (LOW/INFO — non-gating, for the reviewer):**

- [LOW] LOW-001: A no-exceptions rule that branch protection already enforces can again be reported as unenforced — `plugins/sdlc/agents/pe-governance.md:61`
- [LOW] LOW-002: The new check passes even if lens 4's prompt augmentation loses its "the diff adds or changes" scope — `plugins/sdlc/bin/test/run-pe-agent-tests.sh:443`
- [LOW] LOW-003: No check covers the outcomes this round wrote for a guard the reviewer cannot find — `plugins/sdlc/bin/test/run-pe-agent-tests.sh:439`
<!-- /sdlc:review -->

## Notes

- Eval, plugin arm, default effort: the current agent scored 0.67 and 0.67, missing both no-exceptions rules. The revised agent scored 1.00 and 1.00, and 1.00 again in a single run on the final wording. The case's plain-intent section was made harder after the first of the five runs. Results are local, so they are not in this PR
- The current agent already accepted the plain-intent section and caught the over-prescription, loose contract and missing script, so those four graders guard against regression rather than show a change
- The enforcement and stale-reference checks cover what a diff adds, changes or breaks, not old text it leaves alone
- A rule enforced only by branch protection the file does not name is still reported; naming the guard clears it
- The `silent_branch` lens now reports a command that can fail with no stated action only where improvising would do harm or hide the failure
- `sdlc:review` runs its native engine by default, which uses neither `pe-governance` nor lens 4. Bringing the standard there is follow-up work
- The deprecated `code-reviewer` plugin keeps its own copy of the old standard

## Test Plan

<!-- sdlc:test-plan -->
- [ ] Plain intent is accepted where a capable model can judge the case
- [ ] Exact form is still required for commands, data contracts, and ordering that must hold
- [ ] A rule with no exceptions is flagged when nothing but prose enforces it
- [ ] Stale references to skills, commands or files are flagged
- [ ] The governance reviewer catches one planted example of each
<!-- /sdlc:test-plan -->

<!-- sdlc:closes -->
Closes #111
<!-- /sdlc:closes -->

🤖 Generated with [Claude Code](https://claude.com/claude-code)

