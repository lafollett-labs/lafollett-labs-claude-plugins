# Not converging

The red flag of SKILL.md Not converging: at least 2 counted rounds, and neither of the last two converged.

```text
finish routing the current batch of events for other lanes first      # the question holds the loop until it is answered
interrupt the lane if it is working
State parked; Hold "<KEY> not converging"
usage = herd-usage.js --session <each session id in the row's Session cell>
log "red-flag | <KEY> | <Model/effort cell> not converging | rounds <a>-<b>, in-scope MEDIUM+ per round, open findings, usage tokens"
up = rung+1's model and effort, capped by the Lane ceiling
options = [restart one rung up at <up> (left out at rung 4, when the lane has no rung, or when <up> raises neither the model nor the effort of the lane's current pair),
           restart at a model and effort the stand-in names,
           run one more review round at the current rung, keep it parked for the stand-in to take over]
AskUserQuestion to the stand-in with that evidence and options; mark the first recommended unless the evidence points to another
reviewers = the answer's reviewers if it names them, else the row's; reviewers suffix = ", reviewers by tier" if reviewers is by tier else ""
match answer:
  one rung up ->
    (m, e) = up; cell = R<rung+1> <m>/<e><reviewers suffix>, as Lane ceiling writes it
  a named model and effort ->
    (m, e) = the model and effort in the answer's text; if either is missing, ask the stand-in for it
    cell = R<k> <m>/<e><reviewers suffix> when rung k's row has that pair, else <m>/<e><reviewers suffix> (no rung)
  one more round ->
    send lane-prompts "resume" with `herdr agent prompt <lane> <text> --wait --until working`; State reviewing; drop the Hold
    log "rung | <KEY> | one more round | stand-in's call"        # the count does not restart: one more failing round raises the flag again
    return
  keep parked ->
    add "<KEY> not converging, parked for you" to the "For <stand-in>" list
    log "rung | <KEY> | keep parked | stand-in's call"
    return
restart --lane <n> --model <m> --effort <e> with lane-prompts "fresh restart"        # <reviewers-flag> from the row's reviewers
Model/effort = cell; State reviewing; drop the Hold
log "rung | <KEY> | <cell> from round <next round> | stand-in's call"
```
