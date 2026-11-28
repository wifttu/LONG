#!/bin/bash
# Download finished prop GLBs listed in tools/raw/prop_tripo_urls.txt and
# optimise them into public/assets/models with a per-prop triangle budget.
# Props rendered from the front get yaw -90 (Tripo faces them along -x).
cd "$(dirname "$0")/.."
mkdir -p tools/raw/props
declare -A TRIS=( [rock]=1200 [stump]=800 [bush]=1200 [bush_berry]=1500 [deadtree]=1500 [appletree]=2000 [barrel]=800 [crate]=800
  [vending]=2500 [town_turret]=2500 [turret]=2000 [tent]=1500 [workbench]=2000 [campfire]=1200 [boat]=1500 [ferry]=4000
  [chest]=1200 [lamp]=1000 [sign]=800 [research_table]=2000 [lootcrate]=1000 [treasure]=1200 [pallet]=600 [bench]=800
  [picnic]=1000 [cabinet]=1000 [planter]=800 [adv_workbench]=2000 )
FRONT=" vending town_turret turret tent workbench chest lamp sign research_table lootcrate treasure bench picnic cabinet adv_workbench "
while read -r k u; do
  [ -z "$k" ] && continue
  [ -f "tools/raw/props/$k.glb" ] || curl -s -o "tools/raw/props/$k.glb" "$u"
  if [ -f "public/assets/models/$k.glb" ] && [ "public/assets/models/$k.glb" -nt "tools/raw/props/$k.glb" ] && [ -z "$FORCE" ]; then continue; fi
  yaw=""
  [[ "$FRONT" == *" $k "* ]] && yaw=-90
  node tools/optimize_glb.mjs "tools/raw/props/$k.glb" "$k" "${TRIS[$k]:-1500}" "" $yaw | grep -v prune
done < tools/raw/prop_tripo_urls.txt
