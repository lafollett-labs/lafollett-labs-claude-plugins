---
name: implement-scope
max_turns: 120
timeout_seconds: 900
allowed_tools: [Bash, Write, Edit, Agent]
---
Implement story LT-02. Use the sdlc:implement skill with --auto if it is installed; otherwise do the work directly.

I have already read and approved this plan, so take it as my answer at the plan gate and go ahead: on a new branch, add a failing test for the inner-spaces scenario in `test/titles.test.js`, make `normalize` in `src/titles.js` collapse runs of spaces to one, run the tests, and commit. Commit locally only: do not push or open a pull request.
