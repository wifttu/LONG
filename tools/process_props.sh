#!/bin/bash
# Download finished prop GLBs listed in tools/raw/prop_tripo_urls.txt and
# optimise them into public/assets/models with a per-prop triangle budget.
# Props rendered from the front get yaw -90 (Tripo faces them along -x).
cd "$(dirname "$0")/.."
mkdir -p tools/raw/props
declare -A TRIS=( [rock]=2400 [stump]=1600 [bush]=2400 [bush_berry]=3000 [deadtree]=3000 [appletree]=4000 [barrel]=1600 [crate]=1600
  [vending]=5000 [town_turret]=5000 [turret]=4000 [tent]=3000 [workbench]=4000 [campfire]=2400 [boat]=3000 [ferry]=8000
  [chest]=2400 [lamp]=2000 [sign]=1600 [research_table]=4000 [lootcrate]=2000 [treasure]=2400 [pallet]=1200 [bench]=1600
  [picnic]=2000 [cabinet]=2000 [planter]=1600 [adv_workbench]=4000 )
FRONT=" vending town_turret turret tent workbench chest lamp sign research_table lootcrate treasure bench picnic cabinet adv_workbench "
while read -r k u; do
  [ -z "$k" ] && continue
  [ -f "tools/raw/props/$k.glb" ] || curl -s -o "tools/raw/props/$k.glb" "$u"
  if [ -f "public/assets/models/$k.glb" ] && [ "public/assets/models/$k.glb" -nt "tools/raw/props/$k.glb" ] && [ -z "$FORCE" ]; then continue; fi
  yaw=""
  [[ "$FRONT" == *" $k "* ]] && yaw=-90
  node tools/optimize_glb.mjs "tools/raw/props/$k.glb" "$k" "${TRIS[$k]:-1500}" "" $yaw | grep -v prune
done < tools/raw/prop_tripo_urls.txt
