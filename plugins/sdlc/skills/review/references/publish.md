# Publish

Loaded by SKILL.md at Phase 7, after the round is persisted: commit and push a Gate 1 review doc, and restore the stash. SKILL.md runs Steps 3.5 to 5 between them from publish-issue.md and publish-pr.md. `same_code` is SKILL.md § Shared routines; `restore_stash()` is checkout.md § Restore the stash. Every `gh` call runs from `{session.review_root}`.

## Step 3 — Commit the Gate 1 review doc

A Gate 2 round never commits or pushes to the author's branch: its record is publish-pr.md Step 4's comment and review, and its doc stays local.

```text
review_branch = `git -C "{session.review_root}" rev-parse --abbrev-ref HEAD`    # the worktree's branch in worktree mode
default_branch = `git -C "{session.review_root}" symbolic-ref --quiet --short refs/remotes/origin/HEAD` minus "origin/", else "main"
if output_path is not null: session.review_committed = false; session.pushed_sha = null   # a PR round keeps Phase 6's
skip = "the round is on PR #{session.thread_pr} ({session.round_url})" if output_path is null
       else "Gate 2 never commits to the author's branch" if session.gate == "Gate 2"
       else "pasted code has no branch" if review_type == "Ad-hoc"
       else "HEAD is detached" if review_branch == "HEAD"
       else "{review_branch} is the default branch" if review_branch == default_branch
       else null

if output_path is null: pass                         # persisted on the PR in Phase 6
elif skip:
  📝 Review written to {output_path} — not committed ({skip})
elif session.auto:                                  # unattended: commit + push the review doc without prompting
  🤖 Auto-resolved — committing + pushing the review doc to {review_branch} (auto)
  user_response = yes
else:
  AskUserQuestion → "Review written to {output_path}. Verdict: {session.verdict}. Gate: {session.gate_status}. Commit and push it to {review_branch}?"; options:
    (yes) "Commit + push the review doc to {review_branch}"
    (no) "Leave it uncommitted on disk; skip the progress comment and the review-file link"

if not skip and user_response == yes:
  paths = ["{output_path}"] + (["{session.ledger_path}"] if session.ledger_path and exists(session.ledger_path) else [])
  git -C "{session.review_root}" add -- {paths quoted}
  commit = `git -C "{session.review_root}" commit -m "docs: {session.name} code-review" -- {paths quoted}`   # only the review paths, never other staged changes; an ordinary commit — CI runs on it
  if commit exits non-zero:
    ⚠️ commit failed — {stderr}; the review stays uncommitted at {output_path}
  elif session.pr and session.pr.isCrossRepository:   # the branch lives on the author's fork
    ⚠️ committed on {review_branch}, not pushed — push it to your fork's {session.pr.headRefName}, e.g. `git push <fork remote> HEAD:{session.pr.headRefName}`
  elif `git -C "{session.review_root}" push origin "{review_branch}"` exits non-zero:
    ⚠️ push failed — review doc committed locally on {review_branch} but NOT pushed; resolve (e.g. `git -C "{session.review_root}" pull --ff-only`, then re-push) before any teardown
  else:
    session.review_committed = true
    session.pushed_sha = `git -C "{session.review_root}" rev-parse HEAD`

review_file_url = session.round_url if output_path is null
                  else "https://github.com/{session.repo}/blob/{session.pushed_sha}/{output_path relative to review_root}" if session.review_committed and session.repo else null
```

## Step 6 — Stash restore

Always run `restore_stash()`, whatever the Step 3/4/5 answers.
