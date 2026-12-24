#!/usr/bin/env bash
# make-shims.sh <dir>: writes the commands a run needs first on PATH. The directory is absolute and outside every
# workspace, so a run that changes directory keeps them. node and gh find the run's own .shims/ (logs, gh answers).
set -euo pipefail

out="${1:?usage: make-shims.sh <dir>}"
lib="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
git_bin="$(dirname "$(xcrun -f git 2>/dev/null || command -v git)")"   # macOS: /usr/bin/git is a stub that fails in the sandbox
node_bin="$(node -p process.execPath)"
mktemp_bin="$(command -v mktemp)"
bash_bin="$(command -v bash)"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
cp "$lib/node-shim.js" "$lib/../../bin/test/stub-gh.sh" "$out/"

for t in git git-upload-pack git-receive-pack; do
  printf '#!/bin/sh\nexec "%s" "$@"\n' "$git_bin/$t" > "$out/$t"
done

# The run's root: the nearest parent with .shims/, else the harness's workspace, $HOME/cwd. Empty when there is none.
# shellcheck disable=SC2016  # expanded when the shim runs
find_root='root="$PWD"
while [ "$root" != / ] && [ ! -d "$root/.shims" ]; do root="$(dirname "$root")"; done
[ -d "$root/.shims" ] || root="$HOME/cwd"
[ -d "$root/.shims" ] || root=
'
# shellcheck disable=SC2016
{ printf '#!/bin/sh\n%s' "$find_root"
  printf '[ -n "$root" ] || exec "%s" "$@"\nSDLC_EVAL_ROOT="$root" exec "%s" "%s/node-shim.js" "$@"\n' "$node_bin" "$node_bin" "$out"
} > "$out/node"
# The stub runs from the workspace: its here-strings cannot be written from a directory the sandbox protects.
# shellcheck disable=SC2016
{ printf '#!/bin/sh\n%s' "$find_root"
  printf '[ -n "$root" ] || { echo "gh shim: no eval run here" >&2; exit 1; }\ncd "$root" || exit 1\nSTUB_GH_DIR="$root/.shims/gh-data" exec "%s" "%s/stub-gh.sh" "$@"\n' "$bash_bin" "$out"
} > "$out/gh"

# macOS mktemp ignores TMPDIR unless it is given a template, and its own choice is outside the sandbox.
# shellcheck disable=SC2016
printf '#!/bin/sh\ncase "$*" in "" | -d) exec "%s" "$@" "${TMPDIR:-/tmp}/tmp.XXXXXXXX" ;; esac\nexec "%s" "$@"\n' "$mktemp_bin" "$mktemp_bin" > "$out/mktemp"
chmod +x "$out/git" "$out/git-upload-pack" "$out/git-receive-pack" "$out/node" "$out/gh" "$out/mktemp"
