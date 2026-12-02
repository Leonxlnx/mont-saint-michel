#!/bin/bash
# usage: bash tools/filmcmp.sh <tag> [F01,F02,...]   renders frame 100 of each film shot at 1280x720 spp 8 and
# writes cook/compare/film_<tag>/<id>.jpg (target left, render right) + all.jpg
cd "$(dirname "$0")/.." || exit 1
TAG=$1; SH=${2:-F01,F02,F03,F04,F05,F06,F07,F08,F09,F10}; EXTRA=${3:-}
rm -rf frames/fc_$TAG; mkdir -p cook/compare/film_$TAG
node tools/render-video.mjs --shots $SH --w 1280 --h 720 --spp 8 --from 100 --to 100 --out frames/fc_$TAG ${EXTRA:+--params $EXTRA} > frames/fc_$TAG.log 2>&1
A=""
for s in ${SH//,/ }; do
  f=frames/fc_$TAG/$s/f_00100.png; [ -f "$f" ] || continue
  ffmpeg -v error -y -i cook/refs/film/$s.png -i $f -filter_complex "[0]scale=1280:720[a];[a][1]hstack" -q:v 3 cook/compare/film_$TAG/$s.jpg
  A="$A cook/refs/film/$s.png $f"
done
node C:/Users/User/.claude/skills/cook/scripts/side-by-side.mjs --out cook/compare/film_$TAG/all.jpg --height 360 --aspect 16:9 $A
