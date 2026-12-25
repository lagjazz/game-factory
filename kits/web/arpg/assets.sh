#!/bin/sh
# Fetches what the scene is made of from the local asset library (all CC0 scans; the figures are our own). Run once.
set -e
cd "$(dirname "$0")"
L=${ASSET_LIBRARY:-/mnt/ai/apps/asset-library}/polyhaven
mkdir -p public/assets/tex public/assets/models public/assets/chars
for n in stone_pavers brown_mud_dry burned_ground_01 sandstone_cracks bark_willow; do for k in diff nor arm disp; do cp "$L/${n}_1k_maps/T_${n}_$k.jpg" "public/assets/tex/${n}_$k.jpg"; done; done
for r in 01 02 03; do cp "$L/rock_moss_set_01_1k/web/rock_moss_set_01_rock$r.glb" public/assets/models/; done
mkdir -p public/assets/sfx
for s in whiff_light whiff_heavy sword_swing blade_hit_body blade_hit_metal armor_break thud_deep gore_hit body_fall slide_whoosh footstep_stone debris_fall war_boom boss_braam ki_fire missile_launch ki_blast style_up church_bell temple_gong ui_deny campfire wind_storm scifi_arc prop_smash scifi_drain jet_flyby; do
  for f in "$L"/../ready/sounds/combat/${s}_[0-9][0-9].wav; do o=public/assets/sfx/$(basename "$f" .wav).ogg; [ -f "$o" ] || ffmpeg -v error -y -i "$f" -c:a libvorbis -q:a 4 "$o"; done
done
mkdir -p public/assets/music && cp "$L"/../ready/sounds/music_arpg/*.ogg public/assets/music/   # made with gf bgm (see docs)
for c in knight skeleton brute demon; do [ -f public/assets/chars/arpg_$c.glb ] || gf web-char "$PWD/chars/$c.json" "$PWD/public/assets/chars" >/dev/null; done
cp ../../../arpg_lab/public/assets/chars/skeleton.glb ../../../arpg_lab/public/assets/chars/knight_longsword.glb public/assets/chars/
echo assets ready
