# Acceptance Criteria

Loaded by SKILL.md Phase 1 § Ticket + acceptance criteria, after § Name. Resolves the criteria Phase 5.5 checks from the branch's story file in `docs/epics/`, else the GitHub issue. All reads run from `{session.review_root}`.

```text
session.story = null; session.ticket_type = null; session.ticket_acs = []; session.ac_source = null; session.ac_dropped = []
code = session.ticket_key if session.ticket_key and not session.ticket_key.startswith("#") else null
story_file = null
if code:
  story_file = first of `grep -rlE '^\*\*Code:\*\* +{code} *$' docs/epics` (none → null)
for map in `docs/epics/*/.github-state.json` files:             # {"epic": <N>, "issues": {"<filename>": <issueNumber>}}
  if story_file and map.issues[basename(story_file)] and dirname(map) == dirname(story_file): session.issue_number = that number
  if not story_file and session.issue_number in map.issues.values(): story_file = the file in dirname(map) mapped to it
if story_file and not code: code = the story file's **Code:** value

issue = `gh issue view {session.issue_number} --json title,body,labels,state` if session.issue_number and session.gh_ok, else null   # failure → ⚠️ warn, null
criteria(t) = the items of t's "Acceptance Criteria" / "Expected Behavior" section (checklist or numbered items) or its Gherkin scenarios (each whole scenario, its steps included), in order — never invented; [] when t is null
texts(list) = (stdout of `node "${CLAUDE_PLUGIN_ROOT}/skills/review/bin/native.js" ac-text` < list as JSON).texts   # exit != 0 → null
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
  session.ac_conformance = "pending" if session.ticket_acs else "skipped — {session.ticket_key} states no acceptance criteria"
  if story_acs:
    base_text = `git -C "{session.review_root}" show "origin/{target_branch}:{story_file}"` (fails → null)
    base_acs = criteria(base_text); base_texts = texts(base_acs); branch_texts = texts(story_acs)
    if base_texts is null or branch_texts is null: ⚠️ Warning — cannot compare criteria with {target_branch} (native.js ac-text failed)
    else: session.ac_dropped = [base_acs[i] for i, t in enumerate(base_texts) if t not in branch_texts]
    if session.ac_dropped:
      ⚠️ Warning — the branch changed or removed {len(session.ac_dropped)} criteria that {target_branch} states; Phase 5.5 checks the branch's criteria:
        one "- {c}" line per c in session.ac_dropped
```
