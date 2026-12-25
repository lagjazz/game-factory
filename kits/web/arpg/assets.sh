#!/bin/sh
# Fetches what the scene is made of from the local asset library (all CC0 scans; the figures are our own). Run once.
set -e
cd "$(dirname "$0")"
L=${ASSET_LIBRARY:-/mnt/ai/apps/asset-library}/polyhaven
mkdir -p public/assets/tex public/assets/models public/assets/chars
for n in stone_pavers brown_mud_dry burned_ground_01 sandstone_cracks bark_willow rock_face_03 rock_wall_08 floor_tiles_02 mossy_cobblestone leafy_grass dry_mud_field_001 coast_sand_rocks_02 rocky_terrain_02 cobblestone_05 concrete_layers_02 dirt_floor withered_grass; do for k in diff nor arm disp; do cp "$(ls -d "$L/${n}_1k_maps" "$L/${n}_2k_maps" 2>/dev/null | head -1)/T_${n}_$k.jpg" "public/assets/tex/${n}_$k.jpg"; done; done
for r in 01 02 03; do cp "$L/rock_moss_set_01_1k/web/rock_moss_set_01_rock$r.glb" public/assets/models/; done
# carved things (bought packs: personal use only, never committed), made small for the browser
for f in $(sed -n 's/.*P("\([^"]*\)".*/&/p' src/props.js | grep -o 'P("[^"]*"' | cut -d'"' -f2 | sort -u); do
  [ -f "public/assets/models/$f.glb" ] || { s=$(ls "$L"/../prop/*/glb/$f.glb "$L"/../ready/props/$f.glb 2>/dev/null | head -1); ../node_modules/.bin/gltf-transform optimize "$s" "public/assets/models/$f.glb" --compress meshopt --texture-compress webp --texture-size 1024 --simplify false >/dev/null; }
done
mkdir -p public/assets/sfx
for s in whiff_light whiff_heavy sword_swing blade_hit_body blade_hit_metal armor_break thud_deep gore_hit body_fall slide_whoosh footstep_stone debris_fall war_boom boss_braam ki_fire missile_launch ki_blast style_up church_bell temple_gong ui_deny campfire wind_storm scifi_arc prop_smash scifi_drain jet_flyby; do
  for f in "$L"/../ready/sounds/combat/${s}_[0-9][0-9].wav; do o=public/assets/sfx/$(basename "$f" .wav).ogg; [ -f "$o" ] || ffmpeg -v error -y -i "$f" -c:a libvorbis -q:a 4 "$o"; done
done
mkdir -p public/assets/music && cp "$L"/../ready/sounds/music_arpg/*.ogg public/assets/music/   # made with gf bgm (see docs)
for c in knight skeleton brute demon orc scale priest guard tyrant ringer; do [ -f public/assets/chars/arpg_$c.glb ] || gf web-char "$PWD/chars/$c.json" "$PWD/public/assets/chars" >/dev/null; done
for c in spider ghoul wolf; do cp "$L/../ready/chars/arpg_$c.glb" public/assets/chars/; done; node creature.mjs >/dev/null   # with motions of their own (creatures/*.json, gf mech)
cp ../../../arpg_lab/public/assets/chars/skeleton.glb ../../../arpg_lab/public/assets/chars/knight_longsword.glb public/assets/chars/
echo assets ready
