#!/usr/bin/env bash
# Sculpts the character and the car, then packs them into the file the site loads.
#   bash tools/character/build.sh              rebuilds everything
#   bash tools/character/build.sh lips beard   rebuilds only those parts (after one full build)
set -e
cd "$(dirname "$0")"
for part in ${@:-skin lips brows beard hair hand tee overshirt car bristles}; do node sculpt.mjs "$part" & done
wait
node pack.mjs ../../assets/models/avatar.bin
