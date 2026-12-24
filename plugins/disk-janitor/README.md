# disk-janitor

Parallel agent work fills a drive with build output, worktrees and package
caches, and nothing tells you which of it a running lane still needs. This
reports what is there, largest first, and removes the items you approve.

```
/plugin install disk-janitor
```

It changes nothing until you name what may go. Needs `python3` 3.9+
and `git`; no packages to install. macOS and Linux.

## Skills

| Skill | |
| - | - |
| `/disk-janitor:disk-janitor` | ranked report of what is using the drive, then removal of the items you approve |

## Usage

```text
You: /disk-janitor:disk-janitor
You: what's filling my disk?
You: which build folders can go without breaking a running session?
You: reclaim the first two
```

```text
           40.2G  operator's decision  game                  ~/Library/…/common/Some Game
           12.3G  in use               Cargo build output    ~/code/lane-7/target (open claude session (pid 4121))
            8.1G  rebuildable          Cargo build output    ~/code/app/target (nothing is using it)
            2.4G  rebuildable          uv cache              ~/.cache/uv (nothing is using it)

free now               61.0G of 926.4G
free after reclaiming  up to 71.5G (10.5G rebuildable)
```

## Reclaiming

```text
removed       8.1G  ~/code/app/target
skipped             ~/code/lane-2/target (open claude session (pid 5190))
failed        1.2G  ~/code/api/target (Permission denied: debug/cache)

freed       9.3G
free space  61.0G before, 70.3G now, of 926.4G
```

Only an item the report marks rebuildable can go. The drive is searched again
first, and right before each removal the item is measured and checked again: its
processes, its git state, and live work that links to it. One that is no longer
idle is skipped with the reason. A failure is reported and the rest continue.

- **Build output** is deleted. A link inside it is removed, never followed, and
  an item with another volume mounted inside it is skipped.
- **A package cache** is cleared by its own tool: npm, Go, pip or uv. The tool
  runs without a home folder, so none of your settings can point it at another
  cache.
- **Everything else stays**: worktrees, source, and anything marked the
  operator's decision.

## What the marks mean

**rebuildable**: a tool can make it again and every check found it idle.

**in use**: at least one of these holds, and the report says which:

- a process is running in the project, has a file open there or was started with
  a path in it, including in a worktree nested inside it
- it has uncommitted changes, a merge or rebase under way, or a locked worktree
- its files changed in the last hour
- live work links to it, such as a shared `node_modules` or `npm link`, or the
  search for such links did not finish or could not read one of your folders
  (Pictures, Music, Movies and the Trash aside)
- a link from a folder outside git leads into it, such as `~/bin/tool`
- the tool that owns the cache is running
- a check failed or ran out of time, or the project is not in git

**operator's decision**: games, applications, model stores, virtual machines and
single files of 1 GiB or more, plus idle worktrees and the Maven repository,
which can hold artifacts that exist nowhere else. The Homebrew, Cargo, Gradle,
CocoaPods, Bun, pnpm, Yarn, NuGet and Playwright caches are here too, because no
command is known to clear only them: `brew cleanup`, for one, also removes old
versions of what is installed. So is a cache whose tool is not installed, or runs only
through a version manager that needs your home folder. These
never count toward "free after reclaiming".

## Tips

**A folder's name proves nothing.** `target` is build output only when its
project's manifest sits beside it, the tool's own files are inside it, a
`.gitignore` in the project or in the folder covers it, and git tracks nothing in
it. Recognised today:
Cargo and Maven `target`, `node_modules`, `.next`, `cdk.out`, `.venv` and .NET
`obj`. A generic `dist` or `build` is never listed, because those names hold
source often enough. A folder of 1 GiB or more that has the tool's files but that
git does not confirm is listed as yours to decide.

**Read the last lines.** A folder it could not read, or did not reach in time, is
named there and is missing from the totals. Hidden tool folders come last.
`--seconds 180` gives a full drive longer.

**`~/Library` is only partly covered.** The known caches, games and virtual
machines in it are measured. Phone backups, mail and other apps' data are not in
the report.

**"Up to" is meant.** Sizes are the blocks files occupy, and a hard-linked file
counts only when its last link would go. APFS clones and local snapshots can
still hold space that no tool can see from outside. When something was removed
and the free space did not move, that is usually why.

**It cannot see everything.** Containers that mount a folder and other users'
processes are invisible. Links to a project are looked for in your home folder,
on volumes mounted inside it, and in every worktree of its repository, not
elsewhere on other volumes. A slow volume can keep that search from finishing,
and then build output stays in use. Outside git, a link counts when work runs
anywhere in the same top folder of your home. Work can start a second after a
check. A server that replaces its own arguments with a title is seen by its
working folder and open files, not by the path it was started with. An agent started in a parent folder is pointed out rather than counted as
live.

**macOS may ask for permission** to read other apps' data the first time. Refuse
and those folders are reported as skipped.
