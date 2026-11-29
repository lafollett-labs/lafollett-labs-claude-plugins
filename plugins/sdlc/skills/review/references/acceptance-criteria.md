# Acceptance Criteria

Loaded by SKILL.md Phase 1 § Ticket + acceptance criteria, after § Name. Resolves the criteria Phase 5.5 checks from the branch's story file in `docs/epics/`, else the GitHub issue. All reads run from `{session.review_root}`.

```text
session.story = null; session.ticket_type = null; session.ticket_acs = []; session.ac_source = null; session.deferred_acs = {}
code = session.ticket_key if session.ticket_key and not session.ticket_key.startswith("#") else null
story_file = null
if code:
  story_file = first of `grep -rlE '^\*\*Code:\*\* +{code} *$' docs/epics` (none → null)
for map in `docs/epics/*/.github-state.json` files:             # {"epic": <N>, "issues": {"<filename>": <issueNumber>}}
  if story_file and map.issues[basename(story_file)] and dirname(map) == dirname(story_file): session.issue_number = that number
  if not story_file and session.issue_number in map.issues.values(): story_file = the file in dirname(map) mapped to it
if story_file and not code: code = the story file's **Code:** value

issue = `gh issue view {session.issue_number} --json title,body,labels,state` if session.issue_number and session.gh_ok, else null   # failure → ⚠️ warn, null
criteria(t) = t's Gherkin scenarios (each whole scenario, its steps included) if it has any, else the items of its "Acceptance Criteria" / "Expected Behavior" section (checklist or numbered items), in order — never invented; [] when t is null
story_acs = criteria(contents(story_file)) if story_file else []
if story_acs:      text = contents(story_file); session.ac_source = "story file {story_file}"
elif issue:        text = issue.body;            session.ac_source = "issue #{session.issue_number}"
elif story_file:   text = contents(story_file); session.ac_source = "story file {story_file}"
else:              text = null
session.story = {text, state: issue.state if issue else null} if text else null
session.ticket_type = "Bug" if issue and any label name equals "bug" (case-insensitive) else "Story"

done_at_target = (issue and issue.state == "CLOSED")
  or `git -C "{session.review_root}" grep -qE '{DONE_RE}' "origin/{target_branch}" -- docs/epics` exits 0
  # DONE_RE: ^[[:space:]]*-[[:space:]]*\[[xX]\][[:space:]]*(#[0-9]+[[:space:]]*(—|-)[[:space:]]*)?(\*\*|\[)?{code}([^0-9A-Za-z]|$)   (code set)
  #          or ^[[:space:]]*-[[:space:]]*\[[xX]\][[:space:]]*#{session.issue_number}([^0-9]|$)                                       (issue set)

if session.ticket_key is null:    session.ac_conformance = "skipped — no ticket key resolvable from the branch"
elif done_at_target:              session.ac_conformance = "skipped — {session.ticket_key} is already done at {target_branch}"
elif session.story is null:       session.ac_conformance = "skipped — no issue or story file found for {session.ticket_key}"
else:
  session.ticket_acs = story_acs if story_acs else criteria(text)
  pr_body = stdout of `gh pr view {session.pr.number if session.pr else ""} --json body --jq .body` run from {session.review_root} if session.gh_ok, else ""   # no PR or an error → ""
  for i, ac in enumerate(session.ticket_acs, start=1):
    if a line of text or pr_body marks criterion i deferred to another issue, story or PR (`- [ ] AC-N — <text> — deferred to <#issue or CODE>`, or a note naming its number or text as deferred):
      session.deferred_acs[i] = "deferred to {that target} — \"{the marking line, verbatim}\""
  if session.ticket_acs and len(session.deferred_acs) == len(session.ticket_acs):
    session.ac_conformance = "skipped — every criterion of {session.ticket_key} is deferred"
  else:
    session.ac_conformance = "pending" if session.ticket_acs else "skipped — {session.ticket_key} states no acceptance criteria"

deferred_rows() = [{index: i, ac: session.ticket_acs[i - 1], status: "deferred", evidence: why} for i, why in session.deferred_acs]   # never judged, never gating
```
