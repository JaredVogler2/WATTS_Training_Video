#!/bin/bash
# cut garments and gear for everyone, in parallel
cd /opt/work; B=/home/user/WATTS_Training_Video/watts_training_5.6/scripts/build
for p in red orange qa; do (venv/bin/python $B/garments.py $p people cloth 2>&1 | grep -v "Qt Plugin\|Cannot load\|^$" > out/g_$p.log; venv/bin/python $B/wear.py $p people cloth wear 2>&1 | grep -v "Qt Plugin\|Cannot load\|^$" > out/w_$p.log; venv/bin/python scripts/see_wear.py $p) & done; wait
grep -h "atlas\|rror\|total" out/g_*.log out/w_*.log
