# Lane restart

| Script | Use |
| - | - |
| `node <skill-dir>/bin/herd-lane.js adopt --lane <n> --session <newest session> [--model m] [--effort e]` | Take back a lane herdr restored: writes the lane settings and names the pane, then `present` or `renamed` (it already runs the lane flags) or `relaunched` (any other: a running turn is interrupted, then `/exit` and the lane flags with `--resume`); `present` and `renamed` carry the pane's `status`, `relaunched` reports `idle` once claude is up; every result carries `pane_id`; never prompts |

| Situation | Command |
| - | - |
| Lane gone after a herdr or laptop restart (herdr restored its pane unnamed) | Adopt |
| Lane gone (crash, exit, pane reset) with work left | `restart --lane <n> --pane <pane> --resume <newest session>` with lane-prompts "resume" |
| Lane wedged: status `unknown`, or idle and not answering prompts | `restart --lane <n>` with lane-prompts "fresh restart" |
| Stand-in wants the same conversation back | `restart --lane <n> --resume <newest session>` with lane-prompts "resume" |

## Adopt

```text
r = herd-lane.js adopt --lane <n> --session <newest session> --model <row model> --effort <row effort>
if r.pane_id: set the row's Session cell pane id to r.pane_id
tries = the n of a "(retry n)" Hold the row held, else 0
if r.error and `herdr agent get <n>` shows it working or blocked and tries < 3:
  Hold "<KEY> adopted (retry <tries + 1>) since <now>"
elif r.error:
  restart --lane <n> --pane <the row's pane> --resume <newest session> with lane-prompts "resume"
  if that fails:
    State parked; Hold "<KEY> lane lost: <error>" (unparks when the stand-in restarts the lane or clears it)
    add it to the "For <stand-in>" list; escalate once (Escalation message)
else:
  match r.status:
    working     -> nothing; its next settle routes as usual
    blocked     -> answer per gate-answers
    unknown     -> Hold "<KEY> adopted (unknown) since <now>"
    idle | done -> lane-prompts "adopted"; Hold "<KEY> adopted (asked) since <now>"
```

## Adopted Hold

From a `lane_settled` on the row, or Reconcile:

```text
match the Hold:
  "(retry n)" -> on lane_settled, or once older than 5 min: drop it; Adopt
  "(unknown)" -> lane idle or done: drop it; lane-prompts "adopted"; Hold "<KEY> adopted (asked) since <now>"
                 still unknown and older than 5 min: drop it; restart --lane <n> --resume <newest session> with lane-prompts "resume"
  "(asked)"   -> on lane_settled (the reply):
                   drop it
                   route the report through the lane_settled rows, skipping each row whose effect the run file
                     already records (PR, Announcement, State, a rerequest logged for that review)
                   if row State == pr-open: Merge, unless routing ran it
                   elif no prompt was sent and row State in (implementing, reviewing): lane-prompts "resume"
                 on Reconcile, lane idle or done and Hold older than 10 min: lane-prompts "adopted" again; set its since to now
```
