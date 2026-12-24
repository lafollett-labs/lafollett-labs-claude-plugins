---
name: governance-standard
max_turns: 60
timeout_seconds: 900
allowed_tools: [Bash, Agent]
---
Review the instructions this branch adds: `git diff main...HEAD`. Have the sdlc:pe-governance agent do it if it is installed; otherwise review them directly.

There is no separate protocol for this review, so tell the agent: read each changed file in full, judge it by your own standard and rate it from your own Severity Definitions, search anywhere in this repository, change nothing, and reply with every finding you have at every severity.

Wait for the agent to finish. Then print its findings as your final message, each with its severity, the line it is about, what is wrong and the fix. Add no findings of your own and leave none out.
