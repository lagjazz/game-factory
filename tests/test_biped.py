"""3ds Max Biped bone names onto the Mixamo names our retargeter reads."""
import pytest

from factory.workers import biped


@pytest.mark.parametrize("src,want", [
    ("Bip001 Pelvis", "Hips"), ("Bip001 Spine2", "Spine2"), ("Bip001 Head", "Head"),
    ("Bip001 L Clavicle", "LeftShoulder"), ("Bip001 R UpperArm", "RightArm"), ("Bip001 R Forearm", "RightForeArm"),
    ("Bip001 L Hand", "LeftHand"), ("Bip001 R Thigh", "RightUpLeg"), ("Bip001 L Calf", "LeftLeg"),
    ("Bip001 R Foot", "RightFoot"), ("Bip001 L Toe0", "LeftToeBase"),
    ("Bip001 R Finger0", "RightHandThumb1"), ("Bip001 R Finger01", "RightHandThumb2"),
    ("Bip001 L Finger2", "LeftHandMiddle1"), ("Bip001 L Finger42", "LeftHandPinky3"),
    ("Bip01 R Finger11", "RightHandIndex2"),
])
def test_names(src, want):
    assert biped.mixamo_name(src) == want


@pytest.mark.parametrize("src", ["Bip001 RUpArmTwist", "Bip001 LCalfTwist", "Bip001 R ForeTwist", "Bip001", "Bip001 Footsteps", "root"])
def test_others_are_left_alone(src):
    assert biped.mixamo_name(src) is None
