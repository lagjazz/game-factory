"""gf views: the camera prompts and graph, without ComfyUI."""
from __future__ import annotations

import pytest

from factory.workers import views_worker as vw


def test_a_view_prompt_follows_the_lora_format():
    assert vw.view_prompt("back") == "<sks> back view eye-level shot wide shot"
    assert vw.view_prompt("front_left", "elevated shot", "medium shot") == "<sks> front-left quarter view elevated shot medium shot"


def test_an_unknown_view_is_refused():
    with pytest.raises(ValueError, match="not one of"):
        vw.view_prompt("top")


def test_the_graph_stacks_both_loras_on_the_edit_model():
    g = vw.view_graph("ref.png", "<sks> back view eye-level shot wide shot", "out/x")
    loras = [n["inputs"]["lora_name"] for n in g.values() if n["class_type"] == "LoraLoaderModelOnly"]
    assert loras == [vw.LIGHTNING_LORA, vw.ANGLES_LORA]
    assert g["10"]["inputs"]["prompt"].startswith("<sks> back view")
    assert g["13"]["inputs"]["cfg"] == 1.0


def test_both_conditionings_pin_the_reference_latent():
    g = vw.view_graph("ref.png", "<sks> back view eye-level shot wide shot", "out/x")
    pos, neg = g["13"]["inputs"]["positive"][0], g["13"]["inputs"]["negative"][0]
    for nid in (pos, neg):
        assert g[nid]["class_type"] == "FluxKontextMultiReferenceLatentMethod"
        assert g[nid]["inputs"]["reference_latents_method"] == "index_timestep_zero"
