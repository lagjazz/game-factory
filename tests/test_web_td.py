"""Tower defence games: spec mistakes are named, and the build needs no characters."""
from __future__ import annotations

import copy
import json
import re
from pathlib import Path

import pytest

from cli import web_commands
from factory.pipelines import web_game, web_td

SPEC = json.loads((web_game.KIT / "specs/td.json").read_text(encoding="utf-8"))


def test_the_example_is_valid():
    web_game.validate(SPEC)


def test_a_map_may_have_a_river_hills_and_woods():
    game = copy.deepcopy(SPEC)
    game["map"].update(river=[[-30, 3], [30, -2]], hills=[[8, 6, 5, 2.5]], woods=[[-10, -6, 3]], ruins=[[10, 6, 5]])
    web_game.validate(game)


def _set(path: str, value):
    def change(g):
        *head, last = [int(p) if p.isdigit() else p for p in path.split(".")]
        for k in head:
            g = g[k]
        if value is KeyError:
            del g[last]
        else:
            g[last] = value

    return change


@pytest.mark.parametrize(
    ("path", "value", "says"),
    [
        ("money", KeyError, "money"),
        ("lighting", "noon", "day, dusk, night, battle"),
        ("map.size", [5, 0, -5, 9], "x0 < x1"),
        ("map.roads", {}, "at least one road"),
        ("map.roads.main", [[0, 0]], "map.roads.main"),
        ("map.roads.main", [[0, 0], [0, 0]], "same point twice"),
        ("map.river", [[0, 0]], "map.river"),
        ("map.hills", [[0, 0, 5]], "map.hills[0]"),
        ("map.hills", [[0, 0, 5, 9]], "height"),
        ("map.woods", [[0, 0, -1]], "map.woods[0]"),
        ("map.ruins", [[0, 0]], "map.ruins[0]"),
        ("towers.mg.weapon", "laser", "bullet, flak, missile, shell"),
        ("towers.mg.model", "catapult", "towers.mg.model"),
        ("towers.mg.targets", ["sea"], "ground, air"),
        ("towers.mg.targets", "air", "ground, air"),
        ("towers.mg.rate", 0, "rate"),
        ("towers.gun.speed", KeyError, "speed"),
        ("towers.gun.splash", KeyError, "splash"),
        ("towers.mg.upgrades.0.cost", KeyError, "upgrades[0]"),
        ("towers.mg.upgrades.0.dammage", 5, "dammage"),
        ("enemies.tank.speed", -1, "speed"),
        ("enemies.tank.model", "mech", "soldier"),
        ("waves", [], "waves"),
        ("waves.0.groups", [], "waves[0]"),
        ("waves.0.groups.0.enemy", "zombie", "soldier, jeep, tank, heli"),
        ("waves.0.groups.0.count", 0, "count"),
        ("waves.0.groups.0.road", "north", "main"),
        ("strike.radius", KeyError, "strike"),
        ("livse", 5, "livse"),
        ("map.theme", "moon", "field"),
        ("map.roads.main", [[-10, 0], [20, 0]], "must start outside"),
        ("map.roads.main", [[-27, 0], [40, 0]], "must end inside"),
        ("towers.mg.armor", 5, "towers.mg has no key armor"),
        ("enemies.tank.armour", 5, "enemies.tank has no key armour"),
        ("waves.0.groups.0.number", 5, "waves[0].groups[0] has no key number"),
        ("strike.range", 5, "strike has no key range"),
    ],
)
def test_mistakes_are_named(path, value, says):
    game = copy.deepcopy(SPEC)
    _set(path, value)(game)
    with pytest.raises(web_game.GameSpecError) as e:
        web_game.validate(game)
    assert says in str(e.value)


def test_aircraft_need_something_that_can_shoot_them():
    game = copy.deepcopy(SPEC)
    for t in game["towers"].values():
        t["targets"] = ["ground"]
    with pytest.raises(web_game.GameSpecError, match="heli flies, but no tower"):
        web_game.validate(game)


def test_model_names_match_the_models_that_exist():
    code = (web_game.KIT / "td/models.js").read_text(encoding="utf-8")
    from factory.workers.td_units import CATALOGUE

    for name in web_td.TOWER_MODELS + web_td.ENEMY_MODELS:
        box = CATALOGUE[name]["box"] if name in CATALOGUE else name
        assert f"  {box}: () => [" in code
        if box != name:
            assert f'  {name}: "{box}",' in code  # the browser falls back on the same box


