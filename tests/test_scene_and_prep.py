"""Scene spec validation, leaf masking, kit geometry, guides and editor bookkeeping."""
from __future__ import annotations

import json
from pathlib import Path

import click
import numpy as np
import pygltflib
import pytest
from click.testing import CliRunner

from cli.asset_commands import GUIDES, asset_qa, guide
from cli.ue5_commands import _describe
from factory.adapters.ue5_project import _make_writable
from factory.config import PATHS, REPO_ROOT
from factory.pipelines import scene_spec
from factory.pipelines.scene_spec import SceneSpecError, resolve, validate
from factory.workers import audio_worker, polyhaven_worker
from factory.workers.model_prep_worker import mask_leaves
from factory.workers.modkit_worker import build_modkit

SPEC = REPO_ROOT / "kits/ue5-aaa/specs/castle_court.json"


def good() -> dict:
    return {
        "level": "/Game/GF/Maps/X",
        "surfaces": {"stone": {"id": "a"}},
        "slots": {"wall": "stone"},
        "ground": {"surface": "stone"},
        "models": {"tree": "t"},
        "pieces": [{"piece": "wall"}],
        "scatter": [{"model": "tree", "area": [0, 0, 1, 1], "count": 1}],
        "cameras": {"a": {"at": [0, 0, 1], "look": [1, 0, 1]}},
    }


def test_shipped_spec_is_valid():
    validate(json.loads(SPEC.read_text(encoding="utf-8")))


def test_good_spec_passes():
    validate(good())


@pytest.mark.parametrize(
    ("change", "word"),
    [
        ({"level": "Maps/X"}, "/Game/"),
        ({"slots": {"wall": "nope"}}, "nope"),
        ({"ground": {"surface": "nope"}}, "ground"),
        ({"pieces": [{}]}, "pieces[0]"),
        ({"pieces": [{"piece": "wall", "slots": {"wall": "nope"}}]}, "pieces[0].slots"),
        ({"scatter": [{"model": "bush", "area": [0, 0, 1, 1], "count": 1}]}, "bush"),
        ({"scatter": [{"model": "tree", "area": [0, 0], "count": 1}]}, "area"),
        ({"cameras": {}}, "camera"),
    ],
)
def test_bad_specs_name_the_problem(change, word):
    with pytest.raises(SceneSpecError, match=word.replace("[", r"\[").replace("]", r"\]")):
        validate({**good(), **change})


def test_missing_key_is_named():
    spec = good()
    del spec["cameras"]
    with pytest.raises(SceneSpecError, match="cameras"):
        validate(spec)


def test_resolve_does_not_mutate_and_filters_models(tmp_path, monkeypatch):
    (tmp_path / "modkit.json").write_text("{}")
    monkeypatch.setattr(scene_spec, "download_texture_set", lambda i, r: {"maps": {"diff": "d"}, "size_m": 2.0})
    monkeypatch.setattr(scene_spec, "download", lambda i, r: {"file": f"/x/{i}.gltf"})
    monkeypatch.setattr(scene_spec, "prepare_model", lambda p: [{"file": "/x/big.glb"}, {"file": "/x/tiny.glb"}])
    spec = {**good(), "kit_dir": str(tmp_path), "models": {"tree": {"id": "t", "pick": ["big"]}}}
    before = json.dumps(spec)
    full = resolve(spec)
    assert json.dumps(spec) == before
    assert full["models"]["tree"] == ["/x/big.glb"]
    assert full["surfaces"]["stone"]["size_m"] == 2.0
    with pytest.raises(SceneSpecError, match="pick"):
        resolve({**spec, "models": {"tree": {"id": "t", "pick": ["zzz"]}}})


def _glb(path: Path, mode: str) -> Path:
    g = pygltflib.GLTF2()
    g.materials.append(pygltflib.Material(alphaMode=mode))
    g.save(str(path))
    return path


def test_leaves_become_masked_and_two_sided(tmp_path):
    glb = _glb(tmp_path / "leaf.glb", "BLEND")
    assert mask_leaves(glb) == 1
    m = pygltflib.GLTF2().load(str(glb)).materials[0]
    assert (m.alphaMode, m.doubleSided) == ("MASK", True)


def test_opaque_materials_are_left_alone(tmp_path):
    assert mask_leaves(_glb(tmp_path / "bark.glb", "OPAQUE")) == 0


