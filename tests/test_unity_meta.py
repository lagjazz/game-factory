"""What a Unity pack says about its looks: which textures each material uses, which parts each prefab shows."""
import io
import json
import tarfile
from pathlib import Path

from factory.workers.unity_meta import read_material, read_prefab, unity_meta

MAT = """%YAML 1.1
%TAG !u! tag:unity3d.com,2011:
--- !u!21 &2100000
Material:
  m_Name: Head7_skin1
  m_SavedProperties:
    m_TexEnvs:
    - _BumpMap:
        m_Texture: {fileID: 2800000, guid: nnn, type: 3}
        m_Scale: {x: 1, y: 1}
    - _DetailMask:
        m_Texture: {fileID: 0}
    - _MainTex:
        m_Texture: {fileID: 2800000, guid: aaa, type: 3}
    - _SpecGlossMap:
        m_Texture: {fileID: 2800000, guid: rrr, type: 3}
    m_Floats:
    - _Metallic: 0.25
    m_Colors:
    - _Color: {r: 1, g: 0.5, b: 0.25, a: 1}
    - _EmissionColor: {r: 0, g: 0, b: 0, a: 1}
"""

URP_MAT = """--- !u!21 &2100000
Material:
  m_Name: Palette
  m_SavedProperties:
    m_TexEnvs:
    - _BaseMap:
        m_Texture: {fileID: 2800000, guid: ppp, type: 3}
    m_Colors:
    - _BaseColor: {r: 0.5, g: 0.5, b: 0.5, a: 1}
"""

PREFAB = """--- !u!1 &10
GameObject:
  m_Name: SK_Military_CHR1
  m_IsActive: 1
--- !u!4 &11
Transform:
  m_GameObject: {fileID: 10}
  m_Father: {fileID: 0}
--- !u!1 &20
GameObject:
  m_Name: CHR1_Top
  m_IsActive: 1
--- !u!4 &21
Transform:
  m_GameObject: {fileID: 20}
  m_Father: {fileID: 11}
--- !u!137 &22
SkinnedMeshRenderer:
  m_GameObject: {fileID: 20}
  m_Materials:
  - {fileID: 2100000, guid: mat1, type: 2}
  - {fileID: 2100000, guid: mat2, type: 2}
  m_Mesh: {fileID: 4300000, guid: fbx1, type: 3}
--- !u!1 &30
GameObject:
  m_Name: Outfits
  m_IsActive: 0
--- !u!4 &31
Transform:
  m_GameObject: {fileID: 30}
  m_Father: {fileID: 11}
--- !u!1 &40
GameObject:
  m_Name: Outfit1
  m_IsActive: 1
--- !u!4 &41
Transform:
  m_GameObject: {fileID: 40}
  m_Father: {fileID: 31}
--- !u!137 &42
SkinnedMeshRenderer:
  m_GameObject: {fileID: 40}
  m_Materials:
  - {fileID: 2100000, guid: mat1, type: 2}
  m_Mesh: {fileID: 4300000, guid: fbx1, type: 3}
--- !u!1 &50
GameObject:
  m_Name: Crate
  m_IsActive: 1
--- !u!4 &51
Transform:
  m_GameObject: {fileID: 50}
  m_Father: {fileID: 11}
--- !u!33 &52
MeshFilter:
  m_GameObject: {fileID: 50}
  m_Mesh: {fileID: 4300002, guid: fbx2, type: 3}
--- !u!23 &53
MeshRenderer:
  m_GameObject: {fileID: 50}
  m_Materials:
  - {fileID: 2100000, guid: gone, type: 2}
  - {fileID: 2100004, guid: fbx2, type: 3}
"""

NAMES = {"nnn": "Tex/Head7_nmap.png", "aaa": "Tex/Head7_color.png", "rrr": "Tex/Head7_rough.png", "mat1": "Materials/Torso_skin1.mat",
         "mat2": "Materials/Equip_skin2.mat", "fbx1": "Base Mesh/SK_All.fbx", "fbx2": "Props/Crate.FBX"}


def test_a_material_names_its_textures_by_role():
    m = read_material(MAT, NAMES)
    assert m["name"] == "Head7_skin1"
    assert m["albedo"] == "Tex/Head7_color.png"
    assert m["normal"] == "Tex/Head7_nmap.png"
    assert m["textures"]["_SpecGlossMap"] == "Tex/Head7_rough.png"
    assert "_DetailMask" not in m["textures"]
    assert m["color"] == [1, 0.5, 0.25, 1]
    assert m["metallic"] == 0.25


