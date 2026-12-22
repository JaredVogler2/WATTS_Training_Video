#!/bin/sh
# Compile the film renderer (needs Embree 4: apt-get install libembree-dev).
cd "$(dirname "$0")" && g++ -O3 -march=native -mprefer-vector-width=512 -ffast-math -fno-finite-math-only -fopenmp -std=c++17 -o "${1:-film}" film.cpp -lembree4
