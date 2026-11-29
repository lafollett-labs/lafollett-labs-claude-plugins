#!/bin/sh
# Stands in for the claude CLI: logs argv; answers plugin list from plugin-list.json and plugin update with a JSON line.
echo "$*" >> "$HERD_FIXTURES/claude-calls.log"
pwd -P >> "$HERD_FIXTURES/claude-cwd.log"
case "$*" in
  "plugin list --json") cat "$HERD_FIXTURES/plugin-list.json" ;;
  "plugin update "*)
    [ "${STUB_UPDATE_EXIT:-0}" = 0 ] || { echo "update failed"; exit "$STUB_UPDATE_EXIT"; }
    echo '{"outcome":"ok","oldVersion":"1.0","newVersion":"2.0"}' ;;
  *) echo "update output"; exit "${STUB_CLAUDE_EXIT:-0}" ;;
esac