def test_build_needs_no_character_and_no_scene(tmp_path, monkeypatch):
    monkeypatch.setattr(web_game, "_run_vite", lambda p: (p / "dist").mkdir())
    monkeypatch.setattr(web_game, "_stock_sounds", lambda table: {})
    monkeypatch.setattr(web_game, "build_td_env", lambda theme, lighting, out: asked.append((theme, lighting, out.name)))
    monkeypatch.setattr(web_game, "build_td_units", lambda names, out: {n: f"{n}.glb" for n in names if n == "tank"})
    asked: list = []
    for name in ("build_env", "bake_character"):
        monkeypatch.setattr(web_game, name, lambda *a: pytest.fail("not for tower defence"))
    web_game.new_game(tmp_path, "td")
    report = web_game.build_game(tmp_path)
    assert report["kind"] == "td" and asked == [("field", "day", "0")] and report["real_models"] == ["tank"]
    assert json.loads((tmp_path / "public/assets/game.json").read_text())["towers"]["mg"]
    assert (tmp_path / "src/td/sim.js").exists()


@pytest.mark.parametrize(("kind", "script"), [("td", "src/td/check.mjs"), ("fps", "src/fps/check.mjs"), ("3d", "src/check.mjs")])
def test_each_kind_has_its_own_gate(tmp_path, monkeypatch, kind, script):
    (tmp_path / "game.json").write_text(json.dumps({"kind": kind}))
    (tmp_path / "src/td").mkdir(parents=True)
    (tmp_path / "src/fps").mkdir(parents=True)
    ran = []

    class Done:
        returncode, stdout, stderr = 0, '{"ok": true}', ""

    monkeypatch.setattr(web_commands.subprocess, "run", lambda cmd, **k: ran.append(cmd) or Done())
    assert web_commands.run_check(tmp_path, tmp_path / "shots")["ok"]
    assert Path(ran[0][1]) == tmp_path / script


def test_a_quick_check_plays_without_a_browser(tmp_path, monkeypatch):
    script = tmp_path / "src/td/check.mjs"
    script.parent.mkdir(parents=True)
    (tmp_path / "game.json").write_text('{"kind": "td"}')
    seen = []
    monkeypatch.setattr(web_commands.subprocess, "run", lambda cmd, **kw: seen.append(cmd) or type("R", (), {"returncode": 0, "stdout": '{"ok": true}', "stderr": ""})())
    web_commands.run_check(tmp_path, tmp_path / "shots", quick=True)
    web_commands.run_check(tmp_path, tmp_path / "shots")
    assert seen[0][-1] == "quick" and seen[1][-1] != "quick"


def _with_boss():
    game = copy.deepcopy(SPEC)
    game["enemies"]["walker"] = {"name": "Walker", "model": "walker", "hp": 3000, "speed": 0.8, "bounty": 200, "size": 2, "leak": 5,
                                 "scale": 1.4, "boss": {"regen": 0.01, "escort": {"enemy": "soldier", "every": 6, "count": 2}, "room": 4}}
    game["waves"][0]["boss"] = "walker"
    game["waves"][1]["boss"] = {"enemy": "walker", "hp": 1.5}
    return game


def test_a_wave_may_bring_a_boss():
    web_game.validate(_with_boss())
    assert {"walker", "hover", "bomber"} <= set(web_td.ENEMY_MODELS)


@pytest.mark.parametrize(
    ("path", "value", "says"),
    [
        ("waves.0.boss", "ghost", "waves[0].boss"),
        ("waves.0.boss", "tank", 'enemies.tank has no "boss"'),
        ("waves.1.boss", {"enemy": "walker", "hp": 0}, "hp"),
        ("waves.1.boss", {"enemy": "walker", "count": 2}, "has no key count"),
        ("enemies.walker.boss", {"rage": 1}, "has no key rage"),
        ("enemies.walker.boss.regen", 0.5, "regen"),
        ("enemies.walker.boss.room", -1, "room"),
        ("enemies.walker.boss.escort", {"enemy": "dragon", "every": 5, "count": 2}, "escort.enemy"),
        ("enemies.walker.boss.escort", {"enemy": "walker", "every": 5, "count": 2}, "cannot escort itself"),
        ("enemies.walker.boss.escort.count", 20, "count"),
        ("enemies.walker.scale", 9, "scale"),
    ],
)
def test_boss_mistakes_are_named(path, value, says):
    game = _with_boss()
    _set(path, value)(game)
    with pytest.raises(web_game.GameSpecError) as e:
        web_game.validate(game)
    assert says in str(e.value)


