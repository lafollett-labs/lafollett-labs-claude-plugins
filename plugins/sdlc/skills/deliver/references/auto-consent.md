# Auto Consent Banner

Loaded by `sdlc:deliver` Phase 0.5, on a fresh `--auto` run only.

Disclosure only (no reply), reached on `session.auto` AND `entry == "fresh"`. The auto stops are implement's plan gate (next phase) and any later Copilot confirm; this banner makes that approval informed consent.

```text
acs = the ticket's ACs + title + type: `gh issue view {session.issue_number} --json title,body,labels`, or the story file in docs/epics/; [] if unavailable
run ${CLAUDE_PLUGIN_ROOT}/references/settings.md's load_settings()    # binds session.settings (user file + repo file)

🤖 Auto-resolved — entering auto mode for {session.ticket_key} (fresh run, approved by @{session.engineer})
print (no reply — the plan approval below is your one decision now):
> AUTO MODE — {session.ticket_key} {title} ({type})
> Scope: {1–3 line AC summary, or "ACs unavailable — proceeding on ticket key only"}
> Your stop now is the upcoming PLAN approval{" (--incident: a plan reviewer answers it; you decide only on escalate)" if session.incident}. Approving it runs the rest unattended:
>   TDD implementation (a draft PR opens after the first commit) → sdlc:review to a LOCKED Gate 1
>   (remediating or declining every MEDIUM+ finding) → PR marked ready → one Copilot confirm, only if a MEDIUM+ Copilot thread needs a decision
>   → issue labelled status:in-review{" → PR announced in Slack" if session.settings.slack.enabled and not session.no_slack}.
> I will HALT and hand back if: it's a spike, a finding can't be resolved or stops making progress,
>   an override is needed, or review's convergence controller escalates (HUMAN_GATE).

session.auto_decisions.append("Phase 0.5 — auto run consented for {session.ticket_key} by @{session.engineer}")
goto Phase 1
```
