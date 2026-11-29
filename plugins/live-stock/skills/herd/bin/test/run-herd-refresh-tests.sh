#!/usr/bin/env bash
# Fixture tests for herd-refresh.js run: the CLI marketplace update and which panes get /reload-plugins.
# herdr and claude are stubs; no live session is touched.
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
# The claude stub is fixtures/herd-refresh/claude-stub.sh.
newcase() {
  CASE="$TMP/case$RANDOM$RANDOM"
  mkdir -p "$CASE/bin" "$CASE/fx"
  ln -s "$HERE/stub-herdr.js" "$CASE/bin/herdr"
  cp "$HERE/fixtures/herd-refresh/claude-stub.sh" "$CASE/bin/claude"
  chmod +x "$CASE/bin/claude"
  cp "$HERE"/fixtures/herd-refresh/* "$CASE/fx/"
  CASE="$(cd "$CASE" && pwd -P)"   # macOS /var is /private/var: the stub logs the resolved cwd
  sed "s|__FX__|$CASE/fx|" "$HERE/fixtures/herd-refresh/plugin-list.json" > "$CASE/fx/plugin-list.json"
  : > "$CASE/fx/herdr-routes"
  : > "$CASE/fx/herdr-calls.log"
  for r in "$@"; do printf '%s\n' "$r" >> "$CASE/fx/herdr-routes"; done
}
T="$(printf '\t')"
refresh() { PATH="$CASE/bin:$PATH" HERD_FIXTURES="$CASE/fx" HERDR_PANE_ID=w9:p1 node "$CLI" "$@" 2>/dev/null; }
calls() { printf '[%s]' "$(paste -sd, - < "$CASE/fx/herdr-calls.log")"; }
yes_if() { if "$@"; then echo true; else echo false; fi; }

# --- run ---------------------------------------------------------------------------
newcase "agent list${T}agents.json" "agent prompt${T}ok.json" "agent get w4:p1${T}get-blocked.json" "agent get w2:p1${T}get-working.json" "agent get${T}get-idle.json" \
  "agent read w3:p1${T}prompt-draft.txt" "agent read${T}prompt-empty.txt"
out="$(refresh run --marketplace lafollett-labs-claude-plugins)"
check "the marketplace is updated through the claude CLI" "o.update.ok === true && o.update.output === 'update output'" "$out"
check "the CLI updates the marketplace, then each of its installed plugins at its scope" \
  "$(yes_if [ "$(paste -sd'|' - < "$CASE/fx/claude-calls.log")" = 'plugin marketplace update lafollett-labs-claude-plugins|plugin list --json|plugin update sdlc@lafollett-labs-claude-plugins --scope user --json|plugin update live-stock@lafollett-labs-claude-plugins --scope project --json' ])" "{}"
check "a project install updates from its project directory" "$(yes_if [ "$(cat "$CASE/fx/claude-cwd.log" | sed -n 4p)" = "$CASE/fx" ])" "{}"
check "an install whose project is gone is reported, not run" "o.plugins[2].ok === false && /not found/.test(o.plugins[2].output)" "$out"
check "each plugin update is reported, other marketplaces' plugins untouched" \
  "o.plugins.length === 3 && o.plugins[0].id === 'sdlc@lafollett-labs-claude-plugins' && o.plugins[0].to === '2.0' && o.plugins[0].ok && o.plugins[1].ok" "$out"
check "idle, done and working panes with an empty prompt are reloaded (working queues it)" "o.panes[0].reload === 'sent' && o.panes[1].reload === 'sent'" "$out"
check "a pane with a draft is skipped" "o.panes[2].reload === 'skipped' && o.panes[2].reason === 'draft in prompt'" "$out"
check "a blocked pane is skipped: its dialog would take the keys" "o.panes[3].reload === 'skipped' && o.panes[3].reason === 'not ready (blocked)'" "$out"
check "non-claude agents are not listed" "o.panes.length === 5 && !o.panes.some((p) => p.pane === 'w5:p1')" "$out"
check "this pane is reloaded last" "o.panes[4].pane === 'w9:p1' && o.panes[4].self === true && o.panes[4].reload === 'sent'" "$out"
check "only /reload-plugins is typed, and never into the draft or blocked panes" \
  "o.filter((a) => a[1] === 'prompt').map((a) => a[2] + ' ' + a[3]).join() === 'w1:p1 /reload-plugins,w2:p1 /reload-plugins,w9:p1 /reload-plugins'" "$(calls)"
check "status and the prompt line are read right before each send" \
  "o.findIndex((a) => a[1] === 'prompt' && a[2] === 'w2:p1') - o.findIndex((a) => a[1] === 'get' && a[2] === 'w2:p1') === 2" "$(calls)"

newcase "agent list${T}agents.json" "agent get${T}get-idle.json" "agent read${T}prompt-empty.txt" "agent prompt${T}ok.json"
out="$(STUB_UPDATE_EXIT=1 refresh run --marketplace lafollett-labs-claude-plugins)"
check "a failed plugin update is reported and the reloads still go out" \
  "o.plugins.length === 3 && o.plugins.every((p) => !p.ok) && o.plugins[0].output === 'update failed' && o.panes[0].reload === 'sent'" "$out"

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

echo "=================================="
echo "$total checks, $fails failed"
[ "$fails" -eq 0 ]
