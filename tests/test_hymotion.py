"""gf motion --generator hymotion: the ComfyUI graph and what it refuses."""
from pathlib import Path

import pytest

from factory.workers import hymotion_worker as hy


def test_graph_runs_prompt_through_network_to_an_fbx():
    g = hy.hymotion_graph("A person swings a sword overhead.", 3.5, 7, 2, "gf_motion/abc")
    by_type = {n["class_type"]: n["inputs"] for n in g.values()}
    assert by_type["HYMotionEncodeText"]["text"] == "A person swings a sword overhead."
    gen = by_type["HYMotionGenerate"]
    assert (gen["duration"], gen["seed"], gen["num_samples"]) == (3.5, 7, 2)
    assert by_type["HYMotionLoadNetwork"]["model_name"] == "HY-Motion-1.0"
    assert by_type["HYMotionLoadLLM"]["quantization"] == "bnb-4bit"  # 8B text encoder in ~5 GB
    out = by_type["HYMotionExportFBX"]
    assert out["output_dir"] == "gf_motion/abc"
    assert out["custom_fbx_path"] == ""  # its own skeleton: hymotion_blender.py makes it Mixamo


@pytest.mark.parametrize(
    ("prompt", "seconds", "samples", "says"),
    [
        ("", 3, 1, "empty"),
        ("一个人挥剑", 3, 1, "English"),
        (" ".join(["word"] * 70), 3, 1, "60 words"),
        ("A person waves.", 20, 1, "seconds"),
        ("A person waves.", 3, 9, "samples"),
    ],
)
def test_refuses_what_the_model_cannot_do(tmp_path: Path, prompt, seconds, samples, says):
    with pytest.raises(ValueError, match=says):
        hy.check_request(prompt, seconds, samples)


def test_accepts_a_plain_request():
    hy.check_request("A person ducks behind a low wall, then peeks over it.", 4, 3)


def test_every_smplh_joint_has_its_mixamo_name():
    from factory.workers.smplh_mixamo import mixamo, table

    assert mixamo("Pelvis") == "Hips"
    assert mixamo("Spine3") == "Spine2"
    assert mixamo("L_Hip") == "LeftUpLeg"
    assert mixamo("R_Ankle") == "RightFoot"
    assert mixamo("L_Foot") == "LeftToeBase"
    assert mixamo("R_Collar") == "RightShoulder"
    assert mixamo("L_Wrist") == "LeftHand"
    assert mixamo("R_Thumb3") == "RightHandThumb3"
    assert mixamo("L_Pinky1") == "LeftHandPinky1"
    assert mixamo("Jaw") is None
    t = table()
    assert len(t) == 52  # what HY-Motion writes: 22 body joints and 30 finger joints
    assert len(set(t.values())) == 52
