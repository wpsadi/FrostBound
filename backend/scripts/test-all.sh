#!/bin/bash
# Frostbound backend test suite — runs every check SEQUENTIALLY (RAM is tight), prints a summary table,
# exits non-zero if anything failed. Each e2e script boots its own backend on a free random port with a
# throwaway DB under /tmp/frostbound-qa and AI off, so this never touches staging or the live DB.
#   cd backend && bash scripts/test-all.sh            (ONLY="typecheck e2e-solo" to run a subset)
#   logs: /tmp/frostbound-qa/test-all/<step>.log
cd "$(dirname "$0")/.." || exit 2
LOGDIR=/tmp/frostbound-qa/test-all
mkdir -p "$LOGDIR"
export E2E_DIR=/tmp/frostbound-qa TMPDIR=/tmp/frostbound-qa
unset API
names=(); results=(); times=()
run() { # run <name> <timeout-seconds> <cmd...>
  local name=$1 to=$2; shift 2
  if [ -n "$ONLY" ] && [[ " $ONLY " != *" $name "* ]]; then return; fi
  local t0=$SECONDS log="$LOGDIR/$name.log"
  printf '▶ %-14s ' "$name"
  timeout --kill-after=10 "$to" "$@" >"$log" 2>&1
  local rc=$?
  local dt=$((SECONDS - t0)) r
  if [ $rc -eq 0 ]; then r=PASS; elif [ $rc -eq 124 ] || [ $rc -eq 137 ]; then r=TIMEOUT; else r="FAIL($rc)"; fi
  echo "$r ${dt}s"
  [ "$r" != PASS ] && { echo "  ── last lines of $log:"; tail -n 15 "$log" | sed 's/^/  │ /'; }
  names+=("$name"); results+=("$r"); times+=("$dt")
}
run typecheck 1500 ../front-end/node_modules/.bin/tsc --noEmit -p .
run ways      120 bun ../tools/validate-ways.ts
run e2e-solo  300 env SOLO=1 bun scripts/e2e.ts
run e2e-duo   300 bun scripts/e2e.ts
run stress    600 bun scripts/stress.ts
run voice     180 bun scripts/voice-test.ts
for f in scripts/*-e2e.ts; do
  [ -e "$f" ] || continue
  n=$(basename "$f" .ts)
  run "$n" 300 bun "$f"
done
echo
echo "┌────────────────┬────────────┬────────┐"
printf "│ %-14s │ %-10s │ %6s │\n" step result secs
echo "├────────────────┼────────────┼────────┤"
fail=0
for i in "${!names[@]}"; do
  printf "│ %-14s │ %-10s │ %6s │\n" "${names[$i]}" "${results[$i]}" "${times[$i]}"
  [ "${results[$i]}" != PASS ] && fail=1
done
echo "└────────────────┴────────────┴────────┘"
[ $fail = 0 ] && echo "ALL GREEN" || echo "RED — see $LOGDIR"
exit $fail
