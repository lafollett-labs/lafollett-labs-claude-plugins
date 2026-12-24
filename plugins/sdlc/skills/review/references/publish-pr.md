# Publish to the PR

Loaded by SKILL.md at Phase 7 for a PR Review, after publish.md Step 3 and publish-issue.md. `resolve_channel` and the templates are slack-templates.md's, which SKILL.md loads with this file when Slack is on. Every `gh` call runs from `{session.review_root}`.

## Contents

- Step 4 — PR comment + verdict (PR Reviews only)
- Step 5 — Slack post (optional, PR Reviews only)

## Step 4 — PR comment + verdict (PR Reviews only)

```text
if review_type != "PR Review" or output_path is null: skip Step 4
session.pr_comment_url = null

if session.auto:
  🤖 Auto-resolved — posting the summary comment on PR #{session.pr.number}
  user_response = yes
else:
  AskUserQuestion → "Post a summary comment on PR #{session.pr.number}?"; options:
    (yes) "Post summary comment + apply the verdict"
    (no) "Skip PR comment + verdict" + (" — this round then exists only in {output_path}" if session.gate == "Gate 2" else "")

if user_response == yes:
  tmp = `mktemp -d`                    # OS temp dir, never the worktree
  write to "{tmp}/review-comment.md":
    verdict line + gate status
    "CI: {session.ci.state} — {session.ci.reason}" (Gate 2 only)
    "{session.gate1_skip_note}" if session.gate1_skip_note
    in-scope counts by severity        # in-scope basis matches the Slack {issues_list}
    "[Review file]({review_file_url})" if review_file_url else "Gate 2 review — this comment is the round's record" if session.gate == "Gate 2" else "Review file not pushed — see {output_path} on the reviewer's machine"
    key in-scope findings (one line each, CRITICAL/HIGH/MEDIUM only)
    action items (Must Fix)
  out = `gh pr comment {session.pr.number} --body-file "{tmp}/review-comment.md"`
  if exit != 0:
    ⚠️ PR comment not posted — {stderr}; the verdict below carries the summary itself
  else:
    session.pr_comment_url = the first https URL containing "#issuecomment-" in out, else session.pr.url

  if lower(session.pr.author.login) == lower(session.reviewer_username):
    ℹ️ Own PR — the verdict stands as the comment; GitHub has no self-review approval
  else:
    write to "{tmp}/review-verdict.md": "{session.verdict} — full summary: {session.pr_comment_url}" if session.pr_comment_url else the contents of "{tmp}/review-comment.md"
    match session.verdict:
      case "✅ APPROVED" if session.ci_hold:   # Gate 2 CI hold (references/ci-gate.md): never approve over unfinished or unread checks
        ⏳ PR approval withheld — {session.gate_status}; {CI_NEXT[session.ci.state]}
          # CI_NEXT: pending → "re-run Gate 2 once the checks finish"
          #          incomplete → "re-run the cancelled checks, then re-run Gate 2"
          #          unreadable → "fix the gh error, then re-run Gate 2"
          #          any other state (a gate2 status error) → "fix the gate2 error, then re-run Gate 2"
      case "✅ APPROVED":
        git -C "{session.review_root}" fetch --quiet origin "refs/pull/{session.pr.number}/head"
        head_now = `gh pr view {session.pr.number} --json headRefOid --jq .headRefOid`
        if that exits non-zero or head_now !~ ^[0-9a-f]{40}$:
          ⚠️ PR head unreadable — not approving; re-run Gate 2: {session.pr.url}
        elif not same_code(head_now, session.head_sha):
          ⚠️ PR head {head_now} changed code since the review — not approving unreviewed code: {session.pr.url}
        else:
          `gh pr review {session.pr.number} --approve --body-file "{tmp}/review-verdict.md"`
      case "⚠️ CHANGES REQUESTED" | "🚫 BLOCKED":
        `gh pr review {session.pr.number} --request-changes --body-file "{tmp}/review-verdict.md"`
    if the gh pr review call exited non-zero (e.g. HTTP 422):
      ⚠️ verdict not applied — {stderr}; set it in the PR UI: {session.pr.url}; continue
  rm -f "{tmp}/review-comment.md" "{tmp}/review-verdict.md"; rmdir "{tmp}"
```

## Step 5 — Slack post (optional, PR Reviews only)

```text
if review_type != "PR Review" or not session.settings.slack.enabled: skip Step 5
channel = resolve_channel()                    # null → slack disabled, no channel, or channel not found
if channel is null: skip Step 5

message = the slack-templates.md "Review Verdict" template — Approved, or Changes Requested / Blocked — with
  pr_number = session.pr.number, title = session.pr.title, pr_url = session.pr.url,
  issues_list per its Variable table, pr_comment_url = session.pr_comment_url or session.pr.url,
  review_file_url = review_file_url from Step 3, else session.pr_comment_url, else session.pr.url
if channel.id is null:
  print message in the slack-templates.md § Fallback copy-paste block; skip Step 5

# Thread under the PR Announcement: newest-first search, trusted only when the text holds the PR URL.
candidates = mcp__plugin_slack_slack__slack_search_public(query="\"{session.pr.url}\" in:#{channel.name}", sort="timestamp", sort_dir="desc")
verified   = [m for m in candidates if session.pr.url in m.text]
parent_ts  = min(verified, key=m.message_ts).message_ts if verified else null   # oldest verified = the announcement; none → top-level

if session.auto:
  🤖 Auto-resolved — posting the review verdict to #{channel.name} ({"thread" if parent_ts else "top-level: no announcement found"})
  user_response = yes
else:
  AskUserQuestion → "Post the review verdict to #{channel.name}?"; options:
    (yes) "Post it"
    (no) "Skip Slack post"
if yes:
  mcp__plugin_slack_slack__slack_send_message(channel_id = channel.id, thread_ts = parent_ts, reply_broadcast = false, message = message)
  report the posted message_ts; on failure ⚠️ report and continue
```
