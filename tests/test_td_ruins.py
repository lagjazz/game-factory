"""Ruined houses for a city: made from pictures when the library has them, otherwise built from wall cells."""
from __future__ import annotations

import dataclasses
import json
from pathlib import Path

from factory.workers import td_ruins


def _library(tmp_path, monkeypatch, names):
    lib = tmp_path / "lib"
    (lib / td_ruins.GENERATED_DIR).mkdir(parents=True, exist_ok=True)
    for n in names:
        (lib / td_ruins.GENERATED_DIR / f"{n}.glb").write_bytes(b"glb" * 10)
    monkeypatch.setattr(td_ruins, "PATHS", dataclasses.replace(td_ruins.PATHS, asset_library=lib))
    return lib


def test_generated_buildings_are_used_when_the_library_has_them(tmp_path, monkeypatch):
    _library(tmp_path, monkeypatch, ["apartment", "church"])
    found = td_ruins.generated()
    assert [g["name"] for g in found] == ["apartment", "church"]
    assert all(Path(g["src"]).exists() and g["w"] > 0 and g["tris"] > 0 for g in found)


def test_without_pictures_the_houses_are_built_from_cells(tmp_path, monkeypatch):
    _library(tmp_path, monkeypatch, [])
    ran = []
    monkeypatch.setattr(td_ruins, "unit_dir", lambda: tmp_path / "units")
    monkeypatch.setattr(td_ruins.poly, "download_texture_set", lambda a, r: {"maps": {"diff": "d", "nor": "n", "arm": "a"}})

    def blender(script, args, timeout):
        job = json.loads(Path(args[0]).read_text())
        ran.append(script)
        Path(job["out"]).write_bytes(b"glb")
        Path(job["info"]).write_text(json.dumps([{"name": "house_0", "w": 9, "d": 7, "height": 9.6}]))

    monkeypatch.setattr(td_ruins, "_run_blender_script", blender)
    monkeypatch.setattr(td_ruins, "_optimize", lambda src, dst, tex, keep_objects: dst.write_bytes(src.read_bytes()))
    houses = td_ruins.build_ruins(tmp_path / "out")
    assert houses[0]["name"] == "house_0" and (tmp_path / "out/ruins.glb").exists()
    assert ran == [td_ruins._SCRIPT.read_text(encoding="utf-8")]


def test_pictures_change_the_recipe_so_the_file_is_made_again(tmp_path, monkeypatch):
    _library(tmp_path, monkeypatch, [])
    before = td_ruins.recipe_key()
    _library(tmp_path, monkeypatch, ["apartment"])
    assert td_ruins.recipe_key() != before
