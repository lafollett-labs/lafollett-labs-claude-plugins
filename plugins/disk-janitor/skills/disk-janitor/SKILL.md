---
name: disk-janitor
description: Report what is using the drive and what is safe to reclaim, largest first, with live work marked in use, then remove the items the user approves. Use when the user asks what is filling their disk, why the drive is full, how much space build output, package caches, worktrees, games, models or VM disks take, or what can be cleared without breaking a running agent session or build, or asks to reclaim items from the report. For old plugin versions under ~/.claude/plugins, use plugin-janitor.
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
| `--seconds <n>` | time limit, default 60; what it did not reach is named |
| `--json` | every field, sizes in bytes, full paths |
| `--reclaim <path>...` | remove these items; each is checked again right before it goes |

## Read it back

Lead with free space now and after, then the largest items under each mark. Pass on every folder it
skipped or did not finish: those sizes are missing from the totals. Pass on its notes about agents
running above an item.

| Mark | Meaning |
| - | - |
| `rebuildable` | a tool can make it again, and every liveness check found it idle |
| `in use` | live work needs it, or a check could not answer; the reason follows |
| `operator's decision` | personal, possibly the only copy, or a cache no command clears alone |

## Reclaim what the user approves

```text
after the report: ask which rebuildable items may go, naming path and size; then stop
approved = the items the user named after seeing the report    # "clean it up" before a report approves nothing
if approved is empty: done
resolve $DJ again with the block above, without its last line    # a new shell has lost it
python3 "$DJ" --reclaim <each approved path, quoted, as --json gives it>
    # it searches the drive again, then works through the list: run it in the background when long
report every outcome with its reason, the bytes freed, and free space before and after
if skipped or failed: say why; never remove it another way (rm, git clean, the tool's own command)
```

## Always

```text
offer no removal of an "operator's decision" item
"in use" stands even when it looks stale; say the reason and let the user judge
the list names the user's private folders: keep it out of issues, PRs, commits and chat channels
```
