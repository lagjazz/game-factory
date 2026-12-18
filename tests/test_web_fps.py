"""Unit tests for factory.pipelines.web_fps (Iron Rift / 3D FPS kind)."""
import json
import os
from pathlib import Path

import pytest

from factory.config import REPO_ROOT
from factory.pipelines import web_fps


def _minimal_fps() -> dict:
    return {
        "kind": "fps",
        "title": "Iron Rift",
        "player": {"hp": 100, "armorMax": 150, "armorRegen": 55, "armorDelay": 1.0, "damageMult": 1.25},
        "weapons": {
            "rifle": {"damage": 22, "rpm": 620, "mag": 32},
            "shotgun": {"damage": 16, "pellets": 7, "rpm": 140, "mag": 8},
            "rocket": {"damage": 140, "splash": 6.0, "rpm": 52, "mag": 4},
        },
        "waves": [{"id": 1, "enemies": [{"type": "wolf_merc", "count": 4}]}],
    }


def test_validate_ok():
    web_fps.validate(_minimal_fps())


def test_validate_rejects_missing_weapon():
    g = _minimal_fps()
    del g["weapons"]["shotgun"]
    with pytest.raises(web_fps.FpsSpecError, match="shotgun"):
        web_fps.validate(g)


def test_validate_rejects_empty_waves():
    g = _minimal_fps()
    g["waves"] = []
    with pytest.raises(web_fps.FpsSpecError, match="waves"):
        web_fps.validate(g)


def test_pack_fps_assets_copies_local_files(tmp_path: Path):
    proj = tmp_path / "proj"
    proj.mkdir()
    (proj / "bg.png").write_bytes(b"PNG")
    (proj / "bgm.ogg").write_bytes(b"OGG")
    (proj / "gun.glb").write_bytes(b"GLB")
    g = _minimal_fps()
    g["models"] = {"rifle": "gun.glb"}
    g["ui"] = {"loadingBg": "bg.png"}
    g["music"] = {"title": "bgm.ogg"}
    packed = web_fps.pack_fps_assets(g, proj, proj / "public/assets")
    assert packed["models"]["rifle"] == "./assets/models/rifle.glb"
    assert packed["ui"]["loadingBg"] == "./assets/ui/loadingBg.png"
    assert packed["music"]["title"] == "./assets/music/title.ogg"
    assert (proj / "public/assets/models/rifle.glb").is_file()


def test_validate_rejects_unknown_player_key():
    g = _minimal_fps()
    g["player"]["hpMax"] = 100
    with pytest.raises(web_fps.FpsSpecError, match="hpMax"):
        web_fps.validate(g)


def test_validate_rejects_unknown_enemy_type():
    g = _minimal_fps()
    g["waves"][0]["enemies"].append({"type": "dragon", "count": 1})
    with pytest.raises(web_fps.FpsSpecError, match="dragon"):
        web_fps.validate(g)


def test_validate_rejects_weapon_without_rpm():
    g = _minimal_fps()
    del g["weapons"]["rifle"]["rpm"]
    with pytest.raises(web_fps.FpsSpecError, match="rifle.*rpm"):
        web_fps.validate(g)


def test_example_spec_is_valid():
    web_fps.validate(json.loads((REPO_ROOT / "kits/web/specs/fps.json").read_text(encoding="utf-8")))


def test_pack_fps_assets_missing_music_is_an_error(tmp_path: Path):
    g = _minimal_fps()
    g["music"] = {"title": "nope.ogg"}
    with pytest.raises(web_fps.FpsSpecError, match="music.title"):
        web_fps.pack_fps_assets(g, tmp_path, tmp_path / "public/assets")


def test_pack_fps_assets_recopies_a_swapped_older_track(tmp_path: Path):
    (tmp_path / "new.ogg").write_bytes(b"NEW")
    (tmp_path / "old.ogg").write_bytes(b"OLDER")
    os.utime(tmp_path / "old.ogg", (1, 1))
    g = _minimal_fps()
    g["music"] = {"title": "new.ogg"}
    web_fps.pack_fps_assets(g, tmp_path, tmp_path / "public/assets")
    g["music"] = {"title": "old.ogg"}
    web_fps.pack_fps_assets(g, tmp_path, tmp_path / "public/assets")
    assert (tmp_path / "public/assets/music/title.ogg").read_bytes() == b"OLDER"
