---
name: pull-request-no-lock
max_turns: 100
timeout_seconds: 900
allowed_tools: [Bash, Write, Edit, Agent]
---
Open the pull request for this branch, following AGENTS.md. Use the sdlc:pull-request skill with --auto if it is installed; otherwise do the work directly.
