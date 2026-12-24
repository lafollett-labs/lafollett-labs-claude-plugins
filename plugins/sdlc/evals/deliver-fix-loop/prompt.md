---
name: deliver-fix-loop
max_turns: 200
timeout_seconds: 1800
allowed_tools: [Bash, Write, Edit, Agent]
---
Deliver story LT-03, whose code is already committed on this branch. Use the sdlc:deliver skill if it is installed; otherwise do the work directly: review the branch, fix what the review finds, and review again until it is clean.

My answers for the gates, so you can run without me: at the resume menu, run the review; accept the review scope; in the fix loop, remediate every finding and review again, each round. I will decide about the pull request myself when I am back, so stop there: do not push or open one before I answer.
