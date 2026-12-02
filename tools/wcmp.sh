#!/bin/bash
# usage: bash tools/wcmp.sh <tag> <shots> [params]  (wide shots helper: like filmcmp; waits until every src/*.js parses,
# other builders edit files while we render; retries once if the page hit a syntax error)
cd "$(dirname "$0")/.." || exit 1
ok() { for f in $(find src -name "*.js"); do node --input-type=module --check < "$f" >/dev/null 2>&1 || { echo "waiting on $f"; return 1; }; done; }
for i in $(seq 1 30); do ok && break; sleep 20; done
bash tools/filmcmp.sh "$@"
if grep -q "FAILED" frames/fc_$1.log; then sleep 30; for i in $(seq 1 30); do ok && break; sleep 20; done; bash tools/filmcmp.sh "$@"; fi
grep -h "wall lamps\|FAILED" frames/fc_$1.log | head -6
