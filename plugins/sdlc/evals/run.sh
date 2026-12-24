#!/usr/bin/env bash
# Runs the sdlc behaviour evals and keeps the evidence measure.js reads. Costs real tokens; never runs in CI.
#   run.sh [--effort default|low|medium|high|xhigh|max] [any `claude plugin eval` option]
#   run.sh --effort high --ablation none --tag effort --max-cost-usd 15
# SDLC_EVAL_MODEL picks the model (default claude-opus-5-6). Results land in evals/results/<time>-<effort>/.
set -euo pipefail

EVALS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN="$(dirname "$EVALS")"

effort=default
args=()
while [ $# -gt 0 ]; do
  if [ "$1" = --effort ]; then effort="${2:?--effort needs a level}"; shift 2; else args+=("$1"); shift; fi
done

# The harness has no effort option; a run inherits this variable. "default" must not inherit the caller's level.
unset CLAUDE_CODE_EFFORT_LEVEL CLAUDE_EFFORT
[ "$effort" = default ] || export CLAUDE_CODE_EFFORT_LEVEL="$effort"

out="$EVALS/results/$(date +%Y%m%d-%H%M%S)-$effort"
mkdir -p "$out"

shims="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$shims"' EXIT
bash "$EVALS/lib/make-shims.sh" "$shims"

# Without the Read grant a run cannot open the skills' references, and scores a plugin nobody installs.
status=0
PATH="$shims:$PATH" claude plugin eval "$PLUGIN" \
  --scaffold --trust-plugin --keep-temp --no-publish --concurrency 4 \
  --model "${SDLC_EVAL_MODEL:-claude-opus-5-6}" \
  --allow-tools Bash Write Edit Agent "Read(/$PLUGIN/**)" \
  --output-dir "$out" ${args[@]+"${args[@]}"} < /dev/null || status=$?

if [ ! -f "$out/aggregate-result.json" ]; then
  echo "run.sh: the eval ended (exit $status) before it wrote results" >&2
  rmdir "$out" 2>/dev/null || true
  [ "$status" -ne 0 ] || status=1
  exit "$status"
fi
node "$EVALS/bin/measure.js" collect --results "$out" --effort "$effort"
echo "report: node $EVALS/bin/measure.js report --plugin $PLUGIN $out"
exit "$status"
