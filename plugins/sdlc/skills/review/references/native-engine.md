# Native Engine

Loaded by SKILL.md in Phase 1 (§ Flags) and, when `session.engine == "native"`, in place of Phases 3–5.5 (§ Round). An Ad-hoc round always runs the PE engine (SKILL.md sets it). The built-in `/code-review` skill reviews the change; `bin/native.js` builds its arguments and turns its reply into `consolidated`, so Phase 6 runs unchanged.

## Flags

```text
value(flag) = the token after flag in tokens, else null
session.engine = value("--engine") or session.settings.review.engine or "native"     # native | pe; anything else: ❌ Error naming the flag and its values; STOP
session.native = {
  effort:       value("--effort") or session.settings.review.effort,               # null → the tier picks it
  max_findings: value("--max-findings") or session.settings.review.maxFindings or "all",
  fix:          "--fix" in tokens,
  comment:      "--comment" in tokens,
  accepted:     the value after each "--accept" in tokens,                          # trade-offs the author chose; never re-raised
}
strip --engine, --effort, --max-findings, --accept (each with its value), --fix and --comment from user_request
if session.engine == "pe": ⚠️ Deprecated — the PE engine (--engine pe, or review.engine "pe") will be removed in a future release; the default native engine replaces it
if session.engine == "pe" and any of those native flags was given: ⚠️ Warning — {flags} apply to the native engine only; ignored
```

## Round

```text
target, ask = match review_type:
  "PR Review"      → str(session.pr.number), "review PR #{session.pr.number}; {session.review_root} is checked out at its head"
  "Branch Diff"    → source_branch,      "review `{diff_cmd}`"
  "Staged Diff"    → null,               "review only the staged changes: `git diff --cached`"
  "Specific Files" | "Folder" → targets[0] if len(targets) == 1 else null, "review these in full: {comma-joined targets}"
if scope.excluded: ask += "; ignore {comma-joined scope.excluded}"
if session.native.comment and review_type != "PR Review":
  ⚠️ Warning — --comment posts to a PR; this {review_type} round does not post
  session.native.comment = false

# every native.js call: exit 0 → its JSON; exit 3 (parse only) → retry below; any other exit → ❌ Error — {its error}; delete tmp; restore_stash(); STOP
tmp = `mktemp -d`; prior_file = "{tmp}/prior.json"; acs_file = "{tmp}/acs.json"
if session.ledger and session.round_n > 1:
  `node "${CLAUDE_PLUGIN_ROOT}/skills/review/bin/native.js" prior --ledger "{session.ledger_path}" --target "$(git -C "{session.review_root}" rev-parse --abbrev-ref HEAD)"` > prior_file
else:
  write {"prior": []} to prior_file
acs = [("" if i in session.deferred_acs else ac) for i, ac in enumerate(session.ticket_acs, start=1)] if session.ac_conformance == "pending" else []   # a blank keeps the others' numbers
write acs as JSON to acs_file
a = stdout of `node "${CLAUDE_PLUGIN_ROOT}/skills/review/bin/native.js" args` < {
  tier: session.tier, effort: session.native.effort, max_findings: session.native.max_findings,
  target, root: session.review_root, scope: ask, fix: session.native.fix, comment: session.native.comment,
  acs, prior: (prior_file as JSON).prior, declined: (prior_file as JSON).declined, planning_files, planning_only,   # the planning checklist; xhigh only when planning_only, unless --effort
  fix_diff: "git diff {session.gate1.sha}..{session.head_sha}" if session.ledger and session.gate1.sha and not same_code(session.gate1.sha, session.head_sha) and `git -C "{session.review_root}" merge-base --is-ancestor "{session.gate1.sha}" "{session.head_sha}"` exits 0 else null,   # the last branch round, never a partial one; a rebase gets a full round
  rules_files: session.settings.review.rulesFiles, accepted: session.native.accepted,
  pr_body: session.read_pr if docs_only and session.read_pr and `gh pr view {session.read_pr} --json state,isDraft --jq '.state == "OPEN" and (.isDraft | not)'` prints true else null }
if docs_only and session.read_pr and pr_body is null: render "ℹ️ PR #{session.read_pr} is a draft, not open, or unreadable — its description is not checked this round"
render "🔎 /code-review {a.effort} — {review_type}{', --fix' if session.native.fix}{', --comment' if session.native.comment}"

acs_flag = '--acs "{acs_file}"' if acs else ""
for attempt in [1, 2]:
  invoke the Skill tool: skill "code-review", args a.args (on attempt 2, append " Reply with ONLY the JSON asked for above.")
  reply = the skill's result text
  if reply says the review launched in the background: wait for its task notification; reply = that notification's result text
  # never read, copy or cat tasks/*.output or a subagent transcript: the reply text is the only input
  r = `node "${CLAUDE_PLUGIN_ROOT}/skills/review/bin/native.js" parse --prior "{prior_file}" {acs_flag}` < reply
  if exit != 3: break
if exit == 3: ❌ Error — /code-review's reply could not be read twice ({r.error}); delete tmp; restore_stash(); STOP
delete tmp

consolidated = r.findings + (deferred_findings() if acs else [])   # unmet criteria are already the fixed-identity Phase 5.5 findings
session.verified = r.verified or []                # prior findings proven fixed; only these resolve a PR thread
session.ac_results = sorted(r.ac_results + deferred_rows(), by index) if acs else []
session.native.ran_effort = a.effort; session.model_by_tier = false; session.model_by_tier_source = "native engine"
session.category_fallbacks = []; session.coverage_gaps = []; dismissed_findings = []; receipts = []
if session.native.fix and `git -C "{session.review_root}" status --porcelain -- . ':!docs/code-reviews/'` is non-empty:
  ⚠️ /code-review --fix edited the working tree — the round records the findings at {session.head_sha}; review the edits, commit, and re-run
```

Continue at SKILL.md Phase 6.
