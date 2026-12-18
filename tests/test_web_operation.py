"""The shooter's operation mode (game.json "operation"): war map nodes, briefs and rewards are checked before a
build, and each mistake is named so it can be fixed."""
from __future__ import annotations

import copy
import json

import pytest

from factory.config import REPO_ROOT
from factory.pipelines import web_shooter

EXAMPLE = json.loads((REPO_ROOT / "kits/web/specs/shooter.json").read_text(encoding="utf-8"))
OPERATION = json.loads((REPO_ROOT / "kits/web/specs/operation.json").read_text(encoding="utf-8"))


def _game() -> dict:
    game = copy.deepcopy(EXAMPLE)
    game["operation"] = copy.deepcopy(OPERATION)
    game["levels"] = [{"lighting": "night"}]  # the night nodes need a level whose ground is baked at night
    return game


def _bad(change, words: str) -> None:
    game = _game()
    change(game)
    with pytest.raises(web_shooter.ShooterSpecError, match=words):
        web_shooter.validate(game)


def test_example_operation_is_valid():
    web_shooter.validate(_game())


def test_operation_is_not_a_level_key():
    assert "operation" not in web_shooter.LEVEL


def test_node_ids_are_unique():
    _bad(lambda g: g["operation"]["nodes"].append(copy.deepcopy(g["operation"]["nodes"][0])), "twice")


def test_links_name_nodes():
    _bad(lambda g: g["operation"]["nodes"][0]["links"].append("nowhere"), "nowhere")


def test_links_go_both_ways():
    _bad(lambda g: g["operation"]["nodes"][0]["links"].remove("mill"), "both ways")


def test_brief_must_exist():
    _bad(lambda g: g["operation"]["nodes"][0].update(brief="moon"), "moon")


def test_one_start_one_final():
    _bad(lambda g: [n.pop("start", None) for n in g["operation"]["nodes"]], "start")
    _bad(lambda g: [n.pop("final", None) for n in g["operation"]["nodes"]], "final")


def test_reward_gun_must_exist():
    _bad(lambda g: g["operation"]["nodes"][0].update(reward={"weapon": "raygun"}), "raygun")


def test_threat_is_one_to_three():
    _bad(lambda g: g["operation"]["nodes"][0].update(threat=7), "threat")


def test_map_position_is_on_the_map():
    _bad(lambda g: g["operation"]["nodes"][0].update(at=[140, 20]), "at")


def test_a_night_node_needs_a_night_level():
    def change(g):
        g.pop("levels")
    _bad(change, "night")


def test_brief_fights_name_units():
    _bad(lambda g: g["operation"]["briefs"]["outskirts"]["rows"][0][1]["fight"].update(dragon=1), "dragon")


def test_brief_cell_types():
    _bad(lambda g: g["operation"]["briefs"]["outskirts"]["rows"][0][0].update(type="moat"), "moat")


def test_armory_guns_must_exist():
    _bad(lambda g: g["operation"].update(armory=["rifle", "laser"]), "laser")


def test_final_needs_cannot_exceed_its_links():
    _bad(lambda g: g["operation"]["nodes"][-1].update(needs=5), "needs")
