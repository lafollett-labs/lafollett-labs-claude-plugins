# Spike Delivered

Loaded by `sdlc:deliver` Phase S, when implement committed only a findings doc under `docs/spikes/`, or from resume Menu D.

```text
# sdlc:implement already wrote + committed the findings doc, printed its spike summary, and labelled the
# issue status:in-progress. There is no code to review or ship.
✅ Done — spike delivered (no PR)
  - Ticket:    {session.ticket_key}
  - Branch:    {session.branch}
  - Spike doc: {the docs/spikes/{key_slug}-*.md path}
  - Review:    skipped (research, no code)
  - PR:        skipped (nothing to ship)
if session.auto_decisions: print "Auto log:\n" + join(session.auto_decisions, "\n")
next: share the findings doc; if the decision is "build it", create a follow-up issue and re-run sdlc:deliver on it
exit
```
