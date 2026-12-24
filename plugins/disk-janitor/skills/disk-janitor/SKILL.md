---
name: disk-janitor
description: Report what is using the drive and what is safe to reclaim, largest first, with live work marked in use. Use when the user asks what is filling their disk, why the drive is full, how much space build output, package caches, worktrees, games, models or VM disks take, or what can be cleared without breaking a running agent session or build. Reports only. For old plugin versions under ~/.claude/plugins, use plugin-janitor.
argument-hint: "[nothing, for the whole home folder | --root <folder>]"
---

# Disk Janitor

## Run it

```bash
# $CLAUDE_PLUGIN_ROOT is unset in some contexts, where it expands to /skills/...
DJ="${CLAUDE_PLUGIN_ROOT:-}/skills/disk-janitor/scripts/disk_janitor.py"
if [ ! -f "$DJ" ]; then
  DJ=$(python3 -c "
import json, pathlib, sys
reg = pathlib.Path.home() / '.claude/plugins/installed_plugins.json'
rel = 'skills/disk-janitor/scripts/disk_janitor.py'
try:
    plugins = json.loads(reg.read_text()).get('plugins') or {}
except Exception:
    plugins = {}
for key, entries in plugins.items() if isinstance(plugins, dict) else []:
    if key.partition('@')[0] != 'disk-janitor':
        continue
    for entry in entries or []:
        script = pathlib.Path(entry.get('installPath', '')) / rel
        if script.is_absolute() and script.is_file():
            print(script); sys.exit(0)
sys.exit(1)
" || true)
fi

# `|| true` is load-bearing: find exits 1 with no ~/.claude/skills.
[ -f "$DJ" ] || DJ=$(find ~/.claude/skills -path "*/disk-janitor/scripts/disk_janitor.py" \
                       -print -quit 2>/dev/null || true)

[ -f "$DJ" ] || { echo "disk-janitor: cannot resolve disk_janitor.py" >&2; exit 1; }

python3 "$DJ"          # takes about a minute; allow 90 seconds
```

| Flag | |
| - | - |
| `--root <folder>` | list one folder only; home is still searched for live work that links to it |
| `--seconds <n>` | time limit, default 60; what it did not reach is named |
| `--json` | every field, sizes in bytes |

## Read it back

Lead with free space now and after, then the largest items under each mark. Pass on every folder it
skipped or did not finish: those sizes are missing from the totals.

| Mark | Meaning |
| - | - |
| `rebuildable` | a tool can make it again, and every liveness check found it idle |
| `in use` | live work needs it, or a check could not answer; the reason follows |
| `operator's decision` | personal, or possibly the only copy |

```text
the report is the whole job: remove nothing, and offer no removal of an "operator's decision" item
"in use" stands even when it looks stale; say the reason and let the user judge
the list names the user's private folders: keep it out of issues, PRs, commits and chat channels
```
