# Engineer Override

Loaded by SKILL.md § Multi-round loop when the engineer picks the override. `read_review` is round-state.md § Read the review.

Never silently accept an override. A finding not reachable in normal use takes round-state.md § Decline instead. Before honoring one, push back on every open gating (MEDIUM+) finding; advisory LOW/INFO need no override.

```text
restate every open MEDIUM+ finding — severity, location, and why it genuinely matters
state plainly: "These are legitimate and unresolved. Override and accept them anyway?"
require an explicit second confirmation + a one-line reason
if not confirmed: return to remediate + re-review
open = [{id: f.id, title: f.title} for f in read_review(`--file "{output_path}"` if output_path else session.review_args).latest.in_scope_findings if f.severity in [CRITICAL, HIGH, MEDIUM]]
override = {round: session.round_n, reviewer: session.reviewer_username, reason, findings: open}
(o, ec) = (`node "${CLAUDE_PLUGIN_ROOT}/bin/pr-threads.js" override --pr {session.thread_pr}` if session.thread_pr and not output_path
           else `node "${CLAUDE_PLUGIN_ROOT}/skills/review/bin/review-file.js" override --file "{output_path}"`) < override
if ec != 0: ❌ Error — override not recorded: {o.error}; return to remediate + re-review
session.gate_status = o.gate_status     # "OVERRIDDEN — {reason}"; the round (file or PR record) now holds the override
```
