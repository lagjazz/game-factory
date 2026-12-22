"""gf ue-mixamo: an Unreal Mannequin character -> Mixamo bone names and a T-pose rest, for gf web-char."""
import json
from pathlib import Path

import pytest

from factory.workers.ue_names import NotUnrealSkeleton, ue_to_mixamo

UE4 = ["root", "pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head",
       *[f"{b}_{s}" for s in "lr" for b in ("clavicle", "upperarm", "lowerarm", "hand", "thigh", "calf", "foot", "ball",
                                              "upperarm_twist_01", "lowerarm_twist_01", "calf_twist_01", "thigh_twist_01",
                                              "index_01", "index_02", "index_03", "middle_01", "thumb_03", "pinky_02", "ring_01")],
       "ik_hand_root", "ik_foot_l"]


def test_ue4_bones_get_mixamo_names():
    m = ue_to_mixamo(UE4)
    assert m["pelvis"] == "Hips"
    assert [m["spine_01"], m["spine_02"], m["spine_03"]] == ["Spine", "Spine1", "Spine2"]
    assert m["neck_01"] == "Neck" and m["head"] == "Head"
    assert m["clavicle_l"] == "LeftShoulder" and m["upperarm_r"] == "RightArm" and m["lowerarm_l"] == "LeftForeArm"
    assert m["hand_r"] == "RightHand" and m["thigh_l"] == "LeftUpLeg" and m["calf_r"] == "RightLeg"
    assert m["foot_l"] == "LeftFoot" and m["ball_r"] == "RightToeBase"
    assert m["index_01_l"] == "LeftHandIndex1" and m["middle_01_r"] == "RightHandMiddle1" and m["thumb_03_l"] == "LeftHandThumb3"
    for kept in ("root", "upperarm_twist_01_l", "calf_twist_01_r", "ik_hand_root", "ik_foot_l"):
        assert kept not in m
    assert len(set(m.values())) == len(m)  # never two bones on one name


def test_ue5_spreads_five_spine_bones_over_mixamos_three():
    names = [n for n in UE4 if n != "spine_03"] + ["spine_03", "spine_04", "spine_05", "neck_02"]
    m = ue_to_mixamo(names)
    assert [m["spine_01"], m["spine_03"], m["spine_05"]] == ["Spine", "Spine1", "Spine2"]
    assert "spine_02" not in m and "spine_04" not in m and "neck_02" not in m


def test_namespaces_case_and_blender_suffixes_are_ignored():
    m = ue_to_mixamo([f"Armature:{n.upper()}" if n == "pelvis" else n + (".001" if n == "head" else "") for n in UE4])
    assert m["Armature:PELVIS"] == "Hips" and m["head.001"] == "Head"


def test_a_mixamo_or_other_skeleton_is_refused():
    with pytest.raises(NotUnrealSkeleton, match="pelvis"):
        ue_to_mixamo(["mixamorig:Hips", "mixamorig:Spine", "mixamorig:Head"])


def test_the_command_sends_one_job_and_reads_the_report(tmp_path, monkeypatch):
    from factory.workers import ue_mixamo

    src = tmp_path / "soldier.glb"
    src.write_bytes(b"glb")
    seen = {}

    def fake(script, args, timeout):
        job = json.loads(args[0])
        seen.update(job)
        Path(job["report"]).write_text(json.dumps({"mapped": 41, "straightened": {"LeftArm": 42.0}, "triangles": 20000}))
        return ""

    monkeypatch.setattr(ue_mixamo, "_run_blender_script", fake)
    out = ue_mixamo.convert(src, tmp_path / "out/soldier.glb")
    assert out["mapped"] == 41 and out["glb"].endswith("out/soldier.glb")
    assert seen["src"] == str(src) and not Path(seen["report"]).exists()
    with pytest.raises(FileNotFoundError):
        ue_mixamo.convert(tmp_path / "none.glb", tmp_path / "x.glb")


def test_no_report_means_blender_failed(tmp_path, monkeypatch):
    from factory.workers import ue_mixamo

    src = tmp_path / "s.glb"
    src.write_bytes(b"x")
    monkeypatch.setattr(ue_mixamo, "_run_blender_script", lambda s, a, timeout: "Traceback: not an Unreal Mannequin skeleton: no pelvis")
    with pytest.raises(RuntimeError, match="pelvis"):
        ue_mixamo.convert(src, tmp_path / "o.glb")


