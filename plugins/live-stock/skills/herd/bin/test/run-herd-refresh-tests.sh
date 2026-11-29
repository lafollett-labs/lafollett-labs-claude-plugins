#!/usr/bin/env bash
# Fixture tests for herd-refresh.js run | self: which panes get typed into, the one marketplace update, the
# confirmation read, and the self run. herdr is the stub; no live session is touched.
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

# newcase <routes...> — fresh fixtures dir with the stub herdr on PATH; each arg is one "key<TAB>replies" route
newcase() {
  CASE="$TMP/case$RANDOM$RANDOM"
  mkdir -p "$CASE/bin" "$CASE/fx"
  ln -s "$HERE/stub-herdr.js" "$CASE/bin/herdr"
  cp "$HERE"/fixtures/herd-refresh/* "$CASE/fx/"
  : > "$CASE/fx/herdr-routes"
  for r in "$@"; do printf '%s\n' "$r" >> "$CASE/fx/herdr-routes"; done
}
T="$(printf '\t')"
refresh() {
  PATH="$CASE/bin:$PATH" HERD_FIXTURES="$CASE/fx" HERD_KNOWN_MARKETPLACES="$CASE/fx/known.json" HERDR_PANE_ID=w9:p1 HERD_REFRESH_SPAWN=0 \
    HERD_REFRESH_VERIFY_MS=300 HERD_REFRESH_POLL_MS=50 node "$CLI" "$@" 2>/dev/null
}
calls() { cat "$CASE/fx/herdr-calls.log"; }

# --- run ---------------------------------------------------------------------------
# A send reads the pane for the draft check (visible) and the baseline (recent); a reload then reads it until confirmed.
# An update is confirmed by known.json's stamp changing: the prompt reply RUN:bump.sh changes it.
newcase "agent list${T}agents.json" "agent prompt${T}RUN:bump.sh" "agent get w4:p1${T}get-working.json" "agent get${T}get-idle.json" \
  "agent read w1:p1${T}prompt-empty.txt,prompt-empty.txt,prompt-empty.txt,prompt-empty.txt,reloaded.txt" \
  "agent read w2:p1${T}prompt-empty.txt,prompt-empty.txt,reloaded-again.txt" \
  "agent read w3:p1${T}prompt-draft.txt"
out="$(refresh run --marketplace lafollett-labs-claude-plugins)"
check "the first ready pane updates the marketplace and reloads" "o.updated_in === 'w1:p1' && o.panes[0].update === 'ok' && o.panes[0].reload === 'ok'" "$out"
check "later panes only reload, confirmed by a new Reloaded line" "o.panes[1].update === 'not-needed' && o.panes[1].reload === 'ok'" "$out"
check "a pane with a draft is skipped" "o.panes[2].reload === 'skipped' && o.panes[2].reason === 'draft in prompt'" "$out"
check "a pane busy at send time is skipped" "o.panes[3].reload === 'skipped' && o.panes[3].reason === 'busy'" "$out"
check "non-claude agents and this pane are not listed" "o.panes.length === 4 && !o.panes.some((p) => p.pane === 'w5:p1' || p.pane === 'w9:p1')" "$out"
check "this pane gets a pending self run without the update" "o.self.pane === 'w9:p1' && o.self.update === false && o.self.status === 'pending'" "$out"
check "nothing is typed into the draft, busy or self panes" \
  "!o.some((a) => a[1] === 'prompt' && ['w3:p1', 'w4:p1', 'w9:p1'].includes(a[2]))" "[$(calls | paste -sd, -)]"
check "exactly one marketplace update is sent" \
  "o.filter((a) => a[1] === 'prompt' && String(a[3]).startsWith('/plugin marketplace update')).length === 1" "[$(calls | paste -sd, -)]"
check "status is read again right before each send" \
  "o.filter((a) => a[1] === 'get' && a[2] === 'w1:p1').length === 2" "[$(calls | paste -sd, -)]"

newcase "agent list${T}agents.json" "agent prompt${T}ok.json" "agent get${T}get-idle.json" "agent read${T}prompt-empty.txt"
out="$(refresh run --marketplace lafollett-labs-claude-plugins)"
check "an update whose stamp never changes fails, and that pane is not reloaded" \
  "o.panes[0].update === 'failed' && o.panes[0].reload === 'skipped' && o.panes[0].reason === 'no confirmation in the pane'" "$out"
check "after an unconfirmed update, later panes are not reloaded" \
  "o.panes[1].reload === 'skipped' && o.panes[1].reason === 'marketplace update unconfirmed'" "$out"
check "an unconfirmed update may still run: no self run starts" "o.updated_in === null && o.self.status === 'skipped'" "$out"
check "only the update was typed, into one pane" "o.filter((a) => a[1] === 'prompt').length === 1" "[$(calls | paste -sd, -)]"

newcase "agent list${T}agents.json" "agent prompt${T}RUN:bump.sh" "agent get${T}get-idle.json" \
  "agent read w1:p1${T}reloaded.txt" "agent read${T}prompt-draft.txt"
out="$(refresh run --marketplace lafollett-labs-claude-plugins)"
check "an unchanged pane never confirms a reload, even one already showing Reloaded" "o.panes[0].update === 'ok' && o.panes[0].reload === 'failed'" "$out"

newcase "agent list${T}agents.json" "agent prompt${T}RUN:bump.sh" "agent get${T}get-idle.json" \
  "agent read w1:p1${T}prompt-empty.txt,prompt-empty.txt,prompt-empty.txt,prompt-empty.txt,scrolled.txt" "agent read${T}prompt-draft.txt"
out="$(refresh run --marketplace lafollett-labs-claude-plugins)"
check "a reload counts when the read scrolled past the baseline" "o.panes[0].reload === 'ok'" "$out"

newcase "agent list${T}agents.json" "agent prompt${T}RUN:bump.sh" "agent get${T}get-idle.json" \
  "agent read w1:p1${T}prompt-empty.txt,prompt-empty.txt,prompt-empty.txt,reloaded-pre.txt,reload-then-other.txt" "agent read${T}prompt-draft.txt"
out="$(refresh run --marketplace lafollett-labs-claude-plugins)"
check "a reload counts when another command lands after it, even with identical old output" "o.panes[0].reload === 'ok'" "$out"

newcase "agent list${T}agents.json" "agent prompt${T}RUN:bump.sh" "agent get${T}get-idle.json" \
  "agent read w1:p1${T}prompt-empty.txt,prompt-empty.txt,boxed-before.txt,boxed-before.txt,boxed-after.txt" "agent read${T}prompt-draft.txt"
out="$(refresh run --marketplace lafollett-labs-claude-plugins)"
check "the input box's labeled border is not history: a repeat reload is confirmed" "o.panes[0].reload === 'ok'" "$out"

newcase "agent list${T}agents.json" "agent get${T}get-idle.json" "agent read${T}prompt-draft.txt"
out="$(refresh run --marketplace lafollett-labs-claude-plugins)"
check "with every other pane skipped, the self run carries the update" "o.updated_in === null && o.self.update === true" "$out"

newcase "agent list${T}agents.json"
out="$(refresh run --marketplace 'bad name;rm')"; code=$?
check "a bad marketplace name exits 2 with an error" "o.error && $code === 2" "$out"
out="$(refresh run)"; code=$?
check "outside an installed plugin --marketplace is required" "/--marketplace is required/.test(o.error) && $code === 2" "$out"

# --- self --------------------------------------------------------------------------
newcase "agent wait${T}ok.json" "agent prompt${T}RUN:bump.sh" "agent get${T}get-idle.json" \
  "agent read w9:p1${T}prompt-empty.txt,prompt-empty.txt,prompt-empty.txt,prompt-empty.txt,reloaded.txt"
out="$(refresh self --pane w9:p1 --marketplace lafollett-labs-claude-plugins --update)"
check "self waits, updates and reloads" "o.pane === 'w9:p1' && o.status === 'ok'" "$out"
check "self waits for the pane before typing" "o[0][1] === 'wait' && o[0][2] === 'w9:p1'" "[$(calls | paste -sd, -)]"

newcase "agent wait${T}ok.json" "agent get${T}get-idle.json" "agent read w9:p1${T}prompt-draft.txt" "notification show${T}ok.json"
out="$(refresh self --pane w9:p1 --marketplace lafollett-labs-claude-plugins)"; code=$?
check "self refuses a draft and types nothing" "o.status === 'failed' && o.reason === 'draft in prompt' && $code === 2" "$out"
check "self sent no prompt on a draft" "!o.some((a) => a[1] === 'prompt')" "[$(calls | paste -sd, -)]"
check "a failed self run posts a herdr notification" "o.some((a) => a[0] === 'notification' && a[1] === 'show')" "[$(calls | paste -sd, -)]"

newcase "agent wait${T}EXIT:1" "notification show${T}ok.json"
out="$(refresh self --pane w9:p1 --marketplace lafollett-labs-claude-plugins)"; code=$?
check "self types nothing when the wait fails" "o.reason === 'the session never settled' && $code === 2" "$out"

echo "=================================="
echo "$total checks, $fails failed"
[ "$fails" -eq 0 ]
