import numpy as np
import pytest
import trimesh
from PIL import Image

from factory.qa.gate_asset_quality import count_islands, evaluate_asset_quality, uv_coverage


def checks(report):
    return {c["name"]: c["passed"] for c in report["checks"]}


def grid(n=40):
    """Bumpy welded grid with one UV island filling the atlas."""
    x, y = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, n), indexing="ij")
    v = np.c_[x.ravel(), y.ravel(), 0.1 * np.sin(9 * x.ravel()) * np.cos(7 * y.ravel())]
    i = np.arange(n * n).reshape(n, n)
    f = np.r_[
        np.c_[i[:-1, :-1].ravel(), i[1:, :-1].ravel(), i[1:, 1:].ravel()],
        np.c_[i[:-1, :-1].ravel(), i[1:, 1:].ravel(), i[:-1, 1:].ravel()],
    ]
    return v, f, np.c_[x.ravel(), y.ravel()]


def write(path, v, f, uv, *, normal_map=True, metallic=0.0, size=1024, normals=None):
    mat = trimesh.visual.material.PBRMaterial(
        baseColorTexture=Image.new("RGB", (size, size), (120, 110, 100)),
        normalTexture=Image.new("RGB", (size, size), (128, 128, 255)) if normal_map else None,
        metallicFactor=metallic,
        roughnessFactor=0.8,
    )
    m = trimesh.Trimesh(v, f, process=False, visual=trimesh.visual.TextureVisuals(uv=uv, material=mat))
    if normals is not None:
        m.vertex_normals = normals
    m.export(str(path), include_normals=True)
    return path


def explode(v, f, uv):
    return v[f].reshape(-1, 3), np.arange(f.size).reshape(-1, 3), uv[f].reshape(-1, 2)


def test_good_asset_passes(tmp_path):
    report = evaluate_asset_quality(write(tmp_path / "ok.glb", *grid()))
    assert report["passed"], [c for c in report["checks"] if not c["passed"]]


def test_one_island_per_triangle_fails(tmp_path):
    v, f, uv = explode(*grid())
    got = checks(evaluate_asset_quality(write(tmp_path / "x.glb", v, f, uv)))
    assert got["uv_islands"] is False


def test_crushed_atlas_fails(tmp_path):
    v, f, uv = grid()
    got = checks(evaluate_asset_quality(write(tmp_path / "x.glb", v, f, uv * 0.05)))
    assert got["uv_coverage"] is False


def test_flat_shading_fails(tmp_path):
    v, f, uv = explode(*grid())
    n = np.cross(v[1::3] - v[0::3], v[2::3] - v[0::3])
    n = np.repeat(n / np.linalg.norm(n, axis=1)[:, None], 3, axis=0)
    got = checks(evaluate_asset_quality(write(tmp_path / "x.glb", v, f, uv, normals=n)))
    assert got["smooth_shading"] is False


def test_missing_normal_map_fails(tmp_path):
    got = checks(evaluate_asset_quality(write(tmp_path / "x.glb", *grid(), normal_map=False)))
    assert got["mat0_normal_map"] is False


@pytest.mark.parametrize("flag,expected", [(False, False), (True, None)])
def test_metal_rock_fails_unless_declared(tmp_path, flag, expected):
    got = checks(evaluate_asset_quality(write(tmp_path / "x.glb", *grid(), metallic=1.0), metallic=flag))
    assert got.get("mat0_not_metal") is expected


def test_low_resolution_texture_fails(tmp_path):
    got = checks(evaluate_asset_quality(write(tmp_path / "x.glb", *grid(), size=256)))
    assert got["mat0_tex_size"] is False


def test_islands_and_coverage_primitives():
    assert count_islands(np.array([[0, 1, 2], [2, 1, 3]]), 4) == 1
    assert count_islands(np.array([[0, 1, 2], [3, 4, 5]]), 6) == 2
    uv = np.array([[0, 0], [1, 0], [0, 1]], float)
    assert uv_coverage(uv, np.array([[0, 1, 2]])) == pytest.approx(0.5, abs=0.01)
    # A triangle drawn twice covers the same area once.
    assert uv_coverage(uv, np.array([[0, 1, 2], [0, 1, 2]])) == pytest.approx(0.5, abs=0.01)
