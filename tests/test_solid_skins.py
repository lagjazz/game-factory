"""The baked hero is drawn solid (factory/workers/char_blender.py solid_skins): skin, clothes and boots OPAQUE, hair
and lashes cut out (MASK), nothing BLEND. Blended skin hid nothing behind it, so a leg or an arm showed through the
body. Checked on the last bake on this machine; skipped where nothing was baked."""
import json
import struct
from pathlib import Path

import pytest

BAKED = Path("/mnt/ai/game-factory-data/projects/kowloon-chapter/.bake/brawler_jin/brawler_jin.glb")


def materials(glb: Path) -> list[dict]:
    data = glb.read_bytes()
    size = struct.unpack_from("<I", data, 12)[0]
    return json.loads(data[20 : 20 + size])["materials"]


@pytest.mark.skipif(not BAKED.exists(), reason="no bake of the hero on this machine")
def test_the_baked_hero_blends_nothing_and_only_hair_is_cut_out():
    modes = {m["name"]: m.get("alphaMode", "OPAQUE") for m in materials(BAKED)}
    assert "BLEND" not in modes.values(), modes
    for name, mode in modes.items():
        hairy = any(w in name.lower() for w in ("hair", "lash", "moustache", "beard", "brow"))
        assert mode == ("MASK" if hairy else "OPAQUE"), (name, mode)
