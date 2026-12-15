"""gf prop-prep: a generated model (100k+ triangles, 30 MB) -> a game prop of a few thousand, textures 1024 webp."""
from __future__ import annotations

import json
import struct

import pytest

from factory.workers import prop_prep


def _glb(path, triangles):
    doc = {"asset": {"version": "2.0"}, "accessors": [{"count": triangles * 3, "componentType": 5125, "type": "SCALAR"}],
           "meshes": [{"primitives": [{"indices": 0, "attributes": {}}]}]}
    body = json.dumps(doc).encode()
    body += b" " * (-len(body) % 4)
    path.write_bytes(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(body)) + struct.pack("<II", len(body), 0x4E4F534A) + body)


def test_triangles_are_counted_from_the_glb(tmp_path):
    _glb(tmp_path / "a.glb", 120000)
    assert prop_prep.triangles(tmp_path / "a.glb") == 120000


def test_the_ratio_aims_at_the_wanted_triangles(tmp_path):
    _glb(tmp_path / "a.glb", 120000)
    seen = []
    prop_prep.prep(tmp_path / "a.glb", tmp_path / "b.glb", 6000, run=lambda cmd: seen.append(cmd) or _glb(tmp_path / "b.glb", 6100))
    cmd = seen[0]
    assert cmd[cmd.index("--simplify-ratio") + 1] == "0.05"


def test_a_small_model_is_not_simplified(tmp_path):
    _glb(tmp_path / "a.glb", 3000)
    seen = []
    prop_prep.prep(tmp_path / "a.glb", tmp_path / "b.glb", 6000, run=lambda cmd: seen.append(cmd) or _glb(tmp_path / "b.glb", 3000))
    assert seen[0][seen[0].index("--simplify") + 1] == "false"


def test_not_a_glb_is_refused(tmp_path):
    (tmp_path / "a.glb").write_bytes(b"nope")
    with pytest.raises(ValueError, match="not a GLB"):
        prop_prep.triangles(tmp_path / "a.glb")
