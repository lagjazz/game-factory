"""Tower defence games: spec mistakes are named, and the build needs no characters."""
from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from cli import web_commands
from factory.pipelines import web_game, web_td

SPEC = json.loads((web_game.KIT / "specs/td.json").read_text(encoding="utf-8"))


def test_the_example_is_valid():
    web_game.validate(SPEC)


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
        ("lighting", "noon", "day, dusk, night"),
        ("map.size", [5, 0, -5, 9], "x0 < x1"),
        ("map.roads", {}, "at least one road"),
        ("map.roads.main", [[0, 0]], "map.roads.main"),
        ("map.roads.main", [[0, 0], [0, 0]], "same point twice"),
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
    for name in web_td.TOWER_MODELS + web_td.ENEMY_MODELS:
        assert f"  {name}: () => [" in code


def test_build_needs_no_character_and_no_scene(tmp_path, monkeypatch):
    monkeypatch.setattr(web_game, "_run_vite", lambda p: (p / "dist").mkdir())
    monkeypatch.setattr(web_game, "_stock_sounds", lambda table: {})
    monkeypatch.setattr(web_game, "build_td_env", lambda theme, lighting, out: asked.append((theme, lighting)))
    asked: list = []
    for name in ("build_env", "bake_character"):
        monkeypatch.setattr(web_game, name, lambda *a: pytest.fail("not for tower defence"))
    web_game.new_game(tmp_path, "td")
    report = web_game.build_game(tmp_path)
    assert report["kind"] == "td" and asked == [("field", "day")]
    assert json.loads((tmp_path / "public/assets/game.json").read_text())["towers"]["mg"]
    assert (tmp_path / "src/td/sim.js").exists()


@pytest.mark.parametrize(("kind", "script"), [("td", "src/td/check.mjs"), ("3d", "src/check.mjs")])
def test_each_kind_has_its_own_gate(tmp_path, monkeypatch, kind, script):
    (tmp_path / "game.json").write_text(json.dumps({"kind": kind}))
    (tmp_path / "src/td").mkdir(parents=True)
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
