"""Bought vehicle models -> small GLBs for the tower defence game, without Blender."""
from __future__ import annotations

import dataclasses
import json
from pathlib import Path

import pytest

from factory.pipelines import web_td
from factory.workers import td_units


@pytest.fixture
def lab(tmp_path, monkeypatch):
    library = tmp_path / "library"
    monkeypatch.setattr(td_units, "PATHS", dataclasses.replace(td_units.PATHS, data_root=tmp_path / "data", asset_library=library))
    jobs = []

    def blender(script, args, timeout):
        job = json.loads(Path(args[0]).read_text())
        jobs.append(job)
        Path(job["out"]).write_bytes(b"glTF" + job["name"].encode())
        return "STATS " + json.dumps({"tris": job["tris"] - 1, "size": [job["length"], 1, 1]}) + "\n"

    monkeypatch.setattr(td_units, "_run_blender_script", blender)
    return library, jobs


def _own(library: Path, *names: str) -> None:
    for n in names:
        src = library / td_units.CATALOGUE[n]["src"]
        src.parent.mkdir(parents=True, exist_ok=True)
        src.write_bytes(b"fbx")


def test_every_enemy_model_has_a_real_model_and_a_box_to_fall_back_on():
    assert set(web_td.ENEMY_MODELS) == set(td_units.CATALOGUE)
    for name, entry in td_units.CATALOGUE.items():
        assert entry["box"] in ("soldier", "jeep", "tank", "heli"), name
        assert set(entry.get("roles", {}).values()) <= td_units.ROLES, name
        assert ("length" in entry) != ("height" in entry), name


def test_models_are_made_once_and_copied_into_the_game(lab, tmp_path):
    library, jobs = lab
    _own(library, "tank", "heli")
    out = tmp_path / "game/units"
    made = td_units.build_td_units(["tank", "heli", "tank"], out)
    assert made == {"tank": "tank.glb", "heli": "heli.glb"}
    assert json.loads((out / "units.json").read_text()) == made
    assert (out / "tank.glb").read_bytes() == b"glTFtank"
    assert [j["name"] for j in jobs] == ["tank", "heli"]
    td_units.build_td_units(["tank"], tmp_path / "other")
    assert len(jobs) == 2


def test_the_blender_job_says_what_to_cut_and_how_big(lab, tmp_path):
    library, jobs = lab
    _own(library, "tank", "soldier")
    td_units.build_td_units(["tank", "soldier"], tmp_path / "u")
    tank, soldier = jobs
    assert tank["src"] == str(library / td_units.CATALOGUE["tank"]["src"])
    assert tank["roles"]["Body_2"] == "turret" and tank["roles"]["Body_3"] == "barrel"
    assert 3 < tank["length"] < 4.5 and tank["tris"] <= 8000 and tank["texture"] <= 1024
    assert soldier["height"] and not soldier["legs"] and tank["walk"] is None
    walk = soldier["walk"]
    assert walk["frames"] >= 6 and soldier["tris"] / walk["frames"] <= 2000  # a real walk, cheap in every step
    assert walk["gun"] and walk["bones"] and set(walk["arms"]) == {"down", "forward", "elbow", "wrist", "pitch"}


def test_a_missing_library_leaves_the_box_models(lab, tmp_path):
    library, jobs = lab
    _own(library, "jeep")
    made = td_units.build_td_units(["jeep", "tank"], tmp_path / "u")
    assert made == {"jeep": "jeep.glb"} and [j["name"] for j in jobs] == ["jeep"]


def test_old_files_go_when_a_model_changes(lab, tmp_path, monkeypatch):
    library, jobs = lab
    _own(library, "jeep")
    td_units.build_td_units(["jeep"], tmp_path / "u")
    monkeypatch.setitem(td_units.CATALOGUE, "jeep", {**td_units.CATALOGUE["jeep"], "tris": 999})
    td_units.build_td_units(["jeep"], tmp_path / "u")
    assert len(jobs) == 2 and len(list(td_units.unit_dir().glob("jeep_*.glb"))) == 1


def test_a_failed_conversion_says_which_model(lab, tmp_path, monkeypatch):
    library, _ = lab
    _own(library, "heli")

    def broken(*a, **k):
        raise RuntimeError("Blender script failed")

    monkeypatch.setattr(td_units, "_run_blender_script", broken)
    with pytest.raises(RuntimeError, match="heli"):
        td_units.build_td_units(["heli"], tmp_path / "u")


def test_the_spec_checker_takes_the_new_vehicles():
    game = json.loads((Path(__file__).parents[1] / "kits/web/specs/td.json").read_text())
    game["enemies"]["tank"]["model"] = "heavy_tank"
    game["enemies"]["jeep"]["model"] = "mrap"
    web_td.validate(game)


def test_one_enemy_can_look_like_several_vehicles():
    game = json.loads((Path(__file__).parents[1] / "kits/web/specs/td.json").read_text())
    game["enemies"]["tank"]["model"] = ["tank", "heavy_tank"]
    web_td.validate(game)
    for bad in ([], ["tank", "boat"]):
        game["enemies"]["tank"]["model"] = bad
        with pytest.raises(web_td.TdSpecError, match="enemies.tank.model"):
            web_td.validate(game)
    game["enemies"]["tank"]["model"] = ["tank", "heavy_tank"]
    game["enemies"]["jeep"]["model"] = "tank"
    assert web_td.enemy_models(game) == ["soldier", "tank", "heavy_tank", "heli"]


def test_a_generated_boss_is_turned_to_face_forward(lab, tmp_path):
    library, jobs = lab
    _own(library, "hover", "walker")
    td_units.build_td_units(["hover", "walker"], tmp_path / "u")
    hover, walker = jobs
    assert hover["src"].endswith("generated/td_bosses/hover.glb") and hover["turn"] == 90
    assert walker["turn"] == 0


def test_the_spider_is_cut_into_eight_legs_that_walk(lab, tmp_path):
    library, jobs = lab
    _own(library, "walker", "tank")
    td_units.build_td_units(["walker", "tank"], tmp_path / "u")
    walker, tank = jobs
    assert walker["spider"] == {"legs": 8, "cut": td_units.CATALOGUE["walker"]["spider"]["cut"]}
    assert 0.2 < walker["spider"]["cut"] < 0.6  # where the body's side ends, as a share of half the width
    assert tank["spider"] is None
