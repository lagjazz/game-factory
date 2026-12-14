"""gen3d's ComfyUI-Trellis2 routes build the right graph, without ComfyUI or a GPU."""
from __future__ import annotations

import pytest

from factory.workers import generate_worker as gw


@pytest.mark.parametrize(("gen", "model", "cascade"), [
    ("trellis2_1024", "microsoft/TRELLIS.2-4B", "1024_cascade"),
    ("pixal3d_1024", "TencentARC/Pixal3D", "1024_cascade"),
    ("pixal3d_1536", "TencentARC/Pixal3D", "1536_cascade"),
])
def test_a_route_loads_its_model_and_cascade(tmp_path, monkeypatch, gen, model, cascade):
    seen = {}
    out = tmp_path / "comfy_out"
    out.mkdir()
    monkeypatch.setattr(gw, "COMFY_OUTPUT_DIR", out)
    monkeypatch.setattr(gw.comfy, "upload_image", lambda path, name: name)

    def run(graph, timeout, label):
        seen.update(graph=graph, label=label)
        (out / "gf_gen").mkdir(exist_ok=True)
        (out / f"{graph['6']['inputs']['filename_prefix']}_00001_.glb").write_bytes(b"glTF")

    monkeypatch.setattr(gw.comfy, "run", run)
    ref = tmp_path / "ref.png"
    ref.write_bytes(b"png")
    info = gw._run_trellis2_1024(ref, tmp_path / "out.glb", tmp_path / "work", generator=gen)
    assert seen["graph"]["3"]["inputs"]["modelname"] == model
    assert seen["graph"]["4"]["inputs"]["pipeline_type"] == cascade
    assert seen["graph"]["5"]["inputs"]["resolution"] == int(cascade.split("_")[0])
    assert info["generator"] == gen == seen["label"]
    assert (tmp_path / "out.glb").read_bytes() == b"glTF"
