#!/usr/bin/env bash
# Fixture tests for herd-refresh.js run | self: the CLI marketplace update, which panes get /reload-plugins, and the
# self run. herdr and claude are stubs; no live session is touched.
# No network. No npm packages — bash + node only. Exit 0 = all cases pass, 1 = any fail.
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLI="$HERE/../herd-refresh.js"
NODE="$(command -v node)"
[ -n "$NODE" ] || { echo "FAIL: node not on PATH" >&2; exit 1; }
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

fails=0
total=0
check() {
  total=$((total + 1))
  if node -e "const o = JSON.parse(process.argv[1]); process.exit(($2) ? 0 : 1)" "$3" 2>/dev/null; then
    echo "PASS: $1"
  else
    echo "FAIL: $1 — got: $3"; fails=$((fails + 1))
  fi
}

# newcase <routes...> — fresh fixtures dir with stub herdr and claude on PATH; each arg is one "key<TAB>replies" route.
# The claude stub logs its argv to claude-calls.log and exits $STUB_CLAUDE_EXIT (default 0).
newcase() {
  CASE="$TMP/case$RANDOM$RANDOM"
  mkdir -p "$CASE/bin" "$CASE/fx"
  ln -s "$HERE/stub-herdr.js" "$CASE/bin/herdr"
  # shellcheck disable=SC2016 # $* and $STUB_CLAUDE_EXIT belong to the stub
  printf '#!/bin/sh\necho "$*" >> "$HERD_FIXTURES/claude-calls.log"\necho "update output"\nexit "${STUB_CLAUDE_EXIT:-0}"\n' > "$CASE/bin/claude"
  chmod +x "$CASE/bin/claude"
  cp "$HERE"/fixtures/herd-refresh/* "$CASE/fx/"
  : > "$CASE/fx/herdr-routes"
  : > "$CASE/fx/herdr-calls.log"
  for r in "$@"; do printf '%s\n' "$r" >> "$CASE/fx/herdr-routes"; done
}
T="$(printf '\t')"
refresh() { PATH="$CASE/bin:$PATH" HERD_FIXTURES="$CASE/fx" HERDR_PANE_ID=w9:p1 HERD_REFRESH_SPAWN=0 node "$CLI" "$@" 2>/dev/null; }
calls() { printf '[%s]' "$(paste -sd, - < "$CASE/fx/herdr-calls.log")"; }
yes_if() { if "$@"; then echo true; else echo false; fi; }

# --- run ---------------------------------------------------------------------------
newcase "agent list${T}agents.json" "agent prompt${T}ok.json" "agent get w4:p1${T}get-working.json" "agent get${T}get-idle.json" \
  "agent read w3:p1${T}prompt-draft.txt" "agent read${T}prompt-empty.txt"
out="$(refresh run --marketplace lafollett-labs-claude-plugins)"
check "the marketplace is updated through the claude CLI" "o.update.ok === true && o.update.output === 'update output'" "$out"
check "the CLI ran once with the marketplace name" \
  "$(yes_if [ "$(cat "$CASE/fx/claude-calls.log")" = 'plugin marketplace update lafollett-labs-claude-plugins' ])" "{}"
check "idle and done panes with an empty prompt are reloaded" "o.panes[0].reload === 'sent' && o.panes[1].reload === 'sent'" "$out"
check "a pane with a draft is skipped" "o.panes[2].reload === 'skipped' && o.panes[2].reason === 'draft in prompt'" "$out"
check "a busy pane is skipped" "o.panes[3].reload === 'skipped' && o.panes[3].reason === 'busy (working)'" "$out"
check "non-claude agents and this pane are not listed" "o.panes.length === 4 && !o.panes.some((p) => p.pane === 'w5:p1' || p.pane === 'w9:p1')" "$out"
check "this pane gets a self run" "o.self.pane === 'w9:p1'" "$out"
check "only /reload-plugins is typed, and only into the ready panes" \
  "o.filter((a) => a[1] === 'prompt').map((a) => a[2] + ' ' + a[3]).join() === 'w1:p1 /reload-plugins,w2:p1 /reload-plugins'" "$(calls)"
check "status and the prompt line are read right before each send" \
  "o.findIndex((a) => a[1] === 'prompt' && a[2] === 'w2:p1') - o.findIndex((a) => a[1] === 'get' && a[2] === 'w2:p1') === 2" "$(calls)"

newcase "agent list${T}agents.json" "agent get${T}get-idle.json" "agent read${T}prompt-empty.txt" "agent prompt${T}EXIT:1"
out="$(refresh run --marketplace lafollett-labs-claude-plugins)"
check "a send herdr refuses is failed" "o.panes[0].reload === 'failed'" "$out"

newcase "agent list${T}agents.json"
out="$(STUB_CLAUDE_EXIT=1 refresh run --marketplace lafollett-labs-claude-plugins)"; code=$?
check "a failed update exits 2 and reloads nothing" "o.update.ok === false && o.panes.length === 0 && $code === 2" "$out"
check "nothing was asked of herdr after a failed update" "$(yes_if [ ! -s "$CASE/fx/herdr-calls.log" ])" "{}"

out="$(refresh run --marketplace 'bad name;rm')"; code=$?
check "a bad marketplace name exits 2 with an error" "o.error && $code === 2" "$out"
out="$(refresh run)"; code=$?
check "outside an installed plugin --marketplace is required" "/--marketplace is required/.test(o.error) && $code === 2" "$out"

# --- self --------------------------------------------------------------------------
newcase "agent wait${T}ok.json" "agent get${T}get-idle.json" "agent read${T}prompt-empty.txt" "agent prompt${T}ok.json"
out="$(refresh self --pane w9:p1)"
check "self waits, then reloads" "o.pane === 'w9:p1' && o.reload === 'sent'" "$out"
check "self waits for the pane before typing" "o[0][1] === 'wait' && o[0][2] === 'w9:p1'" "$(calls)"

newcase "agent wait${T}ok.json" "agent get${T}get-idle.json" "agent read${T}prompt-draft.txt" "notification show${T}ok.json"
out="$(refresh self --pane w9:p1)"; code=$?
check "self refuses a draft and types nothing" "o.reload === 'skipped' && o.reason === 'draft in prompt' && $code === 2" "$out"
check "self sent no prompt on a draft, and posted a notification" \
  "!o.some((a) => a[1] === 'prompt') && o.some((a) => a[0] === 'notification' && a[1] === 'show')" "$(calls)"

newcase "agent wait${T}EXIT:1" "notification show${T}ok.json"
out="$(refresh self --pane w9:p1)"; code=$?
check "self types nothing when the wait fails" "o.reason === 'the session never settled' && $code === 2" "$out"

echo "=================================="
echo "$total checks, $fails failed"
[ "$fails" -eq 0 ]
