#!/usr/bin/env bash
# WATTS_WORK=/path/to/work bash simall.sh [take ...]
# Drape trousers, shirts and vests in order, longest performances first.
set -euo pipefail
B=$(cd "$(dirname "$0")" && pwd)
cd "${WATTS_WORK:-${W:-$PWD}}"
: "${PYTHON:=python3}" "${JOBS:=4}"
export B PYTHON
if (($# == 0)); then set -- level-1 level-2 level-3 crew; fi
[[ drape -nt "$B/drape.cpp" ]] || g++ -O3 -march=native -ffast-math -std=c++17 -o drape "$B/drape.cpp"
for actor in red orange qa; do
  for garment in trousers shirt vest; do
    if [[ $garment == vest && $actor != qa ]]; then continue; fi
    base=cloth/${actor}_$garment
    if [[ ! $base.bin -nt "$B/sim_prep.py" || $base.npz -nt $base.bin || people/$actor.npz -nt $base.bin ]]; then
      "$PYTHON" "$B/sim_prep.py" people cloth "$actor" "$garment"
    fi
  done
done

# Generate in isolation. Preserve timestamps of identical performances.
mkdir -p take
scratch=$(mktemp -d take/new.XXXXXXXX)
export scratch
printf '%s\0' "$@" | xargs -0 -n1 -P "$JOBS" bash -c 'node "$B/poses.mjs" people "$scratch" "$1" 24' _
for f in "$scratch"/*; do
  if cmp -s "$f" "take/${f##*/}"; then unlink "$f"; else mv "$f" take/; fi
done
rmdir "$scratch"

person() {
  set -euo pipefail
  local frames=$1 take=$2 who=$3 bones=$4 g out pattern body=take/${2}_$3.f32
  local -a under=()
  for g in trousers shirt vest; do
    pattern=cloth/${who}_$g.bin
    [[ -f $pattern ]] || continue
    out=take/${take}_${who}_$g.f32
    if [[ ! $out -nt $body || ! $out -nt $pattern || ! $out -nt drape ||
          cloth/${who}_body.bin -nt $out || ${under[1]:-} -nt $out ||
          ( $g == shirt && $B/tuck.py -nt $out ) ]]; then
      ./drape "$pattern" "cloth/${who}_body.bin" "$body" "$bones" "$frames" 24 "$out.part" 2.5 "${under[@]}" 2>&1 | sed '/frame .*\//d'
      if [[ $g == shirt ]]; then "$PYTHON" "$B/tuck.py" "$PWD" "$out.part"; fi
      mv "$out.part" "$out"
    fi
    under=("$pattern" "$out" "${under[@]}")
  done
}
export -f person
for t in "$@"; do
  info=$(node -p 'const j=require("./take/"+process.argv[1]+".json");j.frames+" "+j.bones' "$t")
  for who in qa red orange; do
    if [[ -f take/${t}_$who.f32 ]]; then echo "${info% *} $t $who ${info#* }"; fi
  done
done | sort -s -k1,1nr | xargs -r -P "$JOBS" -n4 bash -c 'person "$@"' _
echo SIM DONE
