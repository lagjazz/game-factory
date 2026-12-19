import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "factory" / "workers"))
import iclone  # noqa: E402

FULL = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Neck1", "Head",
        *(s + p for s in ("Left", "Right") for p in ("Shoulder", "Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot", "ToeBase"))]


def test_bare_mixamo_names_pass_through():
    assert iclone.mixamo_name("RightForeArm") == "RightForeArm"
    assert iclone.mixamo_name("LeftHandIndex3") == "LeftHandIndex3"


def test_prefixes_are_dropped():
    assert iclone.mixamo_name("mixamorig:LeftUpLeg") == "LeftUpLeg"
    assert iclone.mixamo_name("mixamorig1:Hips") == "Hips"


def test_extras_are_not_mixamo_bones():
    assert iclone.mixamo_name("Neck1") is None
    assert iclone.mixamo_name("HeadTop_End") is None
    assert iclone.mixamo_name("CC_Base_Pelvis") is None


def test_full_skeleton_has_nothing_missing():
    assert iclone.missing(FULL) == []


def test_missing_lists_absent_body_bones():
    assert iclone.missing([n for n in FULL if n != "RightForeArm"]) == ["RightForeArm"]


def test_clip_or_model():
    assert iclone.is_clip(1, 84)
    assert not iclone.is_clip(1, 2)  # Beta.fbx: the pack's character, two frames
    with pytest.raises(ValueError):
        iclone.is_clip(5, 1)


def test_out_name_keeps_the_pack_folder():
    assert iclone.out_name("/x/iClone_Animation/31/standing_block.fbx") == "31_standing_block.fbx"
    assert iclone.out_name("/x/Maxion_Animation/1/Stand Cover.FBX") == "1_Stand_Cover.fbx"
