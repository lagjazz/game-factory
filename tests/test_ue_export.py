"""gf ue-export: where a pack's assets land in the throw-away project (the Unreal half is checked on real packs)."""
import json
import tempfile
from pathlib import Path

import pytest

from factory.workers import ue_export


def _write(root: Path, *rels: str) -> Path:
    for rel in rels:
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_bytes(b"x")
    return root


def test_a_marketplace_folder_goes_under_its_own_name(tmp_path):
    src = _write(tmp_path / "Launcher", "Anims/Fire.uasset")
    game = ue_export.stage(src, tmp_path / "proj")
    assert game == "/Game/Launcher"
    assert (tmp_path / "proj/Content/Launcher/Anims/Fire.uasset").exists()


def test_a_project_copies_its_content_and_can_be_mounted_under_a_folder(tmp_path):
    src = _write(tmp_path / "Pack", "Content/Mannequins/Anims/Idle.uasset", "Pack.uproject", "Saved/x.log")
    assert ue_export.stage(src, tmp_path / "p1") == "/Game"
    assert (tmp_path / "p1/Content/Mannequins/Anims/Idle.uasset").exists()
    assert ue_export.stage(src / "Content", tmp_path / "p2", under="/Characters/") == "/Game/Characters"
    assert (tmp_path / "p2/Content/Characters/Mannequins/Anims/Idle.uasset").exists()


def test_a_folder_without_unreal_assets_is_refused(tmp_path):
    with pytest.raises(FileNotFoundError, match="uasset"):
        ue_export.stage(_write(tmp_path / "Fbx", "a.fbx"), tmp_path / "proj")
    with pytest.raises(FileNotFoundError):
        ue_export.stage(tmp_path / "missing", tmp_path / "proj")


def test_the_editor_job_and_its_report(tmp_path, monkeypatch):
    from factory.adapters import ue5_adapter

    src = _write(tmp_path / "CoverAnimsetPro", "Animations/InPlace/Peek.uasset")
    seen = {}

    def fake(code, log, project_dir, timeout):
        job = json.loads(code.split("JOB = json.loads(", 1)[1].split(")\n", 1)[0][1:-1])
        seen.update(job, project=project_dir)
        Path(job["report"]).write_text(json.dumps({"done": [{"asset": "/Game/CoverAnimsetPro/Animations/InPlace/Peek"}],
                                                   "failed": [], "skeletons": {"/Game/UE4_Mannequin/Skeleton": 1}}))
        return {"returncode": 0}

    monkeypatch.setattr(ue5_adapter, "run_ue5_python", fake)
    out = ue_export.export(src, tmp_path / "out", match="*Peek*", work_root=tmp_path / "work")
    assert seen["root"] == "/Game/CoverAnimsetPro" and seen["match"] == "*peek*" and seen["meshes"] is False
    assert out["exported"] == 1 and out["skeletons"] == {"/Game/UE4_Mannequin/Skeleton": 1}
    assert not seen["project"].exists()  # the copy is removed afterwards


def test_no_report_means_unreal_failed(tmp_path, monkeypatch):
    from factory.adapters import ue5_adapter

    monkeypatch.setattr(ue5_adapter, "run_ue5_python", lambda *a, **k: {"returncode": 3})
    with pytest.raises(RuntimeError, match="exit 3"):
        ue_export.export(_write(tmp_path / "L", "a.uasset"), tmp_path / "out", work_root=tmp_path / "work")


def test_material_textures_are_sorted_into_albedo_normal_and_rough():
    looks = ue_export.material_look([
        {"param": "Normal", "file": "Textures/T_Bag_N.tga", "normal": True, "srgb": False},
        {"param": "Rough", "file": "Textures/T_Bag_R.tga", "normal": False, "srgb": False},
        {"param": "Diffuse", "file": "Textures/T_Bag_D.tga", "normal": False, "srgb": True},
    ], color=None)
    assert looks["albedo"] == "Textures/T_Bag_D.tga" and looks["normal"] == "Textures/T_Bag_N.tga"
    assert looks["textures"]["Rough"] == "Textures/T_Bag_R.tga" and looks["color"] == [1, 1, 1, 1]
    # no telling name: the first colour texture is the albedo; a tint is kept
    only = ue_export.material_look([{"param": "", "file": "a.tga", "normal": False, "srgb": True}], color=[0.5, 0.5, 0.5, 1])
    assert only["albedo"] == "a.tga" and only["color"] == [0.5, 0.5, 0.5, 1]
    assert ue_export.material_look([], color=None)["albedo"] is None


def test_a_mask_or_spec_map_is_never_taken_for_the_albedo():
    # jeans: a cloth mask is listed first, the colour map second
    jeans = ue_export.material_look([
        {"param": "ClothMask", "file": "T/T_herojean001A_ClothMask.tga", "normal": False, "srgb": True},
        {"param": "BaseColor", "file": "T/T_herojean001B_DIF.tga", "normal": False, "srgb": True},
    ], color=None)
    assert jeans["albedo"] == "T/T_herojean001B_DIF.tga"
    # hair: spec before DIF, and "spec" must not win on the "_c"-like letters
    hair = ue_export.material_look([
        {"param": "Spec", "file": "T/T_herohair001A_spec.tga", "normal": False, "srgb": True},
        {"param": "Color", "file": "T/T_herohair001A_DIF.tga", "normal": False, "srgb": True},
    ], color=None)
    assert hair["albedo"] == "T/T_herohair001A_DIF.tga"
    # only masks: no albedo rather than a mask painted on
    assert ue_export.material_look([{"param": "TexMask", "file": "T/rock_Mask.tga", "normal": False, "srgb": True}],
                                   color=None)["albedo"] is None


def test_meshes_and_their_materials_become_a_meta_file(tmp_path):
    report = {"done": [], "failed": [], "skeletons": {},
              "materials": {"M_Bag": [{"param": "Diffuse", "file": "Textures/T_Bag_D.tga", "normal": False, "srgb": True}]},
              "colors": {}, "slots": {"Meshes/Sandbags_1A.fbx": {"Bag": "M_Bag"}}}
    meta = ue_export.write_meta(report, tmp_path)
    saved = json.loads((tmp_path / "ue_meta.json").read_text())
    assert saved == meta and meta["materials"]["M_Bag"]["albedo"] == "Textures/T_Bag_D.tga"
    assert meta["remaps"] == {"Meshes/Sandbags_1A.fbx": {"Bag": "M_Bag"}} and meta["prefabs"] == {}


def test_see_through_eye_shells_are_marked_hidden():
    # Unreal draws eye occlusion and tear films translucent; opaque they are a white mask over the face
    report = {"materials": {"MI_Eye_Occlusion_Inst": [], "MI_lacrimal_fluid_Inst": [], "MI_HeroEyeBlend_Inst": [], "MI_herohead1001": []},
              "colors": {}, "slots": {}}
    meta = ue_export.write_meta(report, Path(tempfile.mkdtemp()))
    assert meta["materials"]["MI_Eye_Occlusion_Inst"]["hidden"] is True
    assert meta["materials"]["MI_lacrimal_fluid_Inst"]["hidden"] is True
    assert meta["materials"]["MI_HeroEyeBlend_Inst"]["hidden"] is True
    assert "hidden" not in meta["materials"]["MI_herohead1001"]
    # a mannequin mask named ..._MASKA is not a colour map either
    assert ue_export.material_look([{"param": "", "file": "T/UE4_Mannequin_MAT_MASKA.tga", "normal": False, "srgb": True}],
                                   color=None)["albedo"] is None
