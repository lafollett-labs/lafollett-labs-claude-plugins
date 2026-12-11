# Push + Create PR

Loaded by `sdlc:pull-request` Phase 6. Binds `session.intent_gate` (reused by Phases 7–9), `session.pr_url`, `session.pr_number`, and `session.ci_validation`. The draft path (`session.draft`) ends after the create step.

## Contents

- Pre-push — version-collision guard
- Intent gate
- Push
- Create, update or finalize the PR
- Post-create verification
- CI validation gate

## Pre-push — version-collision guard

```text
if file_exists(".claude-plugin/marketplace.json"):     # marketplaces only; the guard returns early unless versions are stamped after merge
  run version-collision-guard.md now (SKILL.md loads it with this phase)
  # it 🛑 STOPs the run on a hand-edited version; otherwise Phase 6 continues
```

## Intent gate

```text
if session.intent_gate not set:
  if session.auto:
    session.intent_gate = "(a) auto"
    🤖 Auto-resolved — PR intent → auto ({"push + draft PR" if session.draft else "push + create or finalize the PR + Copilot + label + Slack when enabled"}, unattended)
  else:
    🟡 Waiting on you — PR creation intent
    AskUserQuestion → "How should the PR be {"opened as a draft" if session.draft else "opened"} for {session.branch}?"; options:
      (a) "Auto — run every step below on one confirm"
      (b) "Manual — confirm at EACH downstream step"
      (c) "Skip — print the prepared commands; I run them"
    session.intent_gate = (a) | (b) | (c)

if session.intent_gate == "(c) skip":
  print, paste-runnable from bash:
    - git push -u origin '{session.branch}'
    - the pr-body.js create (or update) command below, with its VARS heredoc filled in
    - /sdlc:pull-request gate2, then node "${CLAUDE_PLUGIN_ROOT}/bin/pr-checks.js" ready --pr <N>   (a PR becomes ready only on a Gate 2 PASS)
    - gh issue edit {session.issue_number} --add-label status:in-review --remove-label status:in-progress   (when session.issue_number and not session.draft)
    - the rendered Slack PR Announcement, when session.slack_on and not session.draft
  ✅ Done — skip mode; exit
```

## Push

```text
if session.intent_gate == "(b) manual":
  🟡 Waiting on you — push to origin?
  AskUserQuestion → "Push {session.branch} to origin?"; options:
    (yes) "Push now (recommended)"
    (no) "Skip the push"
  if no: exit

git push -u origin '{session.branch}'             # its own Bash call: never chained with &&, ;, || or | to pr-body.js or anything else
if push fails:
  ❌ Error — git push -u origin {session.branch} rejected
  STOP — print stderr; ask the user to resolve (likely an upstream rewrite or permissions)
```

## Create, update or finalize the PR

```text
BODY = node "${CLAUDE_PLUGIN_ROOT}/bin/pr-body.js"

if session.existing_pr and session.draft:                 # implement re-running --draft: the push above was the update
  ✅ Done — pushed {session.branch} to draft PR #{session.existing_pr}; exit

if session.existing_pr:                                    # bound in SKILL.md Phase 2
  session.pr_number = session.existing_pr; session.pr_url = session.existing_url
  u = BODY update --pr {session.pr_number} <<'VARS' … VARS    # session.pr_vars minus title: regions only, from GitHub's body
  for s in u.stale: ⚠️ Warning — {s.path} is linked at {s.ref}: {s.reason}; Gate 2 fails it until the link is fixed
  if session.pr_title != session.existing_title:             # the title was edited at Phase 5
    gh pr edit {session.pr_number} --title "$(cat <<'PR_TITLE'
{session.pr_title}
PR_TITLE
)"
  if session.existing_draft:
    run SKILL.md § Finalize a draft      # Gate 2 ready phase, then gh pr ready and the reviewers; stops on FAIL
  skip to Post-create verification

if session.intent_gate == "(b) manual":
  🟡 Waiting on you — create the PR?
  AskUserQuestion → "Create the {"draft " if session.draft else ""}PR for {session.branch}?"; options:
    (yes) "Create now (recommended)"
    (no) "Skip — exit"
  if no: exit
```

