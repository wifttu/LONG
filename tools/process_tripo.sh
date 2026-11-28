#!/bin/bash
# Download finished Tripo GLBs listed in tools/raw/tripo_urls.txt and optimise
# them into public/assets/models (front-facing people: yaw -90; side-view
# animals: yaw 180).
cd "$(dirname "$0")/.."
ANIMALS=" bear boar fox goat lynx moose mount_elk reindeer wolf wolverine hare seal duck capercaillie hazel_hen ptarmigan peacock "
while read -r k u; do
  [ -z "$k" ] && continue
  [ -f "tools/raw/tripo/$k.glb" ] || curl -s -o "tools/raw/tripo/$k.glb" "$u"
  if [ -f "public/assets/models/$k.glb" ] && [ "public/assets/models/$k.glb" -nt "tools/raw/tripo/$k.glb" ] && [ -z "$FORCE" ]; then continue; fi
  if [[ "$ANIMALS" == *" $k "* ]]; then node tools/optimize_glb.mjs "tools/raw/tripo/$k.glb" "$k" 5000 "" 180 | grep -v prune
  elif [ "$k" = ghost ]; then node tools/optimize_glb.mjs "tools/raw/tripo/$k.glb" "$k" 4000 "" -90 | grep -v prune
  else node tools/optimize_glb.mjs "tools/raw/tripo/$k.glb" "$k" 6000 "" -90 | grep -v prune; fi
done < tools/raw/tripo_urls.txt
