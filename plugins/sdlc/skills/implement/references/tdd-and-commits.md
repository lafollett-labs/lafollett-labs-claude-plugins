# TDD and Commits

Loaded by Phase 4 on the Standard path, before the first test is written.

## Contents

- TDD discipline
- Test quality
- Code comments
- Commit discipline
- Scope expansion

## TDD discipline

```text
for each behavior in plan:
  red:    write failing test FIRST — never write implementation before this exists
  green:  write minimum code to pass — only after red exists AND is verified failing
  blue:   refactor for clarity without changing behavior
  verify: run test suite after each red/green cycle

NEVER batch tests and implementation in one pass
```

## Test quality

Assert what a consumer of the unit observes, never what its dependencies receive, store or compute; a test must survive a rewrite that keeps the behavior. Pick the lowest layer that proves the behavior, map each story acceptance criterion to at least one test, and write none for a getter, a private method, or behavior another test already proves.

## Code comments

Express intent in code first: names, small functions, and tests carry the why. In the blue step, prefer extracting a well-named method over explaining a block. Write a comment only for a non-obvious constraint the code cannot show (an external-bug workaround, a framework gotcha, a surprising invariant), and keep it to one line. Keep ticket keys, change narration, and "guarded by <test>" pointers out of code comments; the commit, PR, and `git blame` carry that history.

## Commit discipline

```text
commit message subject: "<type>[(scope)][!]: <description>"   # Conventional Commits; the ticket key is not required

examples (the key lives in the branch: feat/42-add-title-search for #42, feat/LT-02-add-title-search for LT-02):
  feat(search): add search by title
  test(search): cover title search with no matches
  refactor(search): extract the title query builder

before each commit, check the subject:
  r = node "${CLAUDE_PLUGIN_ROOT}/bin/git-conventions.js" commits <<'SUBJECT'
  {subject}
  SUBJECT
  if not r.ok: reword the subject per r.offenders[0].error; never commit an offender

commit message body (when the commit implements one or more ticket ACs):
  add a footer line listing the AC indices implemented by this commit:
    "AC: 1, 3"
  bare numbers: "#1" in a commit message links issue #1 on GitHub
  AC indices match those in the Phase 3 AC → behavior map

after each commit:
  if session.draft_pr is unset:
    (v, ec) = `gh pr view --json number,state`
    if ec == 0 and v.state == "OPEN": session.draft_pr = v.number          # the branch already has a PR
    else:
      invoke skill sdlc:pull-request with $ARGUMENTS = join_nonempty(["--draft", ("--auto" if session.auto else "")], " ")
      session.draft_pr = the draft PR number it reports, else "declined"   # a declined push is never re-asked this run
      continue
  if session.draft_pr != "declined" and `git push` exits non-zero:   # its own Bash call, never chained
    ⚠️ Warning — could not push {session.branch_name}: {first stderr line}; the commit is local only
```

## Scope expansion

```text
expansion check compares CURRENT work against session.ticket_acs (the original
ticket ACs from Phase 1), NOT just the approved plan

if implementation requires work outside the ticket ACs:
  🛑 Hard stop — scope expansion detected
  surface the growth to the user in the question context:
    - the ticket ACs (session.ticket_acs)
    - what the approved plan covered
    - what the work now requires (in plain English)
  AskUserQuestion → "Work exceeds the ticket ACs — how to proceed?"; options:
    (a) "Approve expansion — re-plan to include it"
    (b) "Re-plan — rescope the approach"
    (c) "Defer — open a follow-up issue for the extra work (sdlc:plan create-standalone)"
  do NOT silently expand
```
