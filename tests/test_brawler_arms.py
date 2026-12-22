"""Street weapons in a brawler's game.json (factory/pipelines/brawler_arms.py)."""
import re
from pathlib import Path

import pytest

from factory.pipelines import brawler_arms as ba

GOOD = {"arena": {"arms": {"spots": [[1, 2], [5, 0]], "kinds": ["pole", "bench"], "chance": 0.5}}, "fighters": {"a": {}, "b": {"arm": "spear"}}}


def test_a_street_with_things_to_swing_passes():
    assert ba.arms_problems(GOOD) == []
    assert ba.arms_problems({"arena": {}, "fighters": {"a": {}}}) == []


@pytest.mark.parametrize("arms, words", [
    ({"spots": [[1]], "kinds": ["pole"]}, "spots"),
    ({"spots": [], "kinds": []}, "kinds"),
    ({"spots": [], "kinds": ["laser"]}, "kinds"),
    ({"spots": [], "kinds": ["pole"], "chance": 4}, "chance"),
    ("pole", "arena.arms is"),
])
def test_what_is_wrong_is_said(arms, words):
    assert any(words in w for w in ba.arms_problems({"arena": {"arms": arms}, "fighters": {}}))


def test_a_fighter_s_own_weapon_must_be_known():
    assert any("fighters.a.arm" in w for w in ba.arms_problems({"arena": {}, "fighters": {"a": {"arm": "axe"}}}))


def test_stilts_are_of_a_height_one_can_walk_on():
    assert ba.arms_problems({"arena": {}, "fighters": {"a": {"stilts": 0.85}}}) == []
    assert any("stilts" in w for w in ba.arms_problems({"arena": {}, "fighters": {"a": {"stilts": 3}}}))


def test_the_kinds_are_those_of_the_runtime():
    js = (Path(__file__).parents[1] / "kits/web/brawler/arms.js").read_text(encoding="utf-8")
    table = js[js.index("export const ARMS = {") : js.index("};", js.index("export const ARMS = {"))]
    assert tuple(re.findall(r"^  (\w+): \{", table, re.MULTILINE)) == ba.KINDS


def test_only_the_kinds_in_use_are_packed(tmp_path, monkeypatch):
    monkeypatch.setattr(ba, "resolve", lambda ref, project: tmp_path / ref.rsplit("/", 1)[-1])
    monkeypatch.setattr(ba, "_web_glb", lambda src, dst: dst.write_text(src.name))
    urls = ba.pack_arms(GOOD, tmp_path / "arms")
    assert sorted(urls) == ["bench", "pole", "spear"]
    assert (tmp_path / "arms" / "spear.glb").read_text() == "arm_spear.glb"
