"""hunyuan_mv: view handling and graphs, without ComfyUI."""
from __future__ import annotations

import pytest
from PIL import Image

from factory.workers import hunyuan_mv as hm


def test_square_keeps_the_whole_picture_centred(tmp_path):
    src = tmp_path / "wide.png"
    Image.new("RGB", (200, 100), (128, 128, 128)).save(src)
    out = Image.open(hm.square(src, tmp_path / "sq.png", 50))
    assert out.size == (50, 50)
    assert out.getpixel((25, 25)) == (128, 128, 128)


def test_missing_views_are_named(tmp_path):
    (tmp_path / "front.png").write_bytes(b"x")
    with pytest.raises(FileNotFoundError, match="left.png, back.png, right.png"):
        hm.views_in(tmp_path)


def _links_resolve(g):
    for node in g.values():
        for v in node["inputs"].values():
            if isinstance(v, list):
                assert v[0] in g, v


def test_the_shape_graph_feeds_every_view_cut_out():
    names = {v: f"{v}.png" for v in hm.VIEWS}
    g = hm.shape_graph(names, "out/x")
    _links_resolve(g)
    mv = g["60"]["inputs"]
    for v in hm.VIEWS:
        assert g[mv[v][0]]["class_type"] == "JoinImageWithAlpha"
    assert g["1"]["inputs"]["model"] == hm.MV_MODEL


def test_the_texture_graph_batches_four_views():
    g = hm.texture_graph("/m.glb", {v: f"{v}.png" for v in hm.VIEWS}, "out/x")
    _links_resolve(g)
    assert g["11"]["inputs"]["max_views"] == 4
    assert g["10"]["inputs"]["glb_path"] == "/m.glb"


def test_fine_shapes_decode_near_the_surface_only():
    names = {v: f"{v}.png" for v in hm.VIEWS}
    assert hm.shape_graph(names, "x", octree=1024)["61"]["inputs"]["enable_flash_vdm"] is True
    assert hm.shape_graph(names, "x", octree=512)["61"]["inputs"]["enable_flash_vdm"] is False
