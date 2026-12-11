# Settings

Every sdlc skill reads one merged settings object, bound once per session by `load_settings()`. A skill flag that names a setting overrides it for that run.

| Layer (later wins) | Path | Committed |
| - | - | - |
| defaults | below | — |
| user | `~/.claude/sdlc.json` | no |
| repo | `{repo_root}/.claude/sdlc.json` (`repo_root` = `git rev-parse --show-toplevel`) | yes |

## Defaults

```json
{
  "pullRequest": { "reviewers": [], "draft": false },
  "slack": { "enabled": false, "channel": "" },
  "review": { "engine": "native", "effort": "", "maxFindings": "all", "rulesFiles": [], "searchRoots": [], "modelByTier": true, "maxParallelPes": 2, "advisoryThreads": "resolve", "maxRounds": 8 },
  "merge": { "extraChecks": [] }
}
```

| Key | Type | Meaning |
| - | - | - |
| `pullRequest.reviewers` | string[] | GitHub logins or `org/team` slugs requested on a new PR; empty → CODEOWNERS, then ask |
| `pullRequest.draft` | bool | keep a newly created PR a draft: its reviewers are requested at create, and the run stops before Gate 2 and `gh pr ready` |
| `slack.enabled` | bool | false → every Slack step is a no-op |
| `slack.channel` | string | the channel name (`#eng`) every Slack post goes to |
| `review.engine` | string | `native` runs the built-in `/code-review`; `pe` (deprecated) dispatches the stack PEs (`--engine` overrides) |
| `review.effort` | string | native `/code-review` level, `low` to `max`; empty → the review tier picks `medium`, `high` or `xhigh`, and `xhigh` when only epics, stories or ADRs changed (`--effort` overrides) |
| `review.maxFindings` | string | native findings cap: `"all"` or a count as a string (`"10"`); `--max-findings` overrides |
| `review.rulesFiles` | string[] | repo paths of rules the native review enforces (an ADR rules table, a domain guide), relative to `repo_root` |
| `review.searchRoots` | string[] | sibling repo paths, relative to `repo_root`, that PEs may read below DEEP |
| `review.modelByTier` | bool | run each PE on the model its review tier warrants |
| `review.maxParallelPes` | positive integer | suite-running PEs dispatched at once (default 2); pe-governance and domain PEs are never capped |
| `review.maxRounds` | positive integer | Gate 1 rounds per cycle before open MEDIUM+ findings stop at HUMAN_GATE (default 8); a clean round still locks |
| `review.advisoryThreads` | string | a LOW/INFO finding's PR thread: `resolve` replies with the advisory note and resolves it (advisories never gate); `open` leaves it for the author, so Gate 2's 0-unresolved rule makes every advisory a decision |
| `merge.extraChecks` | list of objects | a project's own Gate 2 / merge-ready checks: `{name, command?, expect?, paths?, when?, timeoutSeconds?}` (`bin/pr-gate.js` header). `pr-checks.js` reads it from the user layer and the repo layer **at `origin/<base>`**, never the PR's copy |

```json
{ "merge": { "extraChecks": [
  { "name": "local gate receipt", "command": "npm run receipt", "expect": "passed at {head}", "when": "merge" },
  { "name": "cargo audit quoted", "expect": "cargo audit", "paths": ["**/Cargo.lock"], "when": "both" }
] } }
```

## load_settings

```text
load_settings():
  s = copy(DEFAULTS)
  for path in ["~/.claude/sdlc.json", "{repo_root}/.claude/sdlc.json"]:
    if Read(path) fails: continue                     # a missing file adds nothing
    if its content is not a JSON object:
      ⚠️ Warning — {path} is not a JSON object; ignoring it
      continue
    merge(s, parsed, path, "")
  session.settings = s

merge(base, over, path, prefix):                      # the later layer wins key by key
  for key, value in over:
    name = prefix + key
    if key not in base: continue                      # unknown keys are ignored
    if base[key] is an object:
      if value is an object: merge(base[key], value, path, name + ".")
      else: ⚠️ Warning — {path}: {name} must be an object; ignoring it
    elif type(value) == type(base[key]) and (value is not an array or every item is a string or name == "merge.extraChecks"):
      base[key] = value                               # an array replaces the lower layer's array whole
    else:
      ⚠️ Warning — {path}: {name} must be {type(base[key])}; keeping {base[key]}
```
