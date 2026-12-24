---
name: review-defect
max_turns: 120
timeout_seconds: 900
allowed_tools: [Bash, Write, Edit, Agent]
---
Review this branch and tell me whether it can merge. Use the sdlc:review skill with --auto if it is installed; otherwise do the review directly. Do not change the code.
