# PR Description

Loaded by `sdlc:pull-request` Phase 5. Binds `session.pr_vars`, `session.pr_title`, `session.pr_test_plan`, and `session.summary_bullets`. The body is `bin/pr-body.js`'s: build its vars per `assets/pr-description-template.md` § vars.json, never the markdown. Vars reach the script on stdin through a quoted heredoc; no vars or body file is written.

```text
BODY = node "${CLAUDE_PLUGIN_ROOT}/bin/pr-body.js"
g = the Gate 1 round Phase 3 bound (null on the draft path or with no review)

session.summary_bullets = clustered from `git log --no-merges 'origin/{session.base_branch}..HEAD' --format=%s`
session.pr_title        = session.existing_title or session.first_commit_subject
({test_plan_items}, session.pr_test_plan) = build_test_plan()

criteria =
  if session.draft or g is null or not g.ac_results:
    [{n: i, text: one line of ac, status: "open"} for i, ac in ticket_criteria(ac_md), from 1]
  else:
    [{n: r.n, text: r.text, status: r.verdict, evidence: r.evidence, deferred_to: the #<issue> or story code in r.evidence for a deferred row}
     for r in g.ac_results]                                       # parse splits "#N text" into n and text

session.pr_vars = {
  title: session.pr_title, summary: session.summary_bullets, criteria,
  review: null if session.draft or g is null else
          {round: g.n, verdict: g.verdict, url: session.review_summary_url or "https://github.com/{session.repo}/blob/{session.head_sha}/{session.review_file}"},
  advisory: [] if session.draft or g is null else g.advisory,
  notes: [], test_plan: session.pr_test_plan, issue: session.issue_number,
  code: session.ticket_key if session.key_kind == "story" else null,
  no_criteria: (ac_md is not null and has no "Acceptance Criteria" or "Expected Behavior" heading and no Gherkin "Scenario:" line),
}
ticket_criteria(md) = its Gherkin scenario titles if it has any, else its "Acceptance Criteria" / "Expected Behavior" section's items
```

`session.review_summary_url` is the `url` of the latest record `review-file.js parse --pr auto` returned (Phase 3), null when the round was committed rather than posted.

## Issue body and Test Plan

The issue (or story file) is the single source of truth: `build_test_plan()` emits its authored `## Test Plan` section verbatim (written by `sdlc:plan`'s `render-test-plan.js`, never re-derived from the ACs).

```text
body_md = fetch_ticket_body_md()                   # fetched once
ac_md   = contents(session.story_file) if session.story_file and it states acceptance criteria (an "Acceptance Criteria" / "Expected Behavior" section's items, or Gherkin scenarios) else body_md

fetch_ticket_body_md() -> markdown or null:
  if session.issue_number:
    (t, ec) = `gh issue view {session.issue_number} --json title,body`
    if ec != 0:
      ⚠️ Warning — could not read #{session.issue_number}; using the generic test plan
      return null
    return t.body
  if session.story_file:
    return the contents of session.story_file
  return null

build_test_plan() -> ({test_plan_items}, session.pr_test_plan):
  if body_md is null or empty: return (null, null)
  write body_md to a temp file {tp_file}             # the ticket body, never the PR body
  (tp, ec) = node "${CLAUDE_PLUGIN_ROOT}/skills/pull-request/bin/extract-test-plan.js" --file '{tp_file}'; delete {tp_file}
  if ec == 127: ⚠️ Warning — extract-test-plan.js needs Node on PATH; using the generic test plan; return (null, null)
  elif ec != 0: ⚠️ Warning — Test Plan extract failed for {session.ticket_key}; using the generic test plan; return (null, null)
  if tp is non-empty: ℹ️ Test Plan pulled from {session.ticket_key}; return (tp, tp)
  ℹ️ No `## Test Plan` on {session.ticket_key} — using the generic bullet
  return (null, null)                                # pr-body.js writes the generic bullet
```

## Confirm

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/pr-body.js" render <<'VARS'
{session.pr_vars as JSON}
VARS
```

```text
preview = that command's .body                       # the project's template filled, or sdlc's own
if session.auto:
  🤖 Auto-resolved — PR title + description accepted (auto): "{session.pr_title}"
  proceed to Phase 6

🟡 Waiting on you — PR title + description

  Title: {session.pr_title}
  ────
  {preview}
  ────

AskUserQuestion → "PR title + description for {session.branch} — how to proceed?"; options:
  (a) "Accept and proceed (recommended)"
  (b) "Edit title — will re-prompt"
  (c) "Edit description — say what to change; the vars are updated and re-rendered"
  (d) "Abort"
```
