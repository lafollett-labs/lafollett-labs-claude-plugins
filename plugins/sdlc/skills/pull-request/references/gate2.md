# Gate 2 — the PR Check

Loaded by `sdlc:pull-request` for § Finalize a draft and the `gate2 [#N]` mode. Binds `session.gate2`. Gate 2 checks the PR, not the code: Gate 1 locked the code and Copilot is the outside opinion. `pr-checks.js` runs the script checks (`bin/pr-gate.js` lists them) and posts the result; one judgment pass reads the story.

| Phase | When | Adds |
| - | - | - |
| `ready` | before a draft is marked ready (CI does not run on drafts) | — |
| `merge` | on a ready PR, after any push or rebase; `merge-ready` runs its checks before every merge | required checks passing (SUCCESS, SKIPPED or NEUTRAL), `merge.extraChecks` with `when: merge` |

```text
GATE = node "${CLAUDE_PLUGIN_ROOT}/bin/pr-checks.js"      # run from the repo root

run_gate2(pr, phase):
  story_flag = (session.story_flag if session.story_flag
                else `--issue {session.issue_number}` if session.issue_number
                else `--story '{session.story_file}'` if session.story_file else "")
  (ctx, ec) = GATE gate2-context --pr {pr} {story_flag}
  if ec != 0: ❌ Error — Gate 2 context: {ctx.error}; return "error"
  if ctx.story is null and not ctx.story_skipped:
    ❌ Error — {ctx.story_error}; re-run /sdlc:pull-request gate2 {pr} --issue N | --story PATH | --no-story; return "error"
  if ctx.scope == "changes" and not ctx.body_changes and not ctx.prior:
    judgment = {"findings": [], "verified": []}           # nothing changed since a clean judged run: script checks only
  else:
    reply = Agent(subagent_type "general-purpose", description "Gate 2 judgment", prompt = JUDGE with {ctx as JSON})
    judgment = the last ```json block of reply
    if it is missing or not JSON: ❌ Error — the Gate 2 judgment pass returned no JSON; return "error"
  (g, ec) = GATE gate2 --pr {pr} --phase {phase} --post --tree {ctx.tree} --body-sha {ctx.body_sha} --inputs {ctx.inputs} {story_flag} <<'JUDGMENT'
  {judgment}
  JUDGMENT
  if ec == 2: ❌ Error — Gate 2: {g.error}; return "error"
  session.gate2 = g
  render "Gate 2 ({phase}) {✅ PASS | ❌ FAIL} at {g.head[:8]} · {g.url}"; then "❌ {c.name}: {c.detail}" for each failed check
         and "❌ [{f.kind}] {f.title} — {f.location}" for each finding
  return g.result                                        # exit 1 is a FAIL, not an error
```

JUDGE (one fresh agent, never the author's context):

```text
You are Gate 2's judgment pass for PR #{ctx.pr}. Do NOT review the code for bugs: Gate 1 did, and Copilot gives the outside opinion.
The JSON below holds: story (the FULL issue or story file: criteria, scope, out of scope, rules, scenarios), body (the PR
description), criteria and cited (each criterion's evidence lines at the head), files, commits, and prior (Gate 2 findings
still open). story is null under --no-story: judge the body against the diff only. You may run
`git diff {ctx.base_ref}...{ctx.head}` and `git show {ctx.head}:<path>`.
SCOPE: {"full: judge the whole PR" if ctx.scope == "full" else "changes: the code is unchanged since Gate 2 run {ctx.since_run}; judge ONLY the prior findings and, for each line in body_changes (line: text; a listed line can mark a removed one beside it), the innermost section holding it: from its heading to the next heading of the same or a higher level, sub-sections included, or from the top of the body to the first heading; report nothing else"}.
Report only:
  evidence  a criterion's cited lines do not prove it
  drift     a requirement dropped, narrowed or reinterpreted; a deferral that quietly drops required behaviour; scope beyond the story;
            a Closes line on a body with no criterion lines while the story states criteria
  claim     a summary claim the diff does not support
Each prior finding: report it again with its key, or put its key in verified when the head fixes it (cite the line).
A prior key you do neither is carried forward and fails Gate 2.
End with one ```json block:
{"findings": [{"kind": "evidence|drift|claim", "title": "…", "location": "path:line or AC-N", "comment": "what, why, cited lines", "key": "<prior key, re-reported>"}],
 "verified": ["<prior key>"]}
No findings: "findings": [].
{ctx as JSON}
```

## Gate 2 mode

`/sdlc:pull-request gate2 [#N] [--issue N | --story PATH | --no-story]`: Gate 2 on a PR without the author path. A FAIL changes nothing but the threads; fix the body by re-running `/sdlc:pull-request`, and code through `sdlc:review` (a code change reopens Gate 1).

```text
if session.pr_number is null:
  (v, ec) = `gh pr view --json number`
  if ec != 0: ❌ Error — no PR for this branch; run /sdlc:pull-request gate2 <N>; STOP
  session.pr_number = v.number
v = `gh pr view {session.pr_number} --json state,isDraft,headRefOid`
if v.state != "OPEN": 🛑 Hard stop — PR #{session.pr_number} is {v.state}; STOP
phase = "ready" if v.isDraft else "merge"
if phase == "merge":
  (c, ec) = GATE check --pr {session.pr_number} --head {v.headRefOid} --settle 20
  if ec == 0 and c.state == "pending": 🛑 Hard stop — CI is still running on {v.headRefOid[:8]}; run /sdlc:pull-request gate2 when it finishes; STOP
result = run_gate2(session.pr_number, phase)
if result == "error": STOP
next = ("/sdlc:pull-request marks it ready" if phase == "ready"
        else "`node ${CLAUDE_PLUGIN_ROOT}/bin/pr-checks.js merge-ready --pr {session.pr_number}`, then its merge_command") if result == "PASS"
       else "fix what Gate 2 lists, then /sdlc:pull-request gate2"
✅ Done — Gate 2 ({phase}) {result} on PR #{session.pr_number} · {session.gate2.url}; next: {next}
```

## Merge readiness

`pr-checks.js merge-ready --pr <N>` needs no checkout of the PR: OPEN, not a draft, `mergeStateStatus` CLEAN, the newest Gate 2 a judged PASS bound to the head's tree and the current PR body (any change to either: run Gate 2 again), and every merge-phase script check. Exit 0 prints `merge_command` (`gh pr merge <N> --squash --match-head-commit <head>`); exit 1 lists `reasons`.
