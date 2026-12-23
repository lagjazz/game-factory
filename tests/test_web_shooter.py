"""The squad shooter's game.json checks: the example passes, and each mistake is named so it can be fixed."""
from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from factory.config import REPO_ROOT
from factory.pipelines import web_game, web_shooter

EXAMPLE = json.loads((REPO_ROOT / "kits/web/specs/shooter.json").read_text(encoding="utf-8"))


def _bad(change, words: str) -> None:
    game = copy.deepcopy(EXAMPLE)
    change(game)
    with pytest.raises(web_shooter.ShooterSpecError, match=words):
        web_shooter.validate(game)


def test_example_is_valid():
    web_shooter.validate(EXAMPLE)
    web_game.validate(EXAMPLE)  # through the general door too


def test_shooter_is_a_kind_with_its_own_example(tmp_path):
    assert "shooter" in web_game.KINDS
    made = web_game.new_game(tmp_path / "g", "shooter")
    assert json.loads(made.read_text())["kind"] == "shooter"


def test_unknown_keys_are_named():
    _bad(lambda g: g.update(towers={}), "no key towers")
    _bad(lambda g: g["units"]["trooper"].update(hpp=3), "no key hpp")


def test_weapons_must_exist():
    _bad(lambda g: g["units"]["trooper"].update(weapon="laser_sword"), "laser_sword")


def test_cover_shape_and_length():
    _bad(lambda g: g["map"]["cover"].append([0, 0, 0, 0]), "length")
    _bad(lambda g: g["map"]["cover"].append([0, 0, 3, 0, "tall"]), "low, high, wall")
    _bad(lambda g: g["map"]["cover"].append([0, 0, 3]), r"\[x0, y0, x1, y1\]")


def test_points_inside_the_map_and_out_of_ruins():
    _bad(lambda g: g["player"].update(at=[-80, 0]), "outside map.size")
    _bad(lambda g: g["fights"][0]["groups"].append({"unit": "trooper", "at": [-41, 8.5]}), "inside the ruin")


def test_fights_need_a_zone_and_known_units():
    _bad(lambda g: g["fights"][0].update(zone=[5, 0, 1, 2]), "zone")
    _bad(lambda g: g["fights"][0]["groups"].append({"unit": "dragon", "at": [0, 0]}), "dragon")
    _bad(lambda g: g["fights"][0]["groups"].append({"unit": "player", "at": [0, 0]}), "player's own unit")
    _bad(lambda g: g.update(fights=[]), "at least one fight")


def test_vehicles_need_a_model_from_the_library():
    _bad(lambda g: g["units"]["tank"].update(model="spaceship"), "spaceship")
    assert web_shooter.vehicle_models(EXAMPLE) == ["tank"]


def test_the_street_comes_in_from_off_the_map():
    _bad(lambda g: g["map"]["roads"].update(street=[[0, 0], [10, 0]]), "outside map.size")


def test_mag_and_reload_go_together():
    _bad(lambda g: g["weapons"]["rifle"].pop("reload"), "mag and reload together")


def test_every_stock_sound_name_is_one_the_game_plays():
    played = (REPO_ROOT / "kits/web/shooter/main.js").read_text(encoding="utf-8")
    for name in web_shooter.SOUNDS:
        assert f'"{name}"' in played, name


def test_the_build_packs_every_shooter_sound(tmp_path, monkeypatch):
    import shutil

    if not shutil.which("ffmpeg"):
        pytest.skip("ffmpeg")
    import numpy as np
    import soundfile as sf

    wav = tmp_path / "click.wav"
    sf.write(wav, np.zeros(4800), 48000)
    done = web_game._sounds({name: str(wav) for name in web_shooter.SOUNDS}, tmp_path / "sfx")
    assert set(done) == set(web_shooter.SOUNDS)


def test_pickups_name_a_known_gun_and_lie_on_open_ground():
    _bad(lambda g: g["pickups"].append({"at": [0, 0], "weapon": "railgun"}), "railgun")
    _bad(lambda g: g["pickups"].append({"at": [-41, 8.5], "weapon": "sniper"}), "inside the ruin")
    _bad(lambda g: g["weapons"]["sniper"].update(laser=500), "laser")


def test_the_gate_refuses_a_dist_older_than_its_sources(tmp_path):
    import os

    from cli.web_commands import stale_dist

    (tmp_path / "dist").mkdir()
    (tmp_path / "src").mkdir()
    (tmp_path / "dist/index.html").write_text("x")
    src = tmp_path / "src/view.js"
    src.write_text("y")
    os.utime(tmp_path / "dist/index.html", (1000, 1000))
    assert stale_dist(tmp_path) == src  # the build after this edit failed: never check the old game
    os.utime(src, (900, 900))
    assert stale_dist(tmp_path) is None