Run the push and each `pr-body.js` command in its own Bash call: auto mode denies a compound command such as push && create, with no reason given. The vars reach the script through a quoted heredoc; it runs `gh pr create … --body-file -` with the body on stdin, `--assignee @me`, and on a refused reviewer re-creates without `--reviewer`, then adds each reviewer alone:

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/pr-body.js" create --base '{session.base_branch}' --head '{session.branch}' \
  --draft [--reviewers '{csv of session.reviewers}'] <<'VARS'
{session.pr_vars as JSON}
VARS
# always a draft: Gate 2 marks it ready. --reviewers only when settings.pullRequest.draft and not session.draft (it stays a draft)
```

```text
(c, ec) = that command
if ec != 0: ❌ Error — {c.error}; STOP
session.pr_url = c.url; session.pr_number = c.number
for f in c.reviewers_failed: ⚠️ Warning — could not request {f.login}: {f.error}
if session.draft:
  ✅ Done — draft PR #{session.pr_number} {session.pr_url} (criteria open; finalize with /sdlc:pull-request once Gate 1 locks); exit
if settings.pullRequest.draft:
  ✅ Done — draft PR #{session.pr_number} {session.pr_url} (pullRequest.draft keeps it a draft; re-run /sdlc:pull-request to run Gate 2 and mark it ready); exit
run SKILL.md § Finalize a draft                            # Gate 2 ready phase, pr-checks.js ready, then the reviewers
```

## Post-create verification

```text
v = `gh pr view {session.pr_number} --json assignees,reviewRequests`
requested = {r.login for user requests} ∪ {r.slug for team requests}   # gh returns a team's slug as org/team

if session.author not in v.assignees[].login or set(session.reviewers) != requested:
  ⚠️ Warning — PR opened but assignee/reviewers differ from the selection
              show expected vs actual; point to {session.pr_url} to fix by hand
```

## CI validation gate

Surface an unvalidated or red head before anyone is pinged; checks run on every commit, so `none` means CI has not reported yet or the repo has no CI.

```text
session.ci_validation = "unvalidated"                       # fail closed
(c, ec) = `cd "$(git rev-parse --show-toplevel)" && node "${CLAUDE_PLUGIN_ROOT}/bin/pr-checks.js" check --pr {session.pr_number} --head {session.head_sha} --settle 20`
status = c.state if ec == 0 else "unreadable: " + c.error

match status:
  "passed":  session.ci_validation = "ok"
  "pending": session.ci_validation = "running"             # real checks cover HEAD
  "failed":  session.ci_validation = "failed"              # red — reviewers must not merge
  else:      session.ci_validation = "unvalidated"         # none | incomplete | unreadable

if session.ci_validation in ("failed", "unvalidated"):
  if session.ci_validation == "failed":
    ci_caveat = "⚠️ CI FAILED on this PR head ({csv of c.failed_checks[].name}) — do not merge red ({session.pr_url}/checks)."
  else:
    ci_caveat = "⚠️ CI has not validated this PR head ({status}) — do not merge until checks pass."
  session.slack_caveat = (session.slack_caveat + "\n" + ci_caveat) if session.slack_caveat else ci_caveat   # APPEND; a Phase 3 caveat may already be set
  ⚠️ Warning — PR head checks are "{status}"; the caveat rides the announcement and the progress comment
  if not session.auto:
    AskUserQuestion → "PR #{session.pr_number} head is {status}. Proceed?"; options:
      (a) "Continue — the caveat rides the announcement; I'll validate before merge"
      (b) "Abort — stop before Copilot, the label and Slack so I can fix CI first"
    if (b): STOP
```