def test_urp_materials_use_base_map_and_base_color():
    m = read_material(URP_MAT, {"ppp": "Materials/Palette.psd"})
    assert m["albedo"] == "Materials/Palette.psd"
    assert m["color"] == [0.5, 0.5, 0.5, 1]


def test_a_texture_missing_from_the_pack_is_left_out():
    m = read_material(MAT, {"aaa": "Tex/Head7_color.png"})
    assert m["albedo"] == "Tex/Head7_color.png"
    assert "normal" not in m


def test_a_prefab_lists_the_parts_it_shows_with_their_materials():
    parts = read_prefab(PREFAB, NAMES)
    shown = {p["part"]: p for p in parts if p["shown"]}
    assert set(shown) == {"CHR1_Top", "Crate"}
    assert shown["CHR1_Top"]["materials"] == ["Torso_skin1", "Equip_skin2"]
    assert shown["CHR1_Top"]["model"] == "Base Mesh/SK_All.fbx"
    assert shown["CHR1_Top"]["skinned"] is True
    assert shown["Crate"]["model"] == "Props/Crate.FBX"
    assert shown["Crate"]["materials"] == [None, None]  # one not in the pack, one inside the FBX
    hidden = [p for p in parts if not p["shown"]]
    assert [p["part"] for p in hidden] == ["Outfit1"]  # active itself, but under a hidden parent


def _pack(tmp_path, entries):
    pkg = tmp_path / "p.unitypackage"
    with tarfile.open(pkg, "w:gz") as tar:
        for guid, (path, data) in entries.items():
            for name, body in (("pathname", ("Assets/" + path).encode()), ("asset", data)):
                if body is None:
                    continue
                info = tarfile.TarInfo(f"{guid}/{name}")
                info.size = len(body)
                tar.addfile(info, io.BytesIO(body))
    return pkg


def test_the_whole_pack_is_read_in_one_pass(tmp_path):
    entries = {g: (p, b"x") for g, p in NAMES.items() if not p.endswith((".mat", ".prefab"))}
    entries["mat1"] = ("Materials/Torso_skin1.mat", MAT.encode())
    entries["pf"] = ("Prefab/SK_Military_CHR1.prefab", PREFAB.encode())
    entries["junk"] = ("Prefab/Old.prefab", b"\x00\x00\x35\xe5 4.3.1f1 binary")
    meta = unity_meta(_pack(tmp_path, entries))
    assert meta["materials"]["Head7_skin1"]["albedo"] == "Tex/Head7_color.png"
    assert meta["materials"]["Head7_skin1"]["file"] == "Materials/Torso_skin1.mat"
    assert "Prefab/SK_Military_CHR1.prefab" in meta["prefabs"]
    assert "Prefab/Old.prefab" not in meta["prefabs"]
    assert meta["binary_prefabs"] == ["Prefab/Old.prefab"]  # Unity 4/5 binary: say so, do not pretend it is empty
    json.dumps(meta)  # written next to the extracted files


# --- gf unity-model: the Python half (the Blender half is checked by running it on a real pack) ---
import pytest

from factory.workers import unity_model as um


def _extracted(tmp_path):
    root = tmp_path / "pack"
    (root / "Tex").mkdir(parents=True)
    (root / "Tex/Head7_color.png").write_bytes(b"png")
    (root / "Mesh").mkdir()
    (root / "Mesh/SK_All.fbx").write_bytes(b"fbx")
    meta = {"materials": {"Head7_skin1": {"name": "Head7_skin1", "albedo": "Tex/Head7_color.png", "normal": "Tex/gone.png",
                                          "textures": {"_SpecGlossMap": "Tex/Head7_rough.png"}},
                          "Boots_4_5_skin2": {"name": "Boots_4_5_skin2"}},
            "prefabs": {"Prefab/CHR1.prefab": [{"part": "CHR1_Head", "shown": True, "model": "Mesh/SK_All.fbx", "materials": ["Head7_skin1"]},
                                               {"part": "Outfit1", "shown": False, "model": "Mesh/SK_All.fbx", "materials": [None]},
                                               {"part": "Crate", "shown": True, "model": "Props/Crate.fbx", "materials": [None]}]}}
    (root / um.META).write_text(json.dumps(meta))
    return root, meta


def test_the_pack_notes_are_found_above_the_model(tmp_path):
    root, _ = _extracted(tmp_path)
    assert um.find_meta(root / "Mesh/SK_All.fbx") == (root / um.META).resolve()
    with pytest.raises(um.UnityModelError, match="unity-extract"):
        um.find_meta(tmp_path / "elsewhere.fbx")