# --- gf ue-anim: motions on the Unreal skeleton -> Mixamo names, T-pose rest (the Blender half is checked on real clips) ---


def _clips(tmp_path):
    root = tmp_path / "pack"
    for rel in ("IP/W2_Walk_F_Loop_IP.fbx", "IP/W2_Stand_Fire_Single_IP.FBX", "Root_Motion/W2_Walk_F_Loop.fbx", "notes.txt"):
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_bytes(b"x")
    return root


def test_clips_are_found_by_pattern_case_ignored(tmp_path):
    from factory.workers.ue_anim import clip_files

    root = _clips(tmp_path)
    assert [p.name for p in clip_files(root)] == ["W2_Stand_Fire_Single_IP.FBX", "W2_Walk_F_Loop_IP.fbx", "W2_Walk_F_Loop.fbx"]
    assert [p.name for p in clip_files(root, "*_ip.fbx")] == ["W2_Stand_Fire_Single_IP.FBX", "W2_Walk_F_Loop_IP.fbx"]
    assert clip_files(root / "IP/W2_Walk_F_Loop_IP.fbx") == [root / "IP/W2_Walk_F_Loop_IP.fbx"]
    with pytest.raises(FileNotFoundError):
        clip_files(tmp_path / "nothing")


def test_clips_go_to_blender_in_batches_and_keep_their_folders(tmp_path, monkeypatch):
    from factory.workers import ue_anim

    root = _clips(tmp_path)
    calls = []

    def fake(script, args, timeout):
        job = json.loads(Path(args[0]).read_text())
        calls.append(job["clips"])
        done = [{"src": c["src"], "dst": c["dst"], "frames": 30} for c in job["clips"] if "Fire" not in c["src"]]
        failed = [{"src": c["src"], "error": "no motion"} for c in job["clips"] if "Fire" in c["src"]]
        Path(job["report"]).write_text(json.dumps({"done": done, "failed": failed}))
        return ""

    monkeypatch.setattr(ue_anim, "_run_blender_script", fake)
    out = ue_anim.convert(root, tmp_path / "out", batch=2)
    assert [len(c) for c in calls] == [2, 1]
    assert calls[0][0]["dst"] == str(tmp_path / "out/IP/W2_Stand_Fire_Single_IP.fbx")  # .FBX -> .fbx, folder kept
    assert out["clips"] == 2 and out["frames"] == 60 and out["failed"][0]["error"] == "no motion"
    with pytest.raises(FileNotFoundError, match="like"):
        ue_anim.convert(root, tmp_path / "out", match="*.blend")


SOMA = ("Root Hips Spine1 Spine2 Chest Neck1 Neck2 Head HeadEnd Jaw LeftEye RightEye LeftShoulder LeftArm LeftForeArm LeftHand "
        "LeftHandThumb1 LeftHandThumb2 LeftHandThumb3 LeftHandThumbEnd LeftHandIndex1 LeftHandIndex2 LeftHandIndex3 LeftHandIndex4 "
        "LeftHandIndexEnd RightShoulder RightArm RightForeArm RightHand RightHandIndex1 LeftLeg LeftShin LeftFoot LeftToeBase "
        "LeftToeEnd RightLeg RightShin RightFoot RightToeBase RightToeEnd").split()


def test_kimodo_soma_bones_get_mixamo_names():
    from factory.workers.ue_names import to_mixamo

    m = to_mixamo(SOMA)
    assert m["Hips"] == "Hips" and m["Spine1"] == "Spine" and m["Spine2"] == "Spine1" and m["Chest"] == "Spine2"
    assert m["Neck1"] == "Neck" and m["Head"] == "Head"
    # SOMA's leg is Mixamo's up-leg and its shin Mixamo's leg
    assert m["LeftLeg"] == "LeftUpLeg" and m["LeftShin"] == "LeftLeg" and m["RightFoot"] == "RightFoot" and m["RightToeBase"] == "RightToeBase"
    assert m["LeftArm"] == "LeftArm" and m["RightForeArm"] == "RightForeArm" and m["LeftHandIndex1"] == "LeftHandIndex1"
    assert m["LeftHandThumb1"] == "LeftHandThumb1"
    # no Mixamo counterpart: kept as they are (they follow their parents)
    for b in ("Root", "Neck2", "HeadEnd", "Jaw", "LeftEye", "LeftHandIndex4", "LeftToeEnd"):
        assert b not in m


