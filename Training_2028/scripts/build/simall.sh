#!/bin/bash
# simall.sh [take ...] : bodies and clothes of every take, after a change of motion or of a garment (about two hours on four cores).
# Each layer is draped over the one beneath it: trousers, then the shirt tucked into them or hanging over them, then the vest.
# Safe to stop and start again: a garment that is newer than its body, its pattern and the solver is left as it is.
cd /opt/work; export B=/home/user/WATTS_Training_Video/Training_2028/scripts/build; TAKES=${@:-level-1 level-2 level-3 crew}
[ drape -nt $B/drape.cpp ] || g++ -O3 -march=native -ffast-math -std=c++17 -o drape $B/drape.cpp || exit 1
for a in "red shirt" "red trousers" "orange shirt" "orange trousers" "qa shirt" "qa trousers" "qa vest"; do set -- $a; [ cloth/$1_$2.bin -nt $B/sim_prep.py ] || venv/bin/python $B/sim_prep.py people cloth $a || exit 1; done
# Bodies: only a performance that has really changed replaces the last one.
mkdir -p take/new; echo $TAKES | xargs -n 1 -P 4 sh -c 'node $B/poses.mjs people take/new $0 24' || exit 1
for f in take/new/*; do cmp -s $f take/${f##*/} || cp $f take/; done; rm -r take/new
person() {
  local take=$1 who=$2 under="" j=take/$1.json
  for g in trousers shirt vest; do
    [ -f cloth/${who}_$g.bin ] || continue
    local out=take/${take}_${who}_$g.f32
    if ! [ $out -nt take/${take}_$who.f32 -a $out -nt cloth/${who}_$g.bin -a $out -nt drape ]; then
      ./drape cloth/${who}_$g.bin cloth/${who}_body.bin take/${take}_$who.f32 $(node -p "const j=require('/opt/work/$j');j.bones+' '+j.frames") 24 $out.part 2.5 $under 2>&1 | grep -v "frame .*/" ; mv $out.part $out || exit 1
      [ $g != shirt ] || venv/bin/python $B/tuck.py /opt/work $out || exit 1     # what is tucked in stays behind the belt
    fi
    under="cloth/${who}_$g.bin $out $under"
  done
}
export -f person
# The longest performances first.
for t in $TAKES; do for who in qa red orange; do [ -f take/${t}_$who.f32 ] && echo "$(node -p "require('/opt/work/take/$t.json').frames") $t $who"; done; done | sort -s -k1,1nr | cut -d' ' -f2- | xargs -P 4 -L 1 bash -c 'person $0 $1'
echo SIM DONE
