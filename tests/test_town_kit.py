"""The town kit's files, without Blender or the network."""
from __future__ import annotations

import json
from pathlib import Path

import pytest
from PIL import Image

from factory.workers import town_kit


def _maps(folder: Path) -> dict[str, str]:
    folder.mkdir(parents=True, exist_ok=True)
    out = {}
    for m in ("diff", "nor", "arm", "disp"):
        p = folder / f"{m}.jpg"
        Image.new("RGB", (64, 64), (100, 120, 140)).save(p)
        out[m] = str(p)
    return out


def test_a_surface_becomes_three_square_webps(tmp_path):
    files = town_kit.pack_surface(_maps(tmp_path / "src"), tmp_path, "plaster")
    assert files == ["plaster_diff.webp", "plaster_nor.webp", "plaster_arm.webp"]
    assert Image.open(tmp_path / "plaster_nor.webp").size == (town_kit.TILE, town_kit.TILE)


def test_a_surface_without_a_normal_map_is_refused(tmp_path):
    maps = _maps(tmp_path / "src")
    del maps["nor"]
    with pytest.raises(ValueError, match="no nor"):
        town_kit.pack_surface(maps, tmp_path, "brick")


def test_the_kit_is_built_once_per_recipe(tmp_path):
    calls = []

    def fetch(asset, res):
        calls.append(asset)
        return {"maps": _maps(tmp_path / "src" / asset), "size_m": 2.0}

    def blender(script, args, timeout):
        (Path(args[0]) / "kit.glb").write_bytes(b"glTF")
        (Path(args[0]) / "kit.json").write_text(json.dumps({"window_120": {"tris": 10}}))

    out = tmp_path / "town"
    info = town_kit.build_town_kit(out, fetch, blender)
    assert set(info["surfaces"]) == set(town_kit.SURFACES)
    assert info["pieces"] == {"window_120": {"tris": 10}}
    assert not (out / "kit.json").exists()
    town_kit.build_town_kit(out, fetch, blender)
    assert len(calls) == len(town_kit.SURFACES)  # second build: nothing fetched


def test_a_blender_run_that_writes_nothing_fails(tmp_path):
    def fetch(asset, res):
        return {"maps": _maps(tmp_path / "src" / asset), "size_m": 2.0}

    with pytest.raises(RuntimeError, match="kit.glb"):
        town_kit.build_town_kit(tmp_path / "town", fetch, lambda *a, **k: None)