def test_soldiers_and_guns_named_in_the_game_must_exist():
    _bad(lambda g: g["units"]["trooper"].update(char="ghost"), "ghost")
    _bad(lambda g: g["units"]["tank"].update(char="trooper"), "vehicle")
    _bad(lambda g: g["weapons"]["rifle"].update(model=3), "model")
    _bad(lambda g: g["weapons"]["rifle"].update(model="rifle.fbx"), ".glb")


def test_guns_are_packed_for_the_browser_and_found_by_the_game(tmp_path, monkeypatch):
    import shutil

    from factory.workers import char_worker

    gun = tmp_path / "ar.glb"
    gun.write_bytes(b"glTF")
    packed = []
    monkeypatch.setattr(char_worker, "_web_glb", lambda src, dst: (packed.append(src), shutil.copy(src, dst)))
    game = {"weapons": {"rifle": {"model": str(gun)}, "launcher": {}}}
    out = web_game.shooter_guns(game, tmp_path / "proj", tmp_path / "assets/guns")
    assert out["rifle"]["model"] == "guns/rifle.glb"
    assert "model" not in out["launcher"]
    assert (tmp_path / "assets/guns/rifle.glb").read_bytes() == b"glTF"
    web_game.shooter_guns(game, tmp_path / "proj", tmp_path / "assets/guns")
    assert len(packed) == 1  # unchanged: not packed again
    with pytest.raises(web_game.GameSpecError, match="no such file"):
        web_game.shooter_guns({"weapons": {"rifle": {"model": "/no/gun.glb"}}}, tmp_path, tmp_path / "g")


def test_town_cover_kinds_and_keys_pass():
    """What gf level-make writes: walls, sills under windows, ruins, cars; a flat town map."""
    game = copy.deepcopy(EXAMPLE)
    game["map"]["cover"] += [[0, 0, 3, 0, kind] for kind in web_shooter.COVER_KINDS]
    game["map"].update(flat=True, town={"streets": [], "buildings": []})
    web_shooter.validate(game)


def test_a_port_map_passes():
    """What gf level-make writes for "theme": "port": container cover and the port for the view, on the coast."""
    game = copy.deepcopy(EXAMPLE)
    game["map"]["cover"] += [[0, 0, 3, 0, "container"]]
    game["map"].update(flat=True, theme="coast", town={"streets": []}, port={"containers": [], "quay": 12, "cranes": [], "lights": [], "ship": {"x0": 0, "x1": 1, "y": 20}})
    web_shooter.validate(game)


def test_kinds_match_the_game():
    """The Python list of cover kinds is the game's own (kits/web/shooter/map.js)."""
    text = (REPO_ROOT / "kits/web/shooter/map.js").read_text(encoding="utf-8")
    line = next(t for t in text.splitlines() if t.startswith("export const KINDS"))
    assert json.loads(line.split("=", 1)[1].strip().rstrip(";")) == list(web_shooter.COVER_KINDS)


# ---- levels: level 1 is the game itself, each entry of "levels" a later one that changes only what it names ----

def _level(**over):
    first = copy.deepcopy(EXAMPLE)
    return {"title": "Old Town", "map": copy.deepcopy(first["map"]), "player": copy.deepcopy(first["player"]), "fights": copy.deepcopy(first["fights"]), **over}


def test_a_later_level_is_valid_and_plays_as_the_game_with_its_changes():
    game = {**copy.deepcopy(EXAMPLE), "levels": [_level()]}
    web_shooter.validate(game)
    one, two = web_shooter.level_games(game)
    assert "levels" not in one and one["title"] == EXAMPLE["title"]
    assert two["title"] == "Old Town" and two["units"] == EXAMPLE["units"]


def test_a_level_may_not_change_units_or_weapons():
    _bad(lambda g: g.update(levels=[_level(units={})]), r"levels\[0\] cannot change units")


def test_a_mistake_in_a_level_names_the_level():
    _bad(lambda g: g.update(levels=[_level(player={"at": [999, 0]})]), r"levels\[0\]: player.at")


def test_join_makes_one_game_of_several_each_a_level():
    town = {**copy.deepcopy(EXAMPLE), "title": "Old Town", "exit": [10, 0, 3]}
    game = web_shooter.join([copy.deepcopy(EXAMPLE), town])
    web_shooter.validate(game)
    assert game["title"] == EXAMPLE["title"]
    assert game["levels"] == [{"title": "Old Town", "intro": town["intro"], "lighting": town.get("lighting", "dusk"), "map": town["map"], "player": town["player"], "allies": town.get("allies", []), "exit": [10, 0, 3], "supplies": town.get("supplies", []), "pickups": town.get("pickups", []), "grenade": town.get("grenade", {}), "fights": town["fights"]}]


