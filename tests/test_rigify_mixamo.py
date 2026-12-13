import pytest

from factory.workers.rigify_names import MIXAMO_PARENT, chains, mixamo_for


@pytest.mark.parametrize(
    ("rigify", "mixamo"),
    [
        ("DEF-spine", "Hips"),
        ("DEF-spine.003", "Spine2"),
        ("DEF-spine.005", "Neck"),
        ("DEF-spine.006", "Head"),
        ("DEF-upper_arm.L", "LeftArm"),
        ("DEF-upper_arm.L.001", "LeftArm"),
        ("DEF-forearm.R.001", "RightForeArm"),
        ("DEF-thigh.R", "RightUpLeg"),
        ("DEF-shin.L.001", "LeftLeg"),
        ("DEF-toe.L", "LeftToeBase"),
        ("DEF-f_index.02.L", "LeftHandIndex2"),
        ("DEF-thumb.01.R", "RightHandThumb1"),
        ("DEF-palm.03.L", "LeftHand"),
        ("DEF-pelvis.R", "Hips"),
        ("DEF-breast.L", "Spine2"),
    ],
)
def test_rigify_deform_bones_have_their_mixamo_bone(rigify, mixamo):
    assert mixamo_for(rigify) == mixamo


def test_bones_it_does_not_know_go_to_their_parent():
    assert mixamo_for("DEF-jaw") is None
    assert mixamo_for("ORG-spine") is None
    assert mixamo_for("MCH-whatever") is None


def test_every_mixamo_bone_hangs_from_one_that_exists():
    for bone, parent in MIXAMO_PARENT.items():
        assert parent is None or parent in MIXAMO_PARENT, bone
    assert [b for b, p in MIXAMO_PARENT.items() if p is None] == ["Hips"]


def test_each_mixamo_bone_runs_from_its_first_rigify_piece_to_its_last():
    found = ["DEF-spine", "DEF-spine.004", "DEF-spine.005", "DEF-upper_arm.L", "DEF-upper_arm.L.001", "DEF-pelvis.L"]
    got = chains(found)
    assert got["LeftArm"] == ("DEF-upper_arm.L", "DEF-upper_arm.L.001")
    assert got["Neck"] == ("DEF-spine.004", "DEF-spine.005")
    assert got["Hips"] == ("DEF-spine", "DEF-spine")  # the pelvis wings only lend their weights
