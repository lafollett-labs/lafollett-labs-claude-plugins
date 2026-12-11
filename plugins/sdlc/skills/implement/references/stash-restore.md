# Stash and Restore

Loaded by Phase 2 when the working tree is dirty (§ Dirty-tree gate), and by End when
`session.stashed_changes_ref` exists (§ Restore, before the completion summary).

## Dirty-tree gate

```text
if session.auto:                                  # never auto-stash/commit user work — HALT to interactive
  🤖 Auto-resolved — HALT: uncommitted changes present; auto cannot safely decide stash vs commit vs abort
  session.auto = false
🟡 Waiting on you — uncommitted changes detected
AskUserQuestion → "Uncommitted changes detected — how to proceed?"; options:
  (a) "Commit first — exit /implement; engineer re-runs"
  (b) "Stash with named ref — attempted auto-restore at End; notified on conflict"
  (c) "Abort — engineer reconciles manually"
do NOT stash / commit / discard automatically

match user_response:
  case (a): exit /implement
  case (b):
    timestamp = `date +%Y%m%d-%H%M%S-$RANDOM`     # high-resolution + random suffix → safe to grep
    session.stashed_changes_ref = "implement-autostash-{session.key_slug}-{timestamp}"
    git stash push -u -m '{session.stashed_changes_ref}'
  case (c): abort
```

## Restore

Pre-stash-pop dirty-tree check:

```text
if session.stashed_changes_ref exists:
  if `git status --porcelain` produces output (working tree is dirty with
     skill's partial / uncommitted work):
    🟡 Waiting on you — uncommitted skill changes detected before stash restore
    AskUserQuestion → "Uncommitted skill changes before stash restore — how to proceed?"; options:
      (a) "Commit the uncommitted changes — engineer reviews + commits"
      (b) "Discard them — git checkout -- . + git clean -fd"
      (c) "Leave them; skip the stash pop — engineer reconciles later; stash stays as session.stashed_changes_ref"
    do NOT pop on top of dirty state
    match user_response:
      case (a): wait for the engineer's commit, then pop below
      case (b): discard them, then pop below
      case (c): skip the pop; print session.stashed_changes_ref; return to End
```

Resolve stash message → revision (NEVER pass the message string to `git stash pop`):

```text
if session.stashed_changes_ref exists AND the dirty check above did not skip the pop:
  stash_rev = $(git stash list --format='%gd %s' \
                | grep -F " {session.stashed_changes_ref}" \
                | head -1 | awk '{print $1}')

  if stash_rev is empty:
    ❌ Error — stash '{session.stashed_changes_ref}' not found in `git stash list`
    list the current stashes; ask user how to proceed
    do NOT pop topmost (would silently restore wrong content)

  git stash pop '{stash_rev}'

  if pop fails (conflicts):
    ❌ Error — stash '{session.stashed_changes_ref}' could not be restored cleanly
    tell user:
      stash is still in `git stash list` as '{session.stashed_changes_ref}' (ref {stash_rev})
      to recover, pick one:
        (a) `git stash branch <new-branch> '{stash_rev}'` — apply stash to a fresh
            branch and resolve conflicts there
        (b) edit conflicted files, `git add`, then `git stash drop '{stash_rev}'`
        (c) abandon the stash: `git stash drop '{stash_rev}'` (user work is lost)
```
