"""gf tree: a tree grown in Blender from parameters (factory/workers/tree_blender.py)."""
from __future__ import annotations

import json

import pytest

from factory.workers import tree_worker


def test_grow_passes_params_and_reads_the_stats(tmp_path):
    seen = {}

    def blender(src, args, timeout):
        seen["params"] = json.loads(open(args[0], encoding="utf-8").read())
        seen["args"] = args[1:]
        (tmp_path / "t.glb").write_bytes(b"glb")
        return 'noise\nTREE {"height": 7.4, "width": 6.8, "cards": 6000, "bark_faces": 19000}\n'

    stats = tree_worker.grow({"density": 0.9}, 3, tmp_path / "t.glb", blender=blender)
    assert seen["params"]["density"] == 0.9 and seen["args"][:2] == ["3", str(tmp_path / "t.glb")]
    assert stats["height"] == 7.4


def test_a_preset_is_lush_and_can_be_changed():
    p = tree_worker.params("street", {"height_m": 9})
    assert p["density"] >= 0.85 and p["height_m"] == 9


def test_unknown_names_are_refused():
    with pytest.raises(ValueError, match="no parameter leafs"):
        tree_worker.params("street", {"leafs": 1})
    with pytest.raises(ValueError, match="no preset jungle"):
        tree_worker.params("jungle", {})


def test_blender_without_a_tree_is_an_error(tmp_path):
    with pytest.raises(RuntimeError, match="no tree"):
        tree_worker.grow({}, 1, tmp_path / "t.glb", blender=lambda *a, **k: "nothing")
