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
  outside = issue.body if session.ac_source starts with "issue" else `git -C "{session.review_root}" show "origin/{target_branch}:{story_file}"`   # the ticket outside the diff; a missing file → null
  marked(t, ac) = t marks ac "deferred to <target>": a suffix on its own item, or a note naming it by AC number (alone, in a list or in a range; AC-n is the n-th item of criteria(t), counting from 1) or quoting it   # AC-n resolves within its own t; the criterion it names is matched across text and outside by meaning, never by index or exact wording
  target = the key outside's mark defers to, counted only when it verifies (any other mark, or a failed lookup, defers nothing):
    #N   → N is digits, session.issue_number is set, int(N) is neither it nor session.pr.number, and `gh issue view N --json url,state` shows a URL under /issues/ and state OPEN
    CODE → CODE matches ^[A-Z]{2,5}-[0-9]+$ and != code, `git -C "{session.review_root}" grep -qE '^\*\*Code:\*\* +{CODE} *$' "origin/{target_branch}" -- docs/epics` exits 0, and DONE_RE for CODE does not match there, and an issue a target-branch `.github-state.json` maps CODE's file to is OPEN (`gh issue view`)
  for i, ac in enumerate(session.ticket_acs, start=1):
    if marked(text, ac) and marked(outside, ac):   # a deferral the diff adds, or one the delivering PR removes, does not count
      session.deferred_acs[i] = "deferred to {outside's target} — \"{outside's marking line, verbatim}\""
  session.ac_conformance = "pending" if session.ticket_acs else "skipped — {session.ticket_key} states no acceptance criteria"

deferred_rows() = [{index: i, ac: session.ticket_acs[i - 1], status: "deferred", evidence: why} for i, why in session.deferred_acs.items()]   # never judged
deferred_findings() = [legitimacy-gate.md § Acceptance-criteria conformance's unmet-criterion finding for i, with severity: INFO, description: "{one-line ac} — {why}", recommendation: "Deliver it under the ticket it is deferred to.", verification_receipt: why]
                      for i, why in session.deferred_acs.items()   # same fixed identity: the ledger keeps it OPEN, never gating, and an un-deferred criterion returns as HIGH without a reopen
```