def test_join_refuses_games_whose_soldiers_differ():
    other = copy.deepcopy(EXAMPLE)
    other["units"]["trooper"]["hp"] = 999
    with pytest.raises(web_shooter.ShooterSpecError, match="units differ"):
        web_shooter.join([copy.deepcopy(EXAMPLE), other])


def test_build_gives_each_level_its_own_ground_and_light(tmp_path, monkeypatch):
    town = {**copy.deepcopy(EXAMPLE), "title": "Old Town", "lighting": "night"}
    town["map"] = {**town["map"], "theme": "city", "town": {"buildings": []}}
    game = web_shooter.join([copy.deepcopy(EXAMPLE), town])
    project = tmp_path / "p"
    project.mkdir()
    (project / "game.json").write_text(json.dumps(game))
    envs, kits = [], []
    monkeypatch.setattr(web_game, "build_td_env", lambda theme, light, out: envs.append((theme, light, out.name)))
    monkeypatch.setattr(web_game, "build_town_kit", lambda out: kits.append(out) or {"pieces": {}})
    monkeypatch.setattr(web_game, "build_td_units", lambda models, out: [])
    monkeypatch.setattr(web_game, "shooter_guns", lambda g, p, out: g["weapons"])
    monkeypatch.setattr(web_game, "_characters", lambda *a: None)
    monkeypatch.setattr(web_game, "_stock_sounds", lambda s: {})
    monkeypatch.setattr(web_game, "_sounds", lambda s, out: {})
    monkeypatch.setattr(web_game, "sync_kit", lambda p: None)
    monkeypatch.setattr(web_game.shooter_props, "pack_kit", lambda out, port=False, works=False: {"props": {}, "missing": []})
    monkeypatch.setattr(web_game, "_run_vite", lambda p: (p / "dist").mkdir())
    web_game.build_game(project)
    assert envs == [(EXAMPLE["map"].get("theme", "field"), EXAMPLE.get("lighting", "dusk"), "0"), ("city", "night", "1")]
    assert len(kits) == 1  # a level has a town: the kit is made


def test_a_winding_route_may_be_tall_but_not_endless():
    def tall(h):
        def change(g):
            x0, _, x1, _ = g["map"]["size"]
            g["map"]["size"] = [x0, -h / 2, x1, h / 2]
        return change
    game = copy.deepcopy(EXAMPLE)
    tall(108)(game)
    web_shooter.validate(game)  # three rows of street, stacked
    _bad(tall(200), "16 to 150 m high")


def test_a_hand_made_map_may_have_scenery_where_it_fits():
    def props(*items):
        def change(g):
            g["map"]["props"] = list(items)
        return change
    game = copy.deepcopy(EXAMPLE)
    props({"kind": "tree", "at": [0, -10], "r": 0.45, "size": 0.9}, {"kind": "barrel", "at": [5, -10.5], "r": 0.35}, {"kind": "tank", "at": [38, 9], "r": 1.6})(game)
    web_shooter.validate(game)
    _bad(props({"kind": "statue", "at": [0, -10], "r": 1}), "tree, barrel, tank")
    _bad(props({"kind": "tree", "at": [999, 0], "r": 0.45}), r"map.props\[0\]")
    _bad(props({"kind": "tank", "at": [38, 9], "r": 9}), r"map.props\[0\] r")


def test_a_soldier_may_be_marked_as_inside_a_house():
    game = copy.deepcopy(EXAMPLE)
    game["fights"][0]["groups"][0]["room"] = True
    web_shooter.validate(game)


def test_min_wins_is_how_many_of_eight_the_computer_must_win():
    from factory.pipelines import web_shooter

    base = json.loads((REPO_ROOT / "kits/web/specs/shooter.json").read_text(encoding="utf-8"))
    web_shooter.validate({**base, "min_wins": 1})  # a hard game: the computer player is weaker than a person
    for bad in (0, 9, 2.5, "1"):
        with pytest.raises(web_shooter.ShooterSpecError, match="min_wins"):
            web_shooter.validate({**base, "min_wins": bad})


def test_the_kinds_of_place_are_those_the_level_maker_builds():
    js = "".join((Path(__file__).parents[1] / "kits/web/shooter/level" / f).read_text(encoding="utf-8") for f in ("town.js", "places.js"))
    for kind in web_shooter.CELLS:
        assert f"\n  {kind}(z, ctx) {{" in js
