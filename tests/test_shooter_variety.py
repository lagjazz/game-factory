"""Ashfall's cast (tools/ashfall_variety.py) and the checks on mixes, gear and roles."""
from __future__ import annotations

import copy

import pytest

from factory.pipelines import web_shooter as ws
from tools import ashfall_variety as av

BASE = {
    "kind": "shooter", "title": "T", "map": {"size": [-30, -12, 30, 12], "roads": {"s": [[-40, 0], [20, 0]]}, "cover": []},
    "player": {"at": [-20, 0]}, "exit": [25, 0, 3],
    "units": {"player": {"name": "You", "hp": 100, "speed": 3, "weapon": "carbine"}, "trooper": {"name": "T", "hp": 50, "speed": 3, "weapon": "carbine"},
              "tank": {"name": "Tank", "hp": 500, "speed": 2, "weapon": "carbine", "vehicle": True, "radius": 2, "height": 2.5, "model": "tank"}},
    "weapons": {"carbine": {"name": "C", "damage": 5, "rate": 5, "spread": [1, 2], "range": 20, "speed": 60}},
    "fights": [{"name": "F", "zone": [0, -10, 25, 10], "groups": [{"unit": "trooper", "at": [10, 0]}, {"unit": "tank", "at": [15, 0]}]}],
}


def _says(change) -> str:
    game = copy.deepcopy(BASE)
    change(game)
    with pytest.raises(ws.ShooterSpecError) as err:
        ws.validate(game)
    return str(err.value)


def test_a_plain_game_is_valid():
    ws.validate(copy.deepcopy(BASE))


@pytest.mark.parametrize(("change", "says"), [
    (lambda g: g.update(mix={"trooper": {"wizard": 1}}), "wizard"),
    (lambda g: g.update(loot={"cake": 1}), "cake"),
    (lambda g: g.update(drums=99), "drums"),
    (lambda g: g.update(arsenal={"carbine": {"spoon": 1}}), "spoon"),
    (lambda g: g["units"]["trooper"].update(role="poet"), "poet"),
])
def test_mistakes_are_named(change, says):
    assert says in _says(change)


def test_every_level_draws_only_known_men_and_guns_and_ends_with_its_boss():
    units = {"trooper", "tank", "heavy", *av.KINDS, *av.BOSSES}
    for plan in av.LEVELS:
        for pool in plan["mix"].values():
            assert set(pool) <= units
        assert plan["boss"] is None or plan["boss"] in av.BOSSES
    guns = {"shotgun", "sniper", *av.FINDS}
    assert all(set(pool) <= guns for pool in av.ARSENAL.values())
    assert {plan["boss"] for plan in av.LEVELS} >= set(av.BOSSES), "each boss is met somewhere in the campaign"


def test_the_boss_takes_the_tanks_place_once_however_often_it_is_run():
    level = av.cast_boss(copy.deepcopy(BASE), "boss_exo")
    again = av.cast_boss(level, "boss_siege")
    assert [g["unit"] for g in again["fights"][-1]["groups"]] == ["trooper", "boss_siege"]
    assert av.cast_boss(copy.deepcopy(BASE), None) == BASE
