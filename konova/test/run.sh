#!/bin/sh
# Builds, exports every preset and checks them all in parallel. Needs node and lune (cargo install lune).
cd "$(dirname "$0")/.." && node build.js && out=${1:-$(mktemp -d)} && node test/export.js "$out" || exit 1
fail=0; pids=""; for f in "$out"/*.rbxmx; do n=$(basename "$f" .rbxmx); lune run test/runtime.luau "$out" "$n" > "$out/$n.log" 2>&1 & pids="$pids $!"; done
for p in $pids; do wait "$p" || fail=1; done; cut -c1-300 "$out"/*.log | grep -v '^PASS'; [ $fail = 0 ] && echo "ALL PASS" || echo "FAILED"; exit $fail