LEVEL_2 = {"title": "Old Town", "lighting": "night", "money": 500, "map": {**SPEC["map"], "theme": "city"}}


def test_later_levels_change_only_what_they_name():
    game = {**copy.deepcopy(SPEC), "levels": [LEVEL_2]}
    web_game.validate(game)
    one, two = web_td.level_games(game)
    assert one["title"] == SPEC["title"] and "levels" not in one
    assert two["title"] == "Old Town" and two["money"] == 500 and two["map"]["theme"] == "city"
    assert two["waves"] == SPEC["waves"] and two["towers"] == SPEC["towers"]


@pytest.mark.parametrize(
    ("level", "says"),
    [
        ({"towers": {}}, "levels[0] cannot change towers"),
        ({"map": {**SPEC["map"], "theme": "moon"}}, "levels[0]: map.theme"),
        ({"waves": []}, "levels[0]: waves is empty"),
        ("city", "levels[0] must be an object"),
    ],
)
def test_level_mistakes_are_named(level, says):
    with pytest.raises(web_game.GameSpecError, match=re.escape(says)):
        web_game.validate({**copy.deepcopy(SPEC), "levels": [level]})


def test_each_level_gets_its_own_battlefield(tmp_path, monkeypatch):
    monkeypatch.setattr(web_game, "_run_vite", lambda p: (p / "dist").mkdir())
    monkeypatch.setattr(web_game, "_stock_sounds", lambda table: {})
    monkeypatch.setattr(web_game, "build_td_env", lambda theme, lighting, out: asked.append((theme, lighting, out.name)))
    monkeypatch.setattr(web_game, "build_td_units", lambda names, out: {})
    asked: list = []
    web_game.new_game(tmp_path, "td")
    game = json.loads((tmp_path / "game.json").read_text())
    (tmp_path / "game.json").write_text(json.dumps({**game, "levels": [LEVEL_2]}))
    web_game.build_game(tmp_path)
    assert asked == [("field", "day", "0"), ("city", "night", "1")]


def _waves(n=4):
    game = copy.deepcopy(SPEC)
    game["waves"] = [{"groups": [{"enemy": "soldier", "count": 10, "every": 1.0, "hp": 1.0}], "boss": {"enemy": "walker", "hp": 1.0}} for _ in range(n)]
    game["enemies"]["walker"] = {**game["enemies"]["soldier"], "boss": {}}
    return game


def test_scaling_waves_changes_only_the_waves_named():
    game = _waves()
    out = web_td.scale_waves(game, waves=[2, 3], hp=1.5, count=2, every=0.5, boss=0.8)
    assert out["waves"][0] == game["waves"][0] and out["waves"][3] == game["waves"][3]
    g = out["waves"][1]["groups"][0]
    assert (g["count"], g["every"], g["hp"]) == (20, 0.5, 1.5)
    assert out["waves"][2]["boss"]["hp"] == 0.8
    assert game["waves"][1]["groups"][0]["count"] == 10  # the game it was given is left alone


def test_scaling_a_later_level_and_reaching_a_count():
    game = {**_waves(), "levels": [{"title": "Old Town", "waves": _waves()["waves"]}]}
    out = web_td.scale_waves(game, level=2, waves=[1], at_least=35)
    assert out["levels"][0]["waves"][0]["groups"][0]["count"] == 35
    assert out["waves"][0]["groups"][0]["count"] == 10


@pytest.mark.parametrize(("args", "says"), [({"level": 3}, "level 3"), ({"waves": [9]}, "wave 9"), ({"hp": 0}, "hp")])
def test_scaling_mistakes_are_named(args, says):
    with pytest.raises(web_td.TdSpecError, match=says):
        web_td.scale_waves(_waves(), **args)


