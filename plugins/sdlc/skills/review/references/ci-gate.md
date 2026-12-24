# Gate 2 Rounds

Loaded by SKILL.md for a Gate 2 round only: § Gate 1 prerequisite in Phase 2, § CI gate in Phase 6 before the severity-gated verdict.

## Gate 1 prerequisite (Gate 2)

Gate 2 is an independent peer review; it presupposes the author closed Gate 1 on this code. Verify that BEFORE PE dispatch, so peer review capital is never spent on un-self-reviewed code.

```text
if session.gate == "Gate 2":
  g = session.gate1
  why = "no Gate 1 round in docs/code-reviews/{session.name}-code-review.md" if g.state == "none"
        else "Gate 1 is still open (round {g.round})" if g.state == "open"
        else "the code changed since Gate 1 closed at {g.sha}" if not same_code(g.sha, session.head_sha)
        else null
  if why and session.auto:              # unattended: record the skip and proceed (a hard exit strands the run)
    🤖 Auto-resolved — {why}; proceeding and recording the skip (auto)
    session.gate1_skip_note = "⚠️ Gate 1 not closed for this code at review start ({why}) — proceeded unattended (auto)"
  elif why:
    🟡 Waiting on you — {why}
    AskUserQuestion → "The PR author has not closed Gate 1 for this code ({why}) — proceed with peer review?"; options:
      (a) "Bounce back — ask the author to close Gate 1 first (recommended); exit"
      (b) "Proceed anyway — record that Gate 1 was skipped"
      (c) "Abort"
    match user_response:
      case (a): restore_stash(); 🛑 exit — the author runs sdlc:review and locks Gate 1 (a clean round; 2 consecutive with --engine pe) on this code
      case (b): session.gate1_skip_note = "⚠️ Gate 1 not closed for this code at review start ({why}) — peer review proceeded by @{session.reviewer_username}"
      case (c): restore_stash(); exit
```

## CI gate

Gate 2 never approves over failed checks on HEAD's code: it binds `session.ci` (read by `gate2` and by `publish-pr.md` Step 4) and, when a check on HEAD failed, adds a CRITICAL finding to `consolidated`.

```text
(ci, ec) = `cd "{session.review_root}" && node "${CLAUDE_PLUGIN_ROOT}/bin/pr-checks.js" check --pr {session.pr.number} --head {session.head_sha} --settle 30`
if ec != 0 or ci is not JSON:                      # fail closed — unread checks never clear the gate (includes "HEAD is not the PR head")
  session.ci = {state: "unreadable", reason: ci.error if ci and ci.error else trim(stderr) or "pr-checks.js exit {ec}"}
else:
  session.ci = {state: ci.state, reason: ci.reason, failed_checks: ci.failed_checks}

if session.ci.state == "failed":
  logs = []
  for c in session.ci.failed_checks where c.run_id:
    tail = last 40 lines of `gh run view {c.run_id} --log-failed`     # empty or failing → "log unavailable"
    logs += ["{c.name}: {tail}"]
  append to consolidated:
    severity:       CRITICAL
    in_scope:       true
    domains:        ["CI"]
    category:       "correctness"
    title:          "CI checks failed on HEAD's code"              # fixed — ledger fingerprint stays stable across rounds
    location:       "(ci-checks)"                                  # fixed sentinel, same reason
    description:    "Checks on {session.head_sha} failed: {each failed_check as "{name} ({link})", or "none listed"}.
                     Failed-step logs: {logs joined, or "none (external CI)"}"
    recommendation: "Fix the failing check(s) and push so they run green on HEAD's code, then re-run Gate 2."
    verification_receipt: the first failed_check link

render "  🔎 CI: {session.ci.state} — {session.ci.reason}"
```

| `session.ci.state` | Gate 2 effect |
| - | - |
| `passed`, `none` | no CI finding; MERGEABLE follows the reviewers' GitHub reviews |
| `failed` | CRITICAL finding → 🚫 BLOCKED; `gate2` returns `OPEN — Gate 2 CI failed: …` |
| `pending`, `incomplete` | no finding; `gate2` returns `OPEN — Gate 2 waiting on CI: …`; no PR approval |
| `unreadable` | no finding; `gate2` returns `OPEN — Gate 2 CI status unreadable: …`; no PR approval |