def test_a_slot_finds_its_material_by_name_and_skin():
    mats = {"Boots_4_5_skin1": {}, "Boots_4_5_skin2": {}, "Caps1_Skin1": {}, "Head1": {}}
    assert um._by_slot("Boots_4_5", mats, 2) == "Boots_4_5_skin2"
    assert um._by_slot("Caps_1", mats, 1) == "Caps1_Skin1"
    assert um._by_slot("Head_1", mats, 1) == "Head1"
    assert um._by_slot("Wheel", mats, 1) is None


def test_a_prefab_gives_its_visible_parts_of_this_model_with_textures(tmp_path):
    root, meta = _extracted(tmp_path)
    p = um.plan(root / "Mesh/SK_All.fbx", meta, root, prefab="Prefab/CHR1.prefab")
    assert list(p["parts"]) == ["CHR1_Head"]  # Outfit1 hidden, Crate from another model
    assert p["remap"] == {}
    assert um.plan(root / "Mesh/SK_All.fbx", meta, root, prefab="Prefab/CHR1.prefab", drop=("chr1_head",))["parts"] == {}  # badges etc.
    meta["remaps"] = {"Mesh/SK_All.fbx": {"lambert10": "Head7_skin1"}}
    assert um.plan(root / "Mesh/SK_All.fbx", meta, root)["remap"] == {"lambert10": "Head7_skin1"}
    look = p["parts"]["CHR1_Head"][0]
    assert look["albedo"] == str(root / "Tex/Head7_color.png")
    assert look["normal"] is None  # named by the material but not in the pack
    assert look["rough"] is None


def test_without_a_prefab_the_materials_still_come_from_one_that_shows_the_model(tmp_path):
    root, meta = _extracted(tmp_path)
    p = um.plan(root / "Mesh/SK_All.fbx", meta, root)
    assert p["parts"] == {}  # every mesh is kept
    assert p["part_looks"]["CHR1_Head"][0]["name"] == "Head7_skin1"
    assert "Outfit1" not in p["part_looks"]  # hidden in that prefab: says nothing about its looks
    assert "Crate" not in p["part_looks"]  # another model


def test_scale_is_checked(tmp_path, monkeypatch):
    root, _ = _extracted(tmp_path)
    monkeypatch.setattr(um, "_run_blender_script", lambda *a, **k: None)
    with pytest.raises(um.UnityModelError, match="scale"):
        um.unity_model(root / "Mesh/SK_All.fbx", tmp_path / "b.glb", scale=0)
    with pytest.raises(um.UnityModelError, match="not both"):
        um.unity_model(root / "Mesh/SK_All.fbx", tmp_path / "b.glb", scale=0.7, height=1.8)


def test_a_wrong_prefab_or_one_without_this_model_is_refused(tmp_path):
    root, meta = _extracted(tmp_path)
    with pytest.raises(um.UnityModelError, match="did you mean"):
        um.plan(root / "Mesh/SK_All.fbx", meta, root, prefab="CHR1.prefab")
    with pytest.raises(um.UnityModelError, match="--part"):
        um.plan(root / "Mesh/SK_All.fbx", {**meta, "binary_prefabs": ["Prefab/Old.prefab"]}, root, prefab="Prefab/Old.prefab")
    (root / "Props").mkdir()
    (root / "Props/Other.fbx").write_bytes(b"x")
    with pytest.raises(um.UnityModelError, match="shows no part"):
        um.plan(root / "Props/Other.fbx", meta, root, prefab="Prefab/CHR1.prefab")


def test_unity_model_sends_blender_one_job(tmp_path, monkeypatch):
    root, _ = _extracted(tmp_path)
    seen = {}

    def fake(script, args, timeout):
        job = json.loads(Path(args[0]).read_text())
        seen.update(job)
        Path(job["report"]).write_text(json.dumps({"triangles": 10, "size_m": [1, 1, 1.8]}))

    monkeypatch.setattr(um, "_run_blender_script", fake)
    out = um.unity_model(root / "Mesh/SK_All.fbx", tmp_path / "out/a.glb", parts=("CHR1_Head",), skin=2, height=1.8)
    assert out["triangles"] == 10 and out["glb"].endswith("a.glb")
    assert seen["parts"] == {"CHR1_Head": []} and seen["skin"] == 2 and seen["height"] == 1.8
    assert seen["match"]["boots45skin2"] == "Boots_4_5_skin2"
    with pytest.raises(um.UnityModelError, match="height"):
        um.unity_model(root / "Mesh/SK_All.fbx", tmp_path / "b.glb", height=500)


