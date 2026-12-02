#!/bin/bash
# usage: bash tools/refit.sh [shots]   re-render frame 100 without curves and refit the per-shot curves
cd "$(dirname "$0")/.." || exit 1
SH=${1:-F01,F02,F03,F04,F05,F06,F07,F08,F09,F10}
bash tools/filmcmp.sh raw $SH nocurves=1
for s in ${SH//,/ }; do python -I tools/fitcurves.py cook/refs/film/$s.png frames/fc_raw/$s/f_00100.png $s 0.85; done
