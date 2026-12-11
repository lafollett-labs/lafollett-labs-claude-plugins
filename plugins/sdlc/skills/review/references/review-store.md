# Review Store

Loaded by SKILL.md Phase 6 (§ Persist). `review-file.js` is the single reader (round-state.md § Read the review) and writer of a review file.

| File | Path | Written by |
| - | - | - |
| Gate 1 review, native engine, branch with a PR (`session.thread_pr`) | the PR: one COMMENT review per round (summary + `<!-- sdlc:review-round -->` record) and a thread per in-scope finding on a diff line; never committed. `review-file.js parse --pr` reads it back on any machine | `pr-threads.js sync` (Phase 6), `pr-threads.js override` (round-state.md § Engineer override) |
| Gate 1 review, no PR or `--engine pe` | `{session.review_root}/docs/code-reviews/{session.name}-code-review.md`, committed on the author's branch (publish.md Step 3) | `review-file.js render` (Phase 6), `review-file.js override` (round-state.md § Engineer override) |
| Gate 1 findings ledger | `{session.review_root}/docs/code-reviews/{session.name}-findings-ledger.json`, committed with it | `convergence.js record` (Phase 6) |
| Gate 2 review, the reviewer's own | `~/.claude/sdlc/reviews/{owner}/{repo}/{session.name}-pr{N}-code-review.md` (keyed by PR), never committed and outside every worktree; the round's record for others is the PR comment and `gh pr review` | `review-file.js render` (Phase 6) |

## Persist (Phase 6)

```text
round = {
  n: session.round_n,
  name: session.name, branch: `git -C "{session.review_root}" rev-parse --abbrev-ref HEAD`, title: session.pr.title or the branch description,
  date: today, pr: {number: session.pr.number, url: session.pr.url, author: session.pr.author.login} if session.pr else null,
  reviewer: session.reviewer_username, head_sha: session.head_sha, gate_status: session.gate_status,
  agents: [{pe: "native /code-review", model: session.session_model, tier: session.native.ran_effort}] if session.engine == "native"
          else [{pe: session.by_name[n], model: d.model, tier: d.tier} for n, d in session.pe_dispatch],
  tier: session.tier, tier_source: session.tier_source, model_by_tier: session.model_by_tier,
  model_by_tier_source: session.model_by_tier_source, deep_guard_note: session.deep_guard_note,
  tier_escalations: [{pe, from: old_tier, to: new_tier, justification}], routing_rationale: session.routing_rationale,
  convergence_reasons: (session.convergence.reasons if session.ledger else []),
  files_changed, lines_added, lines_removed, changed_files, gate1_skip_note: session.gate1_skip_note,
  summary: 2–3 sentences — what changed, what was found, overall assessment,
  ac_results: [{ac: "#{r.index} {one-line r.ac}", verdict: r.status, evidence: r.evidence}] if session.ac_conformance == "pending",
  ac_skip_reason: session.ac_conformance otherwise,
  findings: consolidated,                        # severity, in_scope, title, location, locations, domains, category, move, siblings, introduced_by, description, recommendation
  dismissed: [{title, rationale, original_severity, outcome}],   # outcome: "dismissed" | "adjusted → {SEV}"
  receipts: [{claim, title, location, attestation, missing_source}],   # every PE receipt; a demoted finding → claim indeterminate (with missing_source) or below_bar, original description + missing proof in attestation
  category_fallbacks: session.category_fallbacks,
  coverage_gaps: session.coverage_gaps,           # PEs whose moves_coverage or lineage stayed incomplete after one re-dispatch
  ripple_receipts: {spot_checked: len(session.ripple.kept), dropped: len(session.ripple.dropped)} if session.prior_ids else omitted
}
if output_path is null:                          # a Gate 1 round on the branch's PR
  return persist_on_pr(round)
out = `node "${CLAUDE_PLUGIN_ROOT}/skills/review/bin/review-file.js" render --file "{output_path}" --root "{session.review_root}" --base "origin/{target_branch}"` < round
    # creates the file or appends "## Review Round {n}"; advisory LOW/INFO are indexed under § Advisory Findings only: every finding keeps its full entry under § In Scope Findings
if exit != 0:
  ❌ Error — {out.error}
  render every finding in `round` to the terminal so none is lost; session.review_committed = false; return "stopped"
return "persisted"
```

## Persist on the PR

```text
persist_on_pr(round):
  branch = `git -C "{session.review_root}" rev-parse --abbrev-ref HEAD`
  default_branch = `git -C "{session.review_root}" symbolic-ref --quiet --short refs/remotes/origin/HEAD` minus "origin/", else "main"
  if branch == "HEAD" or branch == default_branch:
    ⚠️ round not posted — {"HEAD is detached" if branch == "HEAD" else branch + " is the default branch"}; the ledger is never committed there
    render every finding in round to the terminal; return "stopped"
  if not session.auto:
    AskUserQuestion → "Post round {session.round_n} ({session.verdict}) on PR #{session.thread_pr}: commit the findings ledger and push {branch}?"; options:
      (yes) "Commit the ledger, push, post the round (recommended)"
      (no) "Don't post — the round is printed here only"
  if not session.auto and no: render every finding in round to the terminal; return "stopped"
  git -C "{session.review_root}" add -- "{session.ledger_path}"
  c = `git -C "{session.review_root}" commit -m "docs: {session.name} findings ledger" -- "{session.ledger_path}"`   # the ledger only
  if c exits non-zero and `git -C "{session.review_root}" diff --quiet HEAD -- "{session.ledger_path}"` exits non-zero:
    ❌ Error — the ledger commit failed: {c.stderr}; render every finding in round to the terminal; return "stopped"
  if session.pr and session.pr.isCrossRepository:
    ⚠️ ledger committed on {branch}, not pushed — push it to your fork's {session.pr.headRefName} (e.g. `git push <fork remote> HEAD:{session.pr.headRefName}`), then re-run to post the round
    render every finding in round to the terminal; return "stopped"
  if `git -C "{session.review_root}" push origin "{branch}"` exits non-zero:
    ❌ Error — push failed: {stderr}; render every finding in round to the terminal; return "stopped"
  session.pushed_sha = `git -C "{session.review_root}" rev-parse HEAD`
  (t, ec) = `node "${CLAUDE_PLUGIN_ROOT}/bin/pr-threads.js" sync --pr {session.thread_pr} --head {session.pushed_sha} --source review --advisory {session.settings.review.advisoryThreads} --ledger "{session.ledger_path}"` < round
  if ec != 0: ❌ Error — {t.error}; render every finding in round to the terminal; return "stopped"
  session.review_committed = true; session.round_url = t.url
  render "🧵 PR #{session.thread_pr}: {len(t.posted)} thread(s) opened, {len(t.resolved)} resolved as fixed, {len(t.unverified)} awaiting a verified fix, {len(t.in_body)} listed in the summary · {t.url}"
  for f in t.failed: ⚠️ Warning — thread {f.thread}: {f.error}
  return "persisted"
```
