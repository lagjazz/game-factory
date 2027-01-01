#!/bin/sh
# Fetches eleven foes (see the last loop) from the OpenGame character library and bakes them.
# Licence: free in one's own games, sold ones too; the files themselves may NOT be passed on, not even changed, nor put into
# a library, kit or repository. So they stay out of git and out of the asset library; everyone fetches their own.
set -e
cd "$(dirname "$0")"
D=/mnt/ai/game-factory-data/staging/arpg/gcd
API=https://characters.opengame.io/v1
mkdir -p "$D/anims"
get() { curl -sfL -A local-3d-tool "$1"; }
pick() { python3 -I -c 'import json,sys
d = json.load(sys.stdin)
print(d["model"]["glb"] if len(sys.argv) < 2 else next(a["fbx"] for a in d["results"] if a["id"] == sys.argv[1]))' "$@"; }
for c in graven-belfry borak-stonehoof othryn-velkarr alderbark-ancient boletus-cragcap thrym-glaciermaw salamander-knight-ignis neri-rime-of-cistern calderon-baelik draven-cobaltmaw keldrin-korrath; do [ -s "$D/$c.glb" ] || get "$(get "$API/characters/$c" | pick)" > "$D/$c.glb"; done
for a in great_sword_jump_attack; do [ -s "$D/anims/$a.fbx" ] || get "$(get "$API/animations?limit=200" | pick $a)" > "$D/anims/$a.fbx"; done
for c in gargoyle minotaur goldking treant mushroom frostgiant salamander toad bishop drake pilgrim; do [ -f public/assets/chars/arpg_$c.glb ] || gf web-char "$PWD/chars/$c.json" "$PWD/public/assets/chars" >/dev/null; done
echo figures ready
