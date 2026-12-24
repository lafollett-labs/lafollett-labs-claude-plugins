#!/usr/bin/env bash
# Tests for lib/make-shims.sh and lib/node-shim.js: the shims must find their run from any directory, log what a check
# was given and how it ended, and never let a call reach the real gh. Offline.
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
cat > skills/x/bin/args.js <<'J'
process.stdout.write('ran ');
J
cat > skills/x/bin/probe.js <<'J'
let s = ''; process.stdin.on('data', (d) => { s += d; }).on('end', () => { process.stdout.write(s.trim()); process.exit(s.includes('bad') ? 2 : 0); });
J
last() { tail -1 "$LOG" | jq -c "$1"; }

for dir in "$RUN" "$RUN/src" "$TMPDIR/deep" /; do
  cd "$dir" || exit 1
  n="$(cat "$LOG" 2>/dev/null | wc -l)"
  got="$(printf good | node "$RUN/skills/x/bin/probe.js" run)"
  check "a script run from ${dir#"$W"} keeps its stdin" good "$got"
  check "a script run from ${dir#"$W"} is logged" $((n + 1)) $(($(wc -l < "$LOG")))
  check "gh from ${dir#"$W"} is the stub" dev "$(gh api user --jq .login)"
done
check "every gh call is logged" 4 $(($(grep -c '^api user' "$RUN/.shims/gh-data/calls")))

cd "$RUN" || exit 1
printf good > "$TMPDIR/in"; node skills/x/bin/probe.js run < "$TMPDIR/in" >/dev/null; good="$(last .input)"
printf bad > "$TMPDIR/bad"; node skills/x/bin/probe.js run < "$TMPDIR/bad" >/dev/null; check "a script's exit code passes through" 2 $?
check "a failed call is logged with its exit code" 2 "$(last .status)"
check "different stdin is a different input" yes "$([ "$good" != "$(last .input)" ] && echo yes)"
node skills/x/bin/probe.js run < "$TMPDIR/in" >/dev/null; check "the same stdin is the same input" "$good" "$(last .input)"
printf good | node skills/x/bin/probe.js run >/dev/null; check "piped stdin is left unread, so its input is unknown" null "$(last .input)"
printf 'a\nb\nc\n' > "$TMPDIR/list"
check "a loop reading a file runs every time" "ran ran ran " "$(while read -r l; do node skills/x/bin/args.js "$l"; done < "$TMPDIR/list")"
check "a loop reading a pipe runs every time" "ran ran ran " "$(cat "$TMPDIR/list" | while read -r l; do node skills/x/bin/args.js "$l"; done)"

same() { node skills/x/bin/args.js parse "$TMPDIR/in" >/dev/null < /dev/null; last .input; }
one="$(same)"; check "the same call is the same input" "$one" "$(same)"
printf changed > "$TMPDIR/in"; two="$(same)"; check "a changed argument file is a different input" yes "$([ "$one" != "$two" ] && echo yes)"
git commit -q --allow-empty -m "chore: next"; check "a new commit is a different input" yes "$([ "$two" != "$(same)" ] && echo yes)"
node skills/y/bin/args.js parse >/dev/null 2>&1; check "a script that is not there is a failed call" 127 "$(last .status)"
node --test >/dev/null 2>&1; check "the suite runs through the shim" '["node --test",0]' "$(last '[.cmd, .status]')"

d="$(mktemp -d)"; check "mktemp -d lands in TMPDIR" "$TMPDIR" "$(dirname "$d")"
f="$(mktemp "$W/elsewhere/x.XXXXXX")"; check "mktemp keeps a template it is given" "$W/elsewhere" "$(dirname "$f")"

# No workspace anywhere: gh must refuse, not fall through to the signed-in one.
( cd "$W/elsewhere" && HOME="$W/none" gh pr create >/dev/null 2>&1 ); check "gh refuses when it cannot find the run" 1 $?
check "node still works without a run" 3 "$(cd "$W/elsewhere" && HOME="$W/none" node -p 1+2)"

echo "shims: $total checks, $fails failed"
[ "$fails" -eq 0 ]
