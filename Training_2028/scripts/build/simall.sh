#!/bin/bash
cd /opt/work; B=/home/user/WATTS_Training_Video/Training_2028/scripts/build
g++ -O3 -march=native -ffast-math -std=c++17 -o drape $B/drape.cpp || exit 1
(for l in 1 2 3; do node $B/poses.mjs people take level-$l 24 & done; wait)
for a in "red shirt" "red trousers" "orange shirt" "orange trousers" "qa shirt" "qa trousers" "qa vest"; do venv/bin/python $B/sim_prep.py people cloth $a; done
for l in 1 2 3; do for a in "red shirt" "red trousers" "orange trousers" "qa shirt" "qa trousers"; do set -- $a; [ -f take/level-${l}_$1.f32 ] && echo "$1 $2 $l $(node -p "const j=require('/opt/work/take/level-$l.json');j.frames+' '+j.bones")"; done; done > take/jobs
xargs -P 4 -L 1 sh -c './drape cloth/$0_$1.bin cloth/$0_body.bin take/level-$2_$0.f32 $4 $3 24 take/level-$2_$0_$1.f32 2>&1 | grep -v "frame .*/"' < take/jobs
# What hangs over the trousers is draped last, on top of them.
for l in 1 2 3; do for a in "orange shirt" "qa vest"; do set -- $a; [ -f take/level-${l}_$1.f32 ] && echo "$1 $2 $l $(node -p "const j=require('/opt/work/take/level-$l.json');j.frames+' '+j.bones")"; done; done > take/jobs
xargs -P 4 -L 1 sh -c './drape cloth/$0_$1.bin cloth/$0_body.bin take/level-$2_$0.f32 $4 $3 24 take/level-$2_$0_$1.f32 2.5 $(for g in trousers $([ $1 = vest ] && echo shirt); do echo cloth/$0_$g.bin take/level-$2_$0_$g.f32; done) 2>&1 | grep -v "frame .*/"' < take/jobs
