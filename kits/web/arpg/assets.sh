#!/bin/sh
# Fetches what the scene is made of from the local asset library (all CC0 scans; the figures are our own). Run once.
set -e
cd "$(dirname "$0")"
L=${ASSET_LIBRARY:-/mnt/ai/apps/asset-library}/polyhaven
mkdir -p public/assets/tex public/assets/models public/assets/chars
for n in stone_pavers brown_mud_dry burned_ground_01 sandstone_cracks bark_willow; do for k in diff nor arm disp; do cp "$L/${n}_1k_maps/T_${n}_$k.jpg" "public/assets/tex/${n}_$k.jpg"; done; done
for r in 01 02 03; do cp "$L/rock_moss_set_01_1k/web/rock_moss_set_01_rock$r.glb" public/assets/models/; done
cp ../../../arpg_lab/public/assets/chars/skeleton.glb ../../../arpg_lab/public/assets/chars/knight_longsword.glb public/assets/chars/
echo assets ready
