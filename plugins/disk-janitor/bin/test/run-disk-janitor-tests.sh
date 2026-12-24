#!/usr/bin/env bash
# Runs the disk-janitor unittest suite, one process per test class, PE_TEST_JOBS (default 4) at a time.
# Fails when a class fails or runs no test: an empty unittest run exits 0 before Python 3.12.
set -u

TESTS="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../skills/disk-janitor/tests" && pwd)" || exit 1
cd "$TESTS" || exit 1
export PYTHONDONTWRITEBYTECODE=1
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT

classes="$(sed -n 's/^class \(Test[A-Za-z0-9]*\)(.*/\1/p' test_disk_janitor.py)"
[ -n "$classes" ] || { echo "FAIL: no test classes found in $TESTS" >&2; exit 1; }

run_one() {
  python3 -m unittest "test_disk_janitor.$1" > "$OUT/$1.log" 2>&1 && grep -qE '^Ran [1-9]' "$OUT/$1.log" && : > "$OUT/$1.ok"
}

for c in $classes; do
  while [ "$(jobs -rp | wc -l)" -ge "${PE_TEST_JOBS:-4}" ]; do sleep 0.1; done
  run_one "$c" &
done
wait

failed=0
for c in $classes; do
  if [ -e "$OUT/$c.ok" ]; then
    echo "ok   $c: $(grep -E '^Ran ' "$OUT/$c.log")"
  else
    echo "FAIL $c"
    cat "$OUT/$c.log"
    failed=1
  fi
done
exit "$failed"
