"""Bridges and water of a brawler's chapter: game.json is checked before it is built."""
import numpy as np
import pytest

from factory.pipelines.brawler_water import water_problems
from factory.workers import fight_sfx

LEVEL = {"bridges": [{"at": [20, 0], "half": 6.5, "width": 6.2, "rise": 1.8}], "water": [{"rect": [0, 3, 60, 11], "z": -1.1}]}
ARENA = {"props": [{"float": True}, {}], "river": {"x": [0, 60], "y": [4, 10], "n": 12}}


def test_a_lane_by_a_canal_passes():
    assert water_problems(LEVEL, ARENA) == []


def test_several_rivers_pass():
    assert water_problems(LEVEL, {"river": [{"x": [0, 9], "y": [4, 9]}, {"x": [20, 60], "y": [4, 9], "n": 5}]}) == []


def test_a_chapter_without_water_passes():
    assert water_problems({}, {"props": [{}]}) == []


@pytest.mark.parametrize("level, arena, words", [
    ({"bridges": [{"half": 6, "width": 6, "rise": 1}]}, {}, "needs at"),
    ({"bridges": [{"at": [0, 0], "half": 6, "width": 6, "rise": 9}]}, {}, "rise"),
    ({"bridges": {}}, {}, "lists bridges"),
    ({"water": [{"rect": [5, 0, 1, 3], "z": -1}]}, {}, "x0 < x1"),
    ({"water": [{"rect": [0, 0, 1, 3], "z": 1}]}, {}, "surface"),
    ({"water": [{"rect": [0, 0, 1, 3], "z": -1}, {"rect": [4, 0, 5, 3], "z": -2}]}, {}, "same for all"),
    ({"margin": 200}, {}, "margin"),
    ({}, {"hours": [{"x": 0, "look": "teatime"}]}, "hours"),
    ({}, {"hours": [{"x": 9, "look": "mist"}, {"x": 2, "look": "dusk"}]}, "hours"),
    ({"water": "wet"}, {}, "lists stretches"),
    ({}, {"river": {"x": [0, 1], "y": [0, 1]}}, "needs level.water"),
    (LEVEL, {"river": {"x": 3, "y": [0, 1]}}, "arena.river is"),
    (LEVEL, {"river": {"x": [0, 1], "y": [0, 1], "n": 900}}, "lanterns"),
    (LEVEL, {"props": [{"float": "yes"}]}, "float"),
    (LEVEL, {"props": [{"merge": True, "break": {}}]}, "merged"),
])
def test_what_is_wrong_is_said(level, arena, words):
    assert any(words in w for w in water_problems(level, arena))


def test_a_splash_is_two_takes_that_die_away(tmp_path, monkeypatch):
    noise = np.random.default_rng(1).normal(0, 0.2, fight_sfx.SR * 2)
    monkeypatch.setattr(fight_sfx, "one", lambda words: words)
    monkeypatch.setattr(fight_sfx, "read", lambda src: noise)
    made = fight_sfx.splashes(tmp_path)["water_splash"]
    assert len(made) == 2
    x = fight_sfx.sf.read(made[0])[0]
    assert 0.8 < np.abs(x).max() <= 0.9
    assert np.abs(x[-50:]).max() < 0.02


def test_the_hours_are_lights_the_runtime_knows():
    import re
    from pathlib import Path

    from factory.pipelines.brawler_water import HOURS

    js = (Path(__file__).parents[1] / "kits/web/brawler/looks.js").read_text(encoding="utf-8")
    assert all(re.search(rf"^  {h}: {{.*\bsun: 0x", js, re.M) for h in HOURS)


def test_a_gong_blooms_and_rings_long():
    x = fight_sfx.gong(seconds=3)
    assert 0.8 < np.abs(x).max() <= 0.9
    late = np.sqrt((x[fight_sfx.SR : 2 * fight_sfx.SR] ** 2).mean())
    assert late > 0.02
    assert np.abs(x[-20:]).max() < 0.01
