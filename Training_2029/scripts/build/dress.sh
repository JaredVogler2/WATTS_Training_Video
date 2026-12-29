#!/usr/bin/env bash
# Cut garments and gear for everyone, in parallel.
set -euo pipefail
B=$(cd "$(dirname "$0")" && pwd)
cd "${WATTS_WORK:-${W:-$PWD}}"
: "${PYTHON:=python3}"
mkdir -p out cloth wear
jobs=()
for p in red orange qa; do
  (
    "$PYTHON" "$B/garments.py" "$p" people cloth >"out/g_$p.log" 2>&1
    "$PYTHON" "$B/wear.py" "$p" people cloth wear >"out/w_$p.log" 2>&1
  ) &
  jobs+=("$!")
done
result=0
for pid in "${jobs[@]}"; do wait "$pid" || result=1; done
grep -hE 'atlas|rror|total' out/g_*.log out/w_*.log || true
exit "$result"
