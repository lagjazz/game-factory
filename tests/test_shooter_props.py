"""The shooter's prop models: kits/web/specs/shooter_props.json names a model (or several) per kind of thing;
the build packs those that exist into assets/props and lists them in props.json for the view."""
from __future__ import annotations

import json

from factory.config import REPO_ROOT
from factory.workers import shooter_props

KINDS_IN_VIEW = ("dog", "barrier", "car", "sandbag", "rubble", "wire", "crate", "planter", "monument", "barrel", "tank", "tree", "supply", "case", "scraps", "bricks", "planks", "bag", "bin", "grave", "slab", "altar", "tent", "tower", "humvee", "truck")


def test_the_kit_table_names_only_kinds_the_view_draws():
    table = json.loads((REPO_ROOT / "kits/web/specs/shooter_props.json").read_text(encoding="utf-8"))
    assert set(table) <= set(KINDS_IN_VIEW)
    assert all(isinstance(v, list) and all(r.startswith("lib:") for r in v) for v in table.values())


def test_pack_copies_what_exists_and_says_what_is_missing(tmp_path):
    lib = tmp_path / "lib"
    (lib / "props").mkdir(parents=True)
    (lib / "props/car_1.glb").write_bytes(b"a")
    (lib / "props/car_2.glb").write_bytes(b"b")
    packed = []
    out = tmp_path / "assets/props"
    info = shooter_props.pack({"car": ["lib:props/car_1.glb", "lib:props/car_2.glb"], "barrel": ["lib:props/drum.glb"]}, out,
                              pack=lambda s, d: packed.append(s.name) or d.write_bytes(s.read_bytes()), root=lib)
    assert info["props"] == {"car": ["car_0.glb", "car_1.glb"]}
    assert info["missing"] == ["lib:props/drum.glb"]
    assert json.loads((out / "props.json").read_text())["car"] == ["car_0.glb", "car_1.glb"]
    again = shooter_props.pack({"car": ["lib:props/car_1.glb", "lib:props/car_2.glb"]}, out, pack=lambda s, d: packed.append(s.name), root=lib)
    assert len(packed) == 2 and again["props"]["car"] == ["car_0.glb", "car_1.glb"]  # unchanged files are not packed again


def test_nothing_there_writes_an_empty_table(tmp_path):
    info = shooter_props.pack({"car": ["lib:props/none.glb"]}, tmp_path / "p", pack=None, root=tmp_path)
    assert info["props"] == {} and json.loads((tmp_path / "p/props.json").read_text()) == {}


PORT_KINDS_IN_VIEW = ("container12", "container6", "gantry", "ship_side", "ship_nose", "ship_back", "seawall", "quay_light")


def test_the_port_table_names_only_kinds_the_port_view_draws():
    table = json.loads((REPO_ROOT / "kits/web/specs/port_props.json").read_text(encoding="utf-8"))
    assert set(table) <= set(PORT_KINDS_IN_VIEW)
    assert all(isinstance(v, list) and all(r.startswith("lib:") for r in v) for v in table.values())


def test_port_models_are_packed_only_for_a_game_with_a_port(tmp_path, monkeypatch):
    seen = []
    monkeypatch.setattr(shooter_props, "pack", lambda table, out: seen.append(set(table)) or {"props": {}, "missing": []})
    shooter_props.pack_kit(tmp_path)
    shooter_props.pack_kit(tmp_path, port=True)
    assert "container12" not in seen[0]
    assert {"container12", "barrier"} <= seen[1]