def test_the_wave_command_rewrites_game_json_and_keeps_a_backup(tmp_path):
    from click.testing import CliRunner

    from cli.gf import main

    game = _waves()
    (tmp_path / "game.json").write_text(json.dumps(game))
    r = CliRunner().invoke(main, ["td-waves", str(tmp_path), "--waves", "2-3", "--hp", "1.5", "--at-least", "30"])
    assert r.exit_code == 0, r.output
    now = json.loads((tmp_path / "game.json").read_text())
    assert [w["groups"][0]["count"] for w in now["waves"]] == [10, 30, 30, 10]
    assert json.loads((tmp_path / "game.json.bak").read_text()) == game
    assert "wave 2: 30 enemies" in r.output
    bad = CliRunner().invoke(main, ["td-waves", str(tmp_path), "--waves", "9"])
    assert bad.exit_code != 0 and "there is no wave 9" in bad.output


def test_a_picture_of_a_level_and_wave(tmp_path, monkeypatch):
    from click.testing import CliRunner

    from cli.gf import main

    (tmp_path / "game.json").write_text(json.dumps({"kind": "td"}))
    (tmp_path / "src/td").mkdir(parents=True)
    (tmp_path / "src/fps").mkdir(parents=True)
    ran = []

    class Done:
        returncode, stdout, stderr = 0, '{"file": "x.png", "enemies": 12, "errors": []}', ""

    monkeypatch.setattr(web_commands.subprocess, "run", lambda cmd, **k: ran.append(cmd) or Done())
    r = CliRunner().invoke(main, ["web-shot", str(tmp_path), str(tmp_path / "x.png"), "--level", "2", "--wave", "3", "--boss"])
    assert r.exit_code == 0, r.output
    assert Path(ran[0][1]) == tmp_path / "src/td/shot.mjs" and ran[0][4:] == ["2", "3", "boss", "22", "", "0", "1"]
    r = CliRunner().invoke(main, ["web-shot", str(tmp_path), str(tmp_path / "y.png"), "--at", "4,-2", "--near", "15"])
    assert ran[1][4:] == ["1", "1", "4,-2", "15", "", "0", "1"]
    r = CliRunner().invoke(main, ["web-shot", str(tmp_path), str(tmp_path / "z.png"), "--end", "perfect"])
    assert r.exit_code == 0, r.output
    assert ran[2][-3] == "perfect"  # the game ends at once, won without a life lost: the fireworks, then the screen
    CliRunner().invoke(main, ["web-shot", str(tmp_path), str(tmp_path / "t.png"), "--turn", "90"])
    assert ran[3][-2] == "90"
    monkeypatch.setattr(web_commands, "_sheet_of_frames", lambda out, n: ran.append(("sheet", out.name, n)))
    r = CliRunner().invoke(main, ["web-shot", str(tmp_path), str(tmp_path / "f.png"), "--boss", "--frames", "4"])
    assert r.exit_code == 0, r.output
    assert ran[4][-1] == "4" and ran[5] == ("sheet", "f.png", 4)  # 4 pictures 0.2 s apart, then one sheet of them
    r = CliRunner().invoke(main, ["web-shot", str(tmp_path), str(tmp_path / "u.png"), "--unit", "walker", "--near", "9"])
    assert r.exit_code == 0, r.output
    assert ran[6][6:8] == ["unit:walker", "9"]  # that enemy alone, walking, the camera on it
    bad = CliRunner().invoke(main, ["web-shot", str(tmp_path), str(tmp_path / "y.png"), "--at", "east"])
    assert bad.exit_code != 0


def test_scaling_enemies_changes_only_those_named():
    game = _waves()
    out = web_td.scale_enemies(game, names=["soldier"], bounty=0.5, hp=2, speed=0.9)
    s, was = out["enemies"]["soldier"], game["enemies"]["soldier"]
    assert s["hp"] == was["hp"] * 2 and s["speed"] == round(was["speed"] * 0.9, 3)
    assert s["bounty"] == max(1, round(was["bounty"] * 0.5))
    assert out["enemies"]["walker"] == game["enemies"]["walker"]
    with pytest.raises(web_td.TdSpecError, match="no enemy called tank9"):
        web_td.scale_enemies(game, names=["tank9"])


def test_the_enemy_command(tmp_path):
    from click.testing import CliRunner

    from cli.gf import main

    (tmp_path / "game.json").write_text(json.dumps(_waves()))
    r = CliRunner().invoke(main, ["td-enemies", str(tmp_path), "--bounty", "0.5"])
    assert r.exit_code == 0, r.output
    assert "soldier:" in r.output and (tmp_path / "game.json.bak").exists()