MODEL_META = """fileFormatVersion: 2
ModelImporter:
  externalObjects:
  - first:
      type: UnityEngine:Material
      assembly: UnityEngine.CoreModule
      name: lambert11
    second: {fileID: 2100000, guid: mat1, type: 2}
  - first:
      type: UnityEngine:Material
      assembly: UnityEngine.CoreModule
      name: gone
    second: {fileID: 2100000, guid: nowhere, type: 2}
  - first:
      type: UnityEngine:AnimationClip
      assembly: UnityEngine.AnimationModule
      name: Take 001
    second: {fileID: 7400000, guid: mat2, type: 2}
  materials:
    materialImportMode: 1
"""


def test_a_model_meta_says_which_pack_material_replaces_each_embedded_one():
    from factory.workers.unity_meta import read_model_remap

    assert read_model_remap(MODEL_META, NAMES) == {"lambert11": "Torso_skin1"}


def test_the_pack_pass_collects_model_remaps(tmp_path):
    pkg = tmp_path / "p.unitypackage"
    with tarfile.open(pkg, "w:gz") as tar:
        for guid, name, body in (("fbx1", "pathname", b"Assets/Mesh/Rifle1.fbx"), ("fbx1", "asset", b"fbx"), ("fbx1", "asset.meta", MODEL_META.encode()),
                                 ("mat1", "pathname", b"Assets/Materials/Torso_skin1.mat"), ("mat1", "asset", MAT.encode())):
            info = tarfile.TarInfo(f"{guid}/{name}")
            info.size = len(body)
            tar.addfile(info, io.BytesIO(body))
    assert unity_meta(pkg)["remaps"] == {"Mesh/Rifle1.fbx": {"lambert11": "Head7_skin1"}}


def test_the_plain_material_wins_over_its_hdrp_and_urp_copies(tmp_path):
    hdrp = MAT.replace("_MainTex", "_BaseColorMap").replace("guid: aaa", "guid: hhh")
    pkg = tmp_path / "p.unitypackage"
    with tarfile.open(pkg, "w:gz") as tar:
        for guid, name, body in (("h", "pathname", b"Assets/Materials HDRP/Head7.mat"), ("h", "asset", hdrp.encode()),
                                 ("u", "pathname", b"Assets/URP/Head7.mat"), ("u", "asset", hdrp.encode()),
                                 ("p", "pathname", b"Assets/Materials/Head7.mat"), ("p", "asset", MAT.encode()),
                                 ("aaa", "pathname", b"Assets/Tex/plain.png"), ("hhh", "pathname", b"Assets/Tex/hdrp.png"),
                                 ("fbx1", "pathname", b"Assets/Rifle.fbx"),
                                 ("fbx1", "asset.meta", MODEL_META.replace("guid: mat1", "guid: h").encode())):
            info = tarfile.TarInfo(f"{guid}/{name}")
            info.size = len(body)
            tar.addfile(info, io.BytesIO(body))
    meta = unity_meta(pkg)
    assert meta["materials"]["Head7_skin1"]["albedo"] == "Tex/plain.png"
    assert meta["remaps"] == {"Rifle.fbx": {"lambert11": "Head7_skin1"}}  # pointed at the HDRP copy: same material by name


def test_a_ue_export_meta_is_found_like_a_unity_one(tmp_path):
    from factory.workers.unity_model import find_meta

    (tmp_path / "Meshes").mkdir()
    (tmp_path / "ue_meta.json").write_text("{}")
    assert find_meta(tmp_path / "Meshes/Sandbags.fbx") == tmp_path / "ue_meta.json"


def test_a_renamed_slot_still_finds_its_remapped_material():
    # Unreal export names a slot hero_head, herohead002_15 or hero_torso_ncl1_1_16; the pack's remap says herohead, hero_torso
    remap = {"herohead": "MI_herohead1002", "hero_torso": "MI_hero_torso_1002", "eyeR": "MI_EyeR", "Hair": "MI_hair"}
    assert um.remapped("herohead", remap) == "MI_herohead1002"
    assert um.remapped("hero_head", remap) == "MI_herohead1002"
    assert um.remapped("herohead002_15", remap) == "MI_herohead1002"
    assert um.remapped("hero_torso_ncl1_1_16", remap) == "MI_hero_torso_1002"
    assert um.remapped("Hair.001", remap) == "MI_hair"
    assert um.remapped("eyeRim", remap) is None  # a short key is matched whole, not as the start of another name
    assert um.remapped("Wheel", remap) is None
