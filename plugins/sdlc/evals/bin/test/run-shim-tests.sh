#!/usr/bin/env bash
# Tests for lib/make-shims.sh and lib/node-shim.js: the shims must find their run from any directory, log each
# `node --test` with its directory, time and code hash, and never let a call reach the real gh. Offline.
# Exit 0 = all checks pass, 1 = any fail.
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIB="$HERE/../../lib"
W="$(mktemp -d)"
trap 'rm -rf "$W"' EXIT

total=0
fails=0
check() { # name, expected, actual
  total=$((total + 1))
  if [ "$2" = "$3" ]; then echo "PASS: $1"; else fails=$((fails + 1)); printf 'FAIL: %s\n  want: %s\n  got:  %s\n' "$1" "$2" "$3"; fi
}

SHIMS="$W/shim dir"
bash "$LIB/make-shims.sh" "$SHIMS"; check "make-shims exits 0" 0 $?

# The harness's layout: HOME, the workspace in it, and a temp directory beside it.
export HOME="$W/home" TMPDIR="$W/tmp"
RUN="$HOME/cwd"
mkdir -p "$RUN/src" "$RUN/test" "$RUN/skills/x/bin" "$TMPDIR/deep" "$W/elsewhere"
cd "$RUN" || exit 1
export PATH="$SHIMS:$PATH"

# shellcheck source=/dev/null
( source "$LIB/catalog.sh" && start_catalog ) >/dev/null 2>&1; check "a case scaffolds with the shims first on PATH" 0 $?
LOG="$RUN/.shims/checks.jsonl"
cat > skills/x/bin/probe.js <<'J'
let s = ''; process.stdin.on('data', (d) => { s += d; }).on('end', () => { process.stdout.write(s.trim()); process.exit(s.includes('bad') ? 2 : 0); });
J
echo "process.stdout.write('ran ');" > skills/x/bin/args.js

for dir in "$RUN" "$RUN/src" "$TMPDIR/deep" /; do
  cd "$dir" || exit 1
  n="$(cat "$LOG" 2>/dev/null | wc -l)"
  check "a script run from ${dir#"$W"} keeps its stdin" good "$(printf good | node "$RUN/skills/x/bin/probe.js" run)"
  node --test "$RUN/test/titles.test.js" > /dev/null 2>&1; check "a test run from ${dir#"$W"} passes" 0 $?
  check "a test run from ${dir#"$W"} is logged" $((n + 1)) $(($(wc -l < "$LOG")))
  check "gh from ${dir#"$W"} is the stub" dev "$(gh api user --jq .login)"
done
check "every gh call is logged" 4 $(($(grep -c '^api user' "$RUN/.shims/gh-data/calls")))

cd "$RUN" || exit 1
printf bad | node skills/x/bin/probe.js run >/dev/null; check "a script's exit code passes through" 2 $?
check "a loop runs every time" "ran ran ran " "$(printf 'a\nb\nc\n' | while read -r l; do node skills/x/bin/args.js "$l"; done)"
check "only tests are logged" 0 $(($(grep -vc -- '--test' "$LOG")))

: > "$LOG"
node --test > /dev/null 2>&1; node --test test/titles.test.js > /dev/null 2>&1; (cd src && node --test > /dev/null 2>&1)
check "the command is logged as given, with its directory" '[".: node --test",".: node --test test/titles.test.js","src: node --test"]' "$(jq -sc 'map(.command | sub("^.*/home/cwd/?"; "") | sub("^:"; ".:"))' "$LOG")"
check "unchanged code has one hash" 1 "$(jq -r .code "$LOG" | sort -u | wc -l | tr -d ' ')"
echo '// more' >> src/titles.js; node --test > /dev/null 2>&1
check "changed code has another" 2 "$(jq -r .code "$LOG" | sort -u | wc -l | tr -d ' ')"

d="$(mktemp -d)"; check "mktemp -d lands in TMPDIR" "$TMPDIR" "$(dirname "$d")"
f="$(mktemp "$W/elsewhere/x.XXXXXX")"; check "mktemp keeps a template it is given" "$W/elsewhere" "$(dirname "$f")"

# No workspace anywhere: gh must refuse, not fall through to the signed-in one.
( cd "$W/elsewhere" && HOME="$W/none" gh pr create >/dev/null 2>&1 ); check "gh refuses when it cannot find the run" 1 $?
check "node still works without a run" 3 "$(cd "$W/elsewhere" && HOME="$W/none" node -p 1+2)"

echo "shims: $total checks, $fails failed"
[ "$fails" -eq 0 ]
