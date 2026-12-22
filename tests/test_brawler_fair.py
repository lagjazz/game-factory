"""Masks, the lion, the dragon and the hung lanterns in a brawler's game.json."""
import pytest

from factory.pipelines import brawler_fair as bf

GAME = {"fighters": {"nuo": {"wear": "mask_red"}, "lion": {"wear": "lion"}, "her": {"phases": [{"below": 0.6, "hazard": {"kind": "dragon"}}]}},
        "arena": {"dragon": {"home": [330, 10, 3.4], "from": 300}, "alive": [{"kind": "hung", "model": "lt_fish_carp", "at": [1, 2, 3]}, {"kind": "cat"}]}}


def test_the_fair_passes():
    assert bf.fair_problems(GAME) == []
    assert bf.fair_problems({"fighters": {}, "arena": {}}) == []


@pytest.mark.parametrize("change, words", [
    ({"fighters": {"a": {"wear": "hat"}}}, "wear"),
    ({"arena": {**GAME["arena"], "dragon": {"home": 3}}}, "arena.dragon"),
    ({"arena": {"alive": []}}, "calls the dragon"),
    ({"arena": {**GAME["arena"], "alive": [{"kind": "hung"}]}}, "needs model"),
])
def test_mistakes_are_named(change, words):
    assert any(words in w for w in bf.fair_problems({**GAME, **change}))


def test_each_model_is_packed_once(tmp_path, monkeypatch):
    monkeypatch.setattr(bf, "resolve", lambda ref, dst: ref)
    monkeypatch.setattr(bf, "_web_glb", lambda src, dst: dst.write_text(str(src)))
    out = bf.pack_fair(GAME, tmp_path)
    assert out["wear"] == {"lion": "./assets/wear/lion.glb", "mask_red": "./assets/wear/mask_red.glb"}
    assert out["dragon"]["from"] == 300
    assert (tmp_path / "hung" / "lt_fish_carp.glb").exists()
