#!/bin/sh
# Stands in for a marketplace update: bumps known.json's lastUpdated stamp in the fixtures dir.
n=$(cat stamp 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > stamp
printf '{"lafollett-labs-claude-plugins":{"lastUpdated":"t%s"}}' "$n" > known.json
