# Native Engine

Loaded by SKILL.md in Phase 1 (§ Flags) and, when `session.engine == "native"`, in place of Phases 3–5.5 (§ Round). The built-in `/code-review` skill reviews the change; `bin/native.js` builds its arguments and turns its reply into `consolidated`, so Phase 6 runs unchanged.

## Flags

```text
value(flag) = the token after flag in tokens, else null
session.engine = value("--engine") or session.settings.review.engine or "native"     # native | pe; anything else: ❌ Error naming the flag and its values; STOP
session.native = {
  effort:       value("--effort") or session.settings.review.effort,               # null → the tier picks it
  max_findings: value("--max-findings") or session.settings.review.maxFindings or "all",
  fix:          "--fix" in tokens,
  comment:      "--comment" in tokens,
}
strip --engine, --effort, --max-findings (each with its value), --fix and --comment from user_request
if session.engine == "pe" and any of those native flags was given: ⚠️ Warning — {flags} apply to the native engine only; ignored
```

## Round

```text
if review_type == "Ad-hoc":
  ℹ️ Pasted code has no path for /code-review — this round runs the PE engine
  session.engine = "pe"; return to SKILL.md Phase 3

target, ask = match review_type:
  "PR Review"      → session.pr.number,  "review PR #{session.pr.number}; {session.review_root} is checked out at its head"
  "Branch Diff"    → source_branch,      "review `{diff_cmd}`"
  "Staged Diff"    → null,               "review only the staged changes: `git diff --cached`"
  "Specific Files" | "Folder" → targets[0] if len(targets) == 1 else null, "review these in full: {comma-joined targets}"
if scope.excluded: ask += "; ignore {comma-joined scope.excluded}"
if session.native.comment and review_type != "PR Review":
  ⚠️ Warning — --comment posts to a PR; this {review_type} round does not post
  session.native.comment = false

prior_file = `mktemp`
if session.ledger and session.round_n > 1:
  `node "${CLAUDE_PLUGIN_ROOT}/skills/review/bin/native.js" prior --ledger "{session.ledger_path}"` > prior_file
else:
  write {"prior": []} to prior_file
a = stdout of `node "${CLAUDE_PLUGIN_ROOT}/skills/review/bin/native.js" args` < {
  tier: session.tier, effort: session.native.effort, max_findings: session.native.max_findings,
  target, root: session.review_root, scope: ask, fix: session.native.fix, comment: session.native.comment,
  acs: session.ticket_acs if session.ac_conformance == "pending" else [], prior: (prior_file as JSON).prior }
render "🔎 /code-review {a.effort} — {review_type}{', --fix' if session.native.fix}{', --comment' if session.native.comment}"

acs_flag = "--acs {len(session.ticket_acs)}" if session.ac_conformance == "pending" else ""
for attempt in [1, 2]:
  invoke the Skill tool: skill "code-review", args a.args (on attempt 2, append " Reply with ONLY the JSON array.")
  reply = the skill's result text
  if reply says the review launched in the background: wait for its task notification; reply = that notification's result text
  r = `node "${CLAUDE_PLUGIN_ROOT}/skills/review/bin/native.js" parse --prior "{prior_file}" {acs_flag}` < reply
  if exit != 3: break
if exit == 3: ❌ Error — /code-review's reply could not be read twice ({r.error}); delete prior_file; restore_stash(); STOP
delete prior_file

consolidated = r.findings
session.ac_results = [{...x, ac: session.ticket_acs[x.index - 1]} for x in r.ac_results] if acs_flag else []
session.native.effort = a.effort; session.model_by_tier = false; session.model_by_tier_source = "native engine"
session.category_fallbacks = []; session.coverage_gaps = []; dismissed_findings = []; receipts = []
if session.native.fix and `git -C "{session.review_root}" status --porcelain -- . ':!docs/code-reviews/'` is non-empty:
  ⚠️ /code-review --fix edited the working tree — the round records the findings at {session.head_sha}; review the edits, commit, and re-run
```

Continue at SKILL.md Phase 6.