def test_unreal_bones_still_go_through_the_same_door():
    from factory.workers.ue_names import to_mixamo

    assert to_mixamo(UE4) == ue_to_mixamo(UE4)


def test_bvh_clips_are_found_too(tmp_path):
    from factory.workers.ue_anim import clip_files

    (tmp_path / "punch_00.bvh").write_text("HIERARCHY")
    (tmp_path / "punch_00.npz").write_bytes(b"x")
    assert [p.name for p in clip_files(tmp_path)] == ["punch_00.bvh"]


# Autodesk HumanIK (MotionBuilder's "Character1_" prefix): Mixamo's own names behind a character prefix
HIK = ("Character1_Hips Character1_Spine Character1_Spine1 Character1_Spine2 Character1_Neck Character1_Head "
       "Character1_LeftShoulder Character1_LeftArm Character1_LeftForeArm Character1_LeftHand Character1_LeftHandThumb1 "
       "Character1_LeftHandIndex4 Character1_RightShoulder Character1_RightArm Character1_RightForeArm Character1_RightHand "
       "Character1_LeftUpLeg Character1_LeftLeg Character1_LeftFoot Character1_LeftToeBase Character1_RightUpLeg "
       "Character1_RightLeg Character1_RightFoot Character1_RightToeBase Hair3 left_katana neutral_bone").split()


def test_humanik_bones_get_mixamo_names():
    from factory.workers.ue_names import to_mixamo

    m = to_mixamo(HIK)
    assert m["Character1_Hips"] == "Hips" and m["Character1_Spine2"] == "Spine2" and m["Character1_Head"] == "Head"
    assert m["Character1_LeftUpLeg"] == "LeftUpLeg" and m["Character1_RightToeBase"] == "RightToeBase"
    assert m["Character1_LeftHandThumb1"] == "LeftHandThumb1" and m["Character1_RightForeArm"] == "RightForeArm"
    # the hair, the props and the finger ends keep their names
    for b in ("Hair3", "left_katana", "neutral_bone", "Character1_LeftHandIndex4"):
        assert b not in m


def test_advanced_skeleton_bones_get_mixamo_names():
    from factory.workers.ue_names import to_mixamo

    got = to_mixamo(["Root_M", "Spine1_M", "Spine1Part2_M", "Chest_M", "Neck_M", "Head_M", "Scapula_L", "Shoulder_L", "Elbow_L", "ElbowPart1_L",
                     "Wrist_L", "IndexFinger1_R", "Hip_R", "Knee_R", "Ankle_R", "Toes_R", "Knife_A_R"])
    assert got["Root_M"] == "Hips" and got["Spine1Part2_M"] == "Spine1" and got["Chest_M"] == "Spine2"
    assert (got["Scapula_L"], got["Shoulder_L"], got["Elbow_L"], got["Wrist_L"]) == ("LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand")
    assert (got["Hip_R"], got["Knee_R"], got["Ankle_R"], got["Toes_R"]) == ("RightUpLeg", "RightLeg", "RightFoot", "RightToeBase")
    assert got["IndexFinger1_R"] == "RightHandIndex1"
    assert "ElbowPart1_L" not in got and "Knife_A_R" not in got


def test_biped_bones_get_mixamo_names():
    from factory.workers.ue_names import to_mixamo

    got = to_mixamo(["Bip01", "Bip01 Pelvis", "Bip01 Spine1", "Bip01 L Clavicle", "Bip01 L UpperArm", "Bip01 R Hand", "Bip01 R Toe0", "Bip01 L Finger0",
                     "Bip01 L Finger01", "Bip01 L Finger1Nub", "Bip01 HeadNub"])
    assert got == {"Bip01 Pelvis": "Hips", "Bip01 Spine1": "Spine1", "Bip01 L Clavicle": "LeftShoulder", "Bip01 L UpperArm": "LeftArm",
                   "Bip01 R Hand": "RightHand", "Bip01 R Toe0": "RightToeBase", "Bip01 L Finger0": "LeftHandThumb1", "Bip01 L Finger01": "LeftHandThumb2"}