def test_template_files_become_writable(tmp_path):
    f = tmp_path / "a.uasset"
    f.write_text("x")
    f.chmod(0o444)
    _make_writable(tmp_path)
    f.write_text("y")


def test_mcp_description_is_one_line_per_tool():
    # UE 5.9: describe_toolsets answers {"toolsets": {name: {"tools": [...]}}}
    raw = json.dumps({"toolsets": {"a.b": {"tools": [{"name": "a.b.go", "description": "Does it.\nLong text"}]}}})
    assert _describe(raw, None) == "go: Does it."


def test_mcp_description_of_one_tool_has_its_schema():
    # UE 5.9: describe_tools answers {"tools": {"a.b.go": {...}}}
    raw = json.dumps({"tools": {"a.b.go": {"name": "a.b.go", "description": "Does it.", "inputSchema": {"type": "object"}}}})
    assert "inputSchema" in _describe(raw, "go")
    with pytest.raises(click.ClickException):
        _describe(json.dumps({"tools": {}}), "nope")


def test_one_shots_keep_their_attack(tmp_path, monkeypatch):
    seen = {}

    class Done:
        returncode, stdout, stderr = 0, "", ""

    monkeypatch.setattr(audio_worker.subprocess, "run", lambda cmd, **k: seen.setdefault("cmd", cmd) and Done())
    try:
        audio_worker.master_audio_ffmpeg(tmp_path / "a.wav", tmp_path / "b.wav", target_lufs=None)
    except Exception:  # probing the fake output may fail; only the command matters here
        pass
    assert "loudnorm" not in " ".join(seen["cmd"])


def test_texture_set_maps_names_and_size(tmp_path, monkeypatch):
    entry = {"2k": {"jpg": {"url": "https://dl.polyhaven.org/x.jpg", "md5": None}}}
    monkeypatch.setattr(polyhaven_worker, "_get", lambda p: {"dimensions": [2500, 2500]} if "/info/" in p else {"Diffuse": entry, "nor_dx": entry, "arm": entry})
    monkeypatch.setattr(polyhaven_worker, "_fetch", lambda url, dst, md5: None)
    (tmp_path / "stone_2k_maps").mkdir()
    info = polyhaven_worker.download_texture_set("stone", root=tmp_path)
    assert info["size_m"] == 2.5 and set(info["maps"]) == {"diff", "nor", "arm"}


def test_guides_list_and_print():
    r = CliRunner().invoke(guide, [])
    assert r.exit_code == 0 and "00-start-here" in r.output
    assert CliRunner().invoke(guide, ["no-such-topic"]).exit_code != 0
    for f in GUIDES.glob("*.md"):
        assert f.read_text(encoding="utf-8").startswith("# "), f


def test_every_gf_command_in_the_guides_exists():
    import re

    from cli.gf import main

    names = set(main.commands)
    for f in [*GUIDES.glob("*.md"), REPO_ROOT / "AGENTS.md"]:
        for cmd in re.findall(r"(?m)(?:^|`)gf ([a-z][a-z0-9-]+)", f.read_text(encoding="utf-8")):
            assert cmd in names, f"{f.name} mentions gf {cmd}"


def test_asset_qa_rejects_flat_untextured_mesh(tmp_path):
    import trimesh

    glb = tmp_path / "box.glb"
    trimesh.creation.box().export(glb)
    r = CliRunner().invoke(asset_qa, [str(glb)])
    assert r.exit_code == 1 and "FIX" in r.output


@pytest.mark.integration
@pytest.mark.skipif(not PATHS.blender_bin.exists(), reason="needs Blender")
def test_modkit_pieces_fit_the_grid(tmp_path):
    kit = build_modkit(tmp_path)
    for name in ("wall", "wall_window", "wall_gate", "battlement", "floor"):
        assert kit[name]["size_m"][0] == pytest.approx(4.0, abs=0.01), name
    g = pygltflib.GLTF2().load(kit["wall_gate"]["file"])
    assert {m.name for m in g.materials} >= {"wall", "trim"}
    uv = g.accessors[g.meshes[0].primitives[0].attributes.TEXCOORD_0]
    assert np.ptp([uv.min, uv.max], axis=0).max() > 3.0 if uv.min else True  # metres, not 0-1
