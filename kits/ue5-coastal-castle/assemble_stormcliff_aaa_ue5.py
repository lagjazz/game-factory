"""Game Factory UE 5.8 AAA High-Detail Assembly Script — Stormcliff Keep (V4 AAA Rebuild).

Replaces ALL primitive architectural boxes/cones with 10 sculpted 30K-face 2K-PBR hero GLBs
generated locally via Qwen-Image 2.1 + TripoSG + Blender 5.3:
  - SM_AAA_CentralKeep, SM_AAA_Gatehouse, SM_AAA_Watchtower, SM_AAA_CurtainWall
  - SM_AAA_StoneArchBridge
  - SM_AAA_BasaltCliff_01 & SM_AAA_BasaltCliff_02 (22 overlapping sculpted cliff megastructures!)
  - SM_HeroRoyalFountain, SM_AAA_KnightStatue (x4), SM_AAA_IronBrazier (x10)
  - 4 unique TreeGen procedural wind-swaying Coastal Oaks (SM_DynOak_01..04) with Masked RGBA oak leaves
  - Animated dual-panner Ocean Water, Golden-Hour Sun, Volumetric Clouds & Coastal Sea Mist
"""
import os
import unreal

MESH_DIR = "/mnt/ai/game-factory-data/ue5-stormcliff/meshes"
TEX_DIR = "/mnt/ai/game-factory-data/ue5-stormcliff/textures"
PROOF_DIR = "/mnt/ai/game-factory-data/ue5-stormcliff/proof"
os.makedirs(PROOF_DIR, exist_ok=True)

PKG_MESH_AAA = "/Game/Factory/Stormcliff/MeshesAAA"
PKG_MESH_V2 = "/Game/Factory/Stormcliff/MeshesV2"
PKG_TEX = "/Game/Factory/Stormcliff/Textures"
PKG_MAT = "/Game/Factory/Stormcliff/Materials"
MAP_PATH = "/Game/Factory/Maps/StormcliffKeep"

asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
eal = unreal.EditorAssetLibrary
ell = unreal.EditorLevelLibrary
mel = unreal.MaterialEditingLibrary
sm_sub = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)


def import_glb(glb_name: str, pkg_root: str = PKG_MESH_AAA, force_reimport: bool = False):
    src = os.path.join(MESH_DIR, f"{glb_name}.glb")
    dst_dir = f"{pkg_root}/{glb_name}"
    if force_reimport and eal.does_directory_exist(dst_dir):
        eal.delete_directory(dst_dir)
    sm = None
    if eal.does_directory_exist(dst_dir):
        for ap in eal.list_assets(dst_dir, recursive=True):
            obj = eal.load_asset(ap)
            if isinstance(obj, unreal.StaticMesh):
                sm = obj
                break
    if sm is None:
        task = unreal.AssetImportTask()
        task.filename = src
        task.destination_path = dst_dir
        task.replace_existing = True
        task.automated = True
        task.save = True
        asset_tools.import_asset_tasks([task])
        for ap in eal.list_assets(dst_dir, recursive=True):
            obj = eal.load_asset(ap)
            if isinstance(obj, unreal.StaticMesh):
                sm = obj
                break
    if sm is None:
        raise RuntimeError(f"No StaticMesh found after importing {src}")
    ns = sm.get_editor_property("nanite_settings")
    if ns.enabled:
        ns.enabled = False
        sm_sub.set_nanite_settings(sm, ns, apply_changes=True)
        eal.save_asset(sm.get_path_name())
    return sm


print("=== Loading Existing V3 Materials & Importing 9 AAA Sculpted Hero GLBs ===", flush=True)
m_castle_stone = eal.load_asset(f"{PKG_MAT}/M_SC_CastleStone")
m_plaza_cobble = eal.load_asset(f"{PKG_MAT}/M_SC_PlazaCobble")
m_cliff_rock = eal.load_asset(f"{PKG_MAT}/M_SC_CliffRock")
m_cliff_grass = eal.load_asset(f"{PKG_MAT}/M_SC_CliffGrass")
m_oak_bark = eal.load_asset(f"{PKG_MAT}/M_SC_OakBark")
m_oak_foliage = eal.load_asset(f"{PKG_MAT}/M_SC_DynOakLeaf")
m_ocean = eal.load_asset(f"{PKG_MAT}/M_SC_OceanWater")
m_flame = eal.load_asset(f"{PKG_MAT}/M_SC_BrazierFlame")

SLOT_MAT_MAP = {
    "cliffrock": m_cliff_rock,
    "cliffgrass": m_cliff_grass,
    "castlestone": m_castle_stone,
    "plazacobble": m_plaza_cobble,
    "oakbark": m_oak_bark,
    "oakfoliage": m_oak_foliage,
}

meshes = {}
# Reuse base terrain, flat plaza deck, sculpted fountain, and 4 dynamic TreeGen oaks from V2/V3
for n in ("SM_CoastalCliffTerrain", "SM_GrandPlazaDeck", "SM_HeroRoyalFountain",
          "SM_DynOak_01", "SM_DynOak_02", "SM_DynOak_03", "SM_DynOak_04"):
    meshes[n] = import_glb(n, pkg_root=PKG_MESH_V2, force_reimport=False)

# Import all 9 brand-new sculpted AAA 2K-PBR hero GLBs!
aaa_names = [
    "SM_AAA_CentralKeep",
    "SM_AAA_Gatehouse",
    "SM_AAA_Watchtower",
    "SM_AAA_CurtainWall",
    "SM_AAA_StoneArchBridge",
    "SM_AAA_BasaltCliff_01",
    "SM_AAA_BasaltCliff_02",
    "SM_AAA_KnightStatue",
    "SM_AAA_IronBrazier",
]
for n in aaa_names:
    meshes[n] = import_glb(n, pkg_root=PKG_MESH_AAA, force_reimport=True)

plaza_bb = meshes["SM_GrandPlazaDeck"].get_bounding_box()
Y_SIGN = 1.0 if abs(plaza_bb.max.y) >= abs(plaza_bb.min.y) else -1.0
print(f"Detected Blender->UE5 Y_SIGN = {Y_SIGN:+.1f}", flush=True)


def pt(x_m: float, y_m: float, z_m: float) -> unreal.Vector:
    return unreal.Vector(x_m * 100.0, y_m * 100.0 * Y_SIGN, z_m * 100.0)


def assign_mats_by_slot(smc):
    sm = smc.static_mesh
    if not sm:
        return
    for idx, mslot in enumerate(sm.static_materials):
        sname = str(mslot.material_slot_name).lower()
        for key, mat in SLOT_MAT_MAP.items():
            if key in sname and mat is not None:
                smc.set_material(idx, mat)
                break


def spawn_sm(label: str, mesh_key: str, loc: unreal.Vector, yaw: float = 0.0, scale=(1.0, 1.0, 1.0), keep_baked_mats: bool = True):
    actor = ell.spawn_actor_from_class(unreal.StaticMeshActor, loc, unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw))
    actor.set_actor_label(label)
    actor.set_actor_scale3d(unreal.Vector(scale[0], scale[1], scale[2]))
    smc = actor.static_mesh_component
    smc.set_static_mesh(meshes[mesh_key])
    smc.set_collision_enabled(unreal.CollisionEnabled.QUERY_AND_PHYSICS)
    smc.set_collision_profile_name("BlockAll")
    if not keep_baked_mats:
        assign_mats_by_slot(smc)
    return actor


# ---------------------------------------------------------------------------
# 1. Clear & Rebuild /Game/Factory/Maps/StormcliffKeep (V4 AAA)
# ---------------------------------------------------------------------------
print("=== Assembling StormcliffKeep V4 AAA Level ===", flush=True)
if eal.does_asset_exist(MAP_PATH):
    ell.load_level(MAP_PATH)
    for _a in list(ell.get_all_level_actors()):
        try:
            ell.destroy_actor(_a)
        except Exception:
            pass
else:
    ell.new_level(MAP_PATH)

# Base terrain core + vast animated Ocean plane (1.6km x 1.6km at Z = 0.0m)
spawn_sm("Coastal_Cliff_Core", "SM_CoastalCliffTerrain", pt(0, 0, -0.4), keep_baked_mats=False)

plane_sm = eal.load_asset("/Engine/BasicShapes/Plane")
ocean_actor = ell.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0.0, 0.0, 0.0), unreal.Rotator(0.0, 0.0, 0.0))
ocean_actor.set_actor_label("Stormcliff_Ocean_Water")
ocean_actor.set_actor_scale3d(unreal.Vector(1600.0, 1600.0, 1.0))
ocean_actor.static_mesh_component.set_static_mesh(plane_sm)
ocean_actor.static_mesh_component.set_material(0, m_ocean)
ocean_actor.static_mesh_component.set_cast_shadow(False)
ocean_actor.static_mesh_component.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)

# ---------------------------------------------------------------------------
# 2. 22 Sculpted Craggy Basalt Sea-Cliff Megastructures wrapping the ENTIRE island!
# ---------------------------------------------------------------------------
cliff_placements = [
    # West cliff wall beneath Plaza & Castle
    ("Cliff_W1", "SM_AAA_BasaltCliff_01", -34.0,   6.0, -4.0,  15.0, (1.15, 1.15, 0.82)),
    ("Cliff_W2", "SM_AAA_BasaltCliff_02", -36.0,  26.0, -4.0, 105.0, (1.20, 1.10, 0.90)),
    ("Cliff_W3", "SM_AAA_BasaltCliff_01", -39.0,  48.0, -2.0, 210.0, (1.25, 1.25, 0.98)),
    ("Cliff_W4", "SM_AAA_BasaltCliff_02", -42.0,  72.0, -2.0,  40.0, (1.30, 1.20, 1.08)),
    ("Cliff_W5", "SM_AAA_BasaltCliff_01", -36.0,  98.0, -2.0, 155.0, (1.25, 1.25, 1.02)),
    # East cliff wall beneath Plaza & Castle
    ("Cliff_E1", "SM_AAA_BasaltCliff_02",  34.0,   6.0, -4.0, 195.0, (1.15, 1.15, 0.82)),
    ("Cliff_E2", "SM_AAA_BasaltCliff_01",  36.0,  26.0, -4.0, 285.0, (1.20, 1.10, 0.88)),
    ("Cliff_E3", "SM_AAA_BasaltCliff_02",  39.0,  48.0, -2.0,  30.0, (1.25, 1.25, 1.00)),
    ("Cliff_E4", "SM_AAA_BasaltCliff_01",  42.0,  72.0, -2.0, 220.0, (1.30, 1.20, 1.06)),
    ("Cliff_E5", "SM_AAA_BasaltCliff_02",  36.0,  98.0, -2.0, 335.0, (1.25, 1.25, 1.02)),
    # South sea-gorge abutments under Plaza front & Approach cliff
    ("Cliff_S_PlzL", "SM_AAA_BasaltCliff_01", -20.0,  -4.0, -6.0,  75.0, (1.10, 1.05, 0.84)),
    ("Cliff_S_PlzR", "SM_AAA_BasaltCliff_02",  20.0,  -4.0, -6.0, 255.0, (1.10, 1.05, 0.92)),
    ("Cliff_App_L",  "SM_AAA_BasaltCliff_02", -22.0, -52.0, -5.0, 120.0, (1.15, 1.15, 0.90)),
    ("Cliff_App_R",  "SM_AAA_BasaltCliff_01",  22.0, -52.0, -5.0, 300.0, (1.15, 1.15, 0.82)),
    # Rear North cliffs behind Central Keep
    ("Cliff_N1", "SM_AAA_BasaltCliff_01", -16.0, 114.0, -2.0,  60.0, (1.35, 1.25, 1.05)),
    ("Cliff_N2", "SM_AAA_BasaltCliff_02",  16.0, 114.0, -2.0, 240.0, (1.35, 1.25, 1.12)),
    # Dramatic sea stacks & distant coastal headland formations!
    ("SeaStack_W1", "SM_AAA_BasaltCliff_02", -78.0, -18.0, -8.0,  50.0, (1.35, 1.35, 1.15)),
    ("SeaStack_W2", "SM_AAA_BasaltCliff_01", -92.0,  45.0, -8.0, 180.0, (1.45, 1.45, 1.20)),
    ("Headland_E1", "SM_AAA_BasaltCliff_01",  88.0,  20.0, -5.0, 135.0, (1.65, 1.55, 1.28)),
    ("Headland_E2", "SM_AAA_BasaltCliff_02", 104.0,  56.0, -5.0, 290.0, (1.75, 1.65, 1.38)),
    ("Headland_E3", "SM_AAA_BasaltCliff_01",  82.0,  82.0, -5.0,  20.0, (1.55, 1.55, 1.25)),
    ("SeaStack_S1", "SM_AAA_BasaltCliff_02",  62.0, -34.0, -9.0, 210.0, (1.15, 1.15, 0.95)),
]
for lbl, mkey, cx, cy, cz, cyaw, csc in cliff_placements:
    spawn_sm(lbl, mkey, pt(cx, cy, cz), yaw=cyaw, scale=csc, keep_baked_mats=True)

# ---------------------------------------------------------------------------
# 3. Sculpted 3-Arch Stone Viaduct Bridge + Walkable Plaza Deck + Fountain + Knight Statues
# ---------------------------------------------------------------------------
br_bb = meshes["SM_AAA_StoneArchBridge"].get_bounding_box()
br_dx = br_bb.max.x - br_bb.min.x
br_dy = br_bb.max.y - br_bb.min.y
br_h_m = (br_bb.max.z - br_bb.min.z) / 100.0
br_yaw = 90.0 if br_dx > br_dy else 0.0
# Place bridge so its roadway top (~85% of total bridge height) aligns cleanly with Plaza Z=20.0m!
br_z_m = 20.4 - br_h_m * 0.84
print(f"AAA Bridge dims=({br_dx/100:.1f}x{br_dy/100:.1f}x{br_h_m:.1f}m) -> yaw={br_yaw}, Z={br_z_m:.1f}m", flush=True)
spawn_sm("AAA_Stone_Arch_Bridge", "SM_AAA_StoneArchBridge", pt(0.0, -23.0, br_z_m), yaw=br_yaw, scale=(1.04, 1.04, 1.08), keep_baked_mats=True)

# Crisp cobblestone Royal Plaza deck + grand staircase
spawn_sm("Grand_Royal_Plaza", "SM_GrandPlazaDeck", pt(0, 0, 0), keep_baked_mats=False)

# Sculpted Gothic Royal Fountain centerpiece
spawn_sm("Plaza_Royal_Fountain", "SM_HeroRoyalFountain", pt(0.0, 20.0, 20.42), yaw=0.0, scale=(1.05, 1.05, 1.05), keep_baked_mats=True)

# 4 Sculpted Gothic Knight Guardian Statues framing the Plaza & Royal Staircase!
statue_specs = [
    ("Knight_Statue_FL", -11.5, 10.5, 20.0,  25.0),
    ("Knight_Statue_FR",  11.5, 10.5, 20.0, -25.0),
    ("Knight_Statue_SL", -11.8, 35.5, 20.0,  10.0),
    ("Knight_Statue_SR",  11.8, 35.5, 20.0, -10.0),
]
for lbl, sx, sy, sz, syaw in statue_specs:
    spawn_sm(lbl, "SM_AAA_KnightStatue", pt(sx, sy, sz), yaw=syaw, scale=(1.0, 1.0, 1.0), keep_baked_mats=True)

# ---------------------------------------------------------------------------
# 4. Sculpted Multi-Tier AAA Gothic Coastal Castle (Z = 27.6m)
# ---------------------------------------------------------------------------
# Monumental Twin-Tower Sculpted Gatehouse at the top of the Royal Stairs
spawn_sm("AAA_Castle_Gatehouse", "SM_AAA_Gatehouse", pt(0.0, 53.0, 27.4), yaw=0.0, scale=(1.08, 1.08, 1.08), keep_baked_mats=True)

# Auto-detect whether CurtainWall long axis is along X or Y
w_bb = meshes["SM_AAA_CurtainWall"].get_bounding_box()
w_base_yaw = 90.0 if (w_bb.max.y - w_bb.min.y) > (w_bb.max.x - w_bb.min.x) else 0.0
print(f"AAA CurtainWall base_yaw={w_base_yaw}", flush=True)

# Sculpted Curtain Walls & 6 Sculpted Octagonal Watchtowers forming the fortress ring
spawn_sm("AAA_Wall_Front_L", "SM_AAA_CurtainWall", pt(-17.0, 53.0, 27.5), yaw=w_base_yaw, scale=(1.0, 1.0, 1.05), keep_baked_mats=True)
spawn_sm("AAA_Wall_Front_R", "SM_AAA_CurtainWall", pt( 17.0, 53.0, 27.5), yaw=w_base_yaw, scale=(1.0, 1.0, 1.05), keep_baked_mats=True)
spawn_sm("AAA_Tower_Front_L", "SM_AAA_Watchtower", pt(-26.5, 53.0, 27.4), yaw=15.0, scale=(0.85, 0.85, 1.05), keep_baked_mats=True)
spawn_sm("AAA_Tower_Front_R", "SM_AAA_Watchtower", pt( 26.5, 53.0, 27.4), yaw=-15.0, scale=(0.85, 0.85, 1.05), keep_baked_mats=True)

spawn_sm("AAA_Wall_West_1", "SM_AAA_CurtainWall", pt(-27.0, 66.0, 27.5), yaw=w_base_yaw + 90.0, scale=(1.05, 1.0, 1.05), keep_baked_mats=True)
spawn_sm("AAA_Wall_East_1", "SM_AAA_CurtainWall", pt( 27.0, 66.0, 27.5), yaw=w_base_yaw - 90.0, scale=(1.05, 1.0, 1.05), keep_baked_mats=True)
spawn_sm("AAA_Tower_Mid_L", "SM_AAA_Watchtower", pt(-27.5, 76.0, 27.4), yaw=35.0, scale=(0.88, 0.88, 1.12), keep_baked_mats=True)
spawn_sm("AAA_Tower_Mid_R", "SM_AAA_Watchtower", pt( 27.5, 76.0, 27.4), yaw=-35.0, scale=(0.88, 0.88, 1.12), keep_baked_mats=True)

spawn_sm("AAA_Wall_West_2", "SM_AAA_CurtainWall", pt(-27.0, 87.0, 27.5), yaw=w_base_yaw + 90.0, scale=(1.05, 1.0, 1.05), keep_baked_mats=True)
spawn_sm("AAA_Wall_East_2", "SM_AAA_CurtainWall", pt( 27.0, 87.0, 27.5), yaw=w_base_yaw - 90.0, scale=(1.05, 1.0, 1.05), keep_baked_mats=True)
spawn_sm("AAA_Tower_Rear_L", "SM_AAA_Watchtower", pt(-25.5, 97.0, 27.4), yaw=55.0, scale=(0.92, 0.92, 1.18), keep_baked_mats=True)
spawn_sm("AAA_Tower_Rear_R", "SM_AAA_Watchtower", pt( 25.5, 97.0, 27.4), yaw=-55.0, scale=(0.92, 0.92, 1.18), keep_baked_mats=True)
spawn_sm("AAA_Wall_Rear_L", "SM_AAA_CurtainWall", pt(-14.0, 99.0, 27.5), yaw=w_base_yaw + 180.0, scale=(1.05, 1.0, 1.05), keep_baked_mats=True)
spawn_sm("AAA_Wall_Rear_R", "SM_AAA_CurtainWall", pt( 14.0, 99.0, 27.5), yaw=w_base_yaw + 180.0, scale=(1.05, 1.0, 1.05), keep_baked_mats=True)

# Soaring Sculpted Gothic Cathedral Central Keep crowning the fortress!
spawn_sm("AAA_Castle_Central_Keep", "SM_AAA_CentralKeep", pt(0.0, 81.0, 27.4), yaw=0.0, scale=(1.05, 1.05, 1.12), keep_baked_mats=True)

# ---------------------------------------------------------------------------
# 5. 16 Unique Dynamic Wind-Swaying Procedural Coastal Oaks (TreeGen)
# ---------------------------------------------------------------------------
tree_specs = [
    ("Oak_Plaza_SW", -22.0, 11.0, 19.8,  25.0, 1.02),
    ("Oak_Plaza_SE",  22.0, 11.0, 19.8, 140.0, 1.08),
    ("Oak_Plaza_NW", -22.0, 31.5, 19.8, 210.0, 1.00),
    ("Oak_Plaza_NE",  22.0, 31.5, 19.8, 315.0, 1.06),
    ("Oak_Stairs_L", -16.5, 41.0, 19.8,  65.0, 0.92),
    ("Oak_Stairs_R",  16.5, 41.0, 19.8, 255.0, 0.95),
    ("Oak_Bridge_SW", -13.5, -53.0, 19.4,  15.0, 1.12),
    ("Oak_Bridge_SE",  13.5, -53.0, 19.4, 195.0, 1.10),
    ("Oak_Approach_W", -22.0, -68.0, 19.0, 110.0, 1.18),
    ("Oak_Approach_E",  22.0, -68.0, 19.0, 290.0, 1.15),
    ("Oak_Bailey_W",  -15.5, 62.0, 27.6,  45.0, 0.90),
    ("Oak_Bailey_E",   15.5, 62.0, 27.6, 225.0, 0.92),
    ("Oak_Terrace_W", -34.5, 62.0, 26.2, 130.0, 1.05),
    ("Oak_Terrace_E",  34.5, 62.0, 26.2, 310.0, 1.08),
    ("Oak_Rear_W",    -32.5, 84.0, 26.5, 175.0, 1.08),
    ("Oak_Rear_E",     32.5, 84.0, 26.5, 355.0, 1.05),
]
for i_tree, (lbl, tx, ty, tz, tyaw, tsc) in enumerate(tree_specs):
    vkey = f"SM_DynOak_0{(i_tree % 4) + 1}"
    spawn_sm(lbl, vkey, pt(tx, ty, tz), yaw=tyaw, scale=(tsc, tsc, tsc), keep_baked_mats=False)

# ---------------------------------------------------------------------------
# 6. 10 Sculpted Wrought-Iron & Stone Fire Braziers + Warm Flickering Glow
# ---------------------------------------------------------------------------
sphere_sm = eal.load_asset("/Engine/BasicShapes/Sphere")
brazier_coords = [
    (-3.2, -36.0, 19.6), (3.2, -36.0, 19.6),
    (-3.2, -22.0, 19.6), (3.2, -22.0, 19.6),
    (-3.2,  -8.0, 19.6), (3.2,  -8.0, 19.6),
    (-8.2,  20.0, 20.0), (8.2,  20.0, 20.0),
    (-7.8,  48.5, 28.0), (7.8,  48.5, 28.0),
]
for idx, (bx, by, bz) in enumerate(brazier_coords):
    spawn_sm(f"AAA_Iron_Brazier_{idx}", "SM_AAA_IronBrazier", pt(bx, by, bz), yaw=idx * 45.0, scale=(1.0, 1.0, 1.0), keep_baked_mats=True)
    flm = ell.spawn_actor_from_class(unreal.StaticMeshActor, pt(bx, by, bz + 2.15), unreal.Rotator(0, 0, 0))
    flm.set_actor_label(f"Brazier_Flame_{idx}")
    flm.set_actor_scale3d(unreal.Vector(0.38, 0.38, 0.52))
    flm.static_mesh_component.set_static_mesh(sphere_sm)
    flm.static_mesh_component.set_material(0, m_flame)
    flm.static_mesh_component.set_cast_shadow(False)
    pl = ell.spawn_actor_from_class(unreal.PointLight, pt(bx, by, bz + 2.65), unreal.Rotator(0, 0, 0))
    pl.set_actor_label(f"Brazier_Light_{idx}")
    pl.point_light_component.set_intensity_units(unreal.LightUnits.CANDELAS)
    pl.point_light_component.set_intensity(320.0)
    pl.point_light_component.set_light_color(unreal.LinearColor(1.0, 0.60, 0.24, 1.0))
    pl.point_light_component.set_attenuation_radius(1150.0)

# Warm welcoming torchlight inside the Gatehouse Portal
gate_pl = ell.spawn_actor_from_class(unreal.PointLight, pt(0.0, 52.0, 32.5), unreal.Rotator(0, 0, 0))
gate_pl.set_actor_label("Gatehouse_Portal_Glow")
gate_pl.point_light_component.set_intensity_units(unreal.LightUnits.CANDELAS)
gate_pl.point_light_component.set_intensity(680.0)
gate_pl.point_light_component.set_light_color(unreal.LinearColor(1.0, 0.68, 0.30, 1.0))
gate_pl.point_light_component.set_attenuation_radius(1800.0)

# ---------------------------------------------------------------------------
# 7. Golden-Hour Coastal Sunset Lighting, Sky Fill, Bounce, Volumetric Clouds & Mist
# ---------------------------------------------------------------------------
sun = ell.spawn_actor_from_class(
    unreal.DirectionalLight,
    pt(0, 0, 120),
    unreal.Rotator(roll=0.0, pitch=-24.0, yaw=-132.0 if Y_SIGN < 0 else 48.0),
)
sun.set_actor_label("Golden_Hour_Sun")
dlc = sun.light_component
dlc.set_mobility(unreal.ComponentMobility.MOVABLE)
dlc.set_intensity(7.5)
dlc.set_light_color(unreal.LinearColor(1.0, 0.85, 0.64, 1.0))
dlc.set_editor_property("atmosphere_sun_light", True)
dlc.set_editor_property("enable_light_shaft_occlusion", True)
dlc.set_editor_property("enable_light_shaft_bloom", True)
dlc.set_editor_property("volumetric_scattering_intensity", 2.0)

fill_sun = ell.spawn_actor_from_class(
    unreal.DirectionalLight,
    pt(0, 0, 120),
    unreal.Rotator(roll=0.0, pitch=-38.0, yaw=48.0 if Y_SIGN < 0 else -132.0),
)
fill_sun.set_actor_label("Coastal_Sky_Fill")
flc = fill_sun.light_component
flc.set_mobility(unreal.ComponentMobility.MOVABLE)
flc.set_intensity(2.8)
flc.set_light_color(unreal.LinearColor(0.68, 0.82, 1.0, 1.0))
flc.set_cast_shadows(False)

bounce_sun = ell.spawn_actor_from_class(
    unreal.DirectionalLight,
    pt(0, 0, 120),
    unreal.Rotator(roll=0.0, pitch=62.0, yaw=0.0),
)
bounce_sun.set_actor_label("Coastal_Ground_Bounce")
blc = bounce_sun.light_component
blc.set_mobility(unreal.ComponentMobility.MOVABLE)
blc.set_intensity(2.0)
blc.set_light_color(unreal.LinearColor(0.56, 0.66, 0.72, 1.0))
blc.set_cast_shadows(False)

ell.spawn_actor_from_class(unreal.SkyAtmosphere, pt(0, 0, 0), unreal.Rotator(0, 0, 0)).set_actor_label("Coastal_SkyAtmosphere")
ell.spawn_actor_from_class(unreal.VolumetricCloud, pt(0, 0, 0), unreal.Rotator(0, 0, 0)).set_actor_label("Coastal_VolumetricClouds")

skylight = ell.spawn_actor_from_class(unreal.SkyLight, pt(0, 0, 80), unreal.Rotator(0, 0, 0))
skylight.set_actor_label("Coastal_SkyLight")
slc = skylight.light_component
slc.set_mobility(unreal.ComponentMobility.MOVABLE)
slc.set_editor_property("real_time_capture", True)
slc.set_editor_property("lower_hemisphere_is_black", False)
slc.set_editor_property("lower_hemisphere_color", unreal.LinearColor(0.24, 0.30, 0.36, 1.0))
slc.set_intensity(3.0)
slc.set_light_color(unreal.LinearColor(0.84, 0.92, 1.0, 1.0))
slc.recapture_sky()

fog = ell.spawn_actor_from_class(unreal.ExponentialHeightFog, pt(0, 0, 10), unreal.Rotator(0, 0, 0))
fog.set_actor_label("Sea_Mist_Fog")
fc = fog.component
fc.set_editor_property("fog_density", 0.0085)
fc.set_editor_property("fog_height_falloff", 0.09)
for _prop, _val in [
    ("start_distance", 6500.0),
    ("fog_inscattering_luminance", unreal.LinearColor(0.66, 0.62, 0.58, 1.0)),
    ("enable_volumetric_fog", True),
    ("volumetric_fog_scattering_distribution", 0.45),
]:
    try:
        fc.set_editor_property(_prop, _val)
    except Exception:
        pass

ppv = ell.spawn_actor_from_class(unreal.PostProcessVolume, pt(0, 0, 25), unreal.Rotator(0, 0, 0))
ppv.set_actor_label("Stormcliff_PostProcess")
ppv.set_editor_property("unbound", True)
pps = ppv.settings
pps.set_editor_property("override_auto_exposure_min_brightness", True)
pps.set_editor_property("override_auto_exposure_max_brightness", True)
pps.set_editor_property("auto_exposure_min_brightness", 0.45)
pps.set_editor_property("auto_exposure_max_brightness", 1.80)
pps.set_editor_property("override_bloom_intensity", True)
pps.set_editor_property("bloom_intensity", 0.22)

ps_yaw = 90.0 if Y_SIGN > 0 else -90.0
ps = ell.spawn_actor_from_class(unreal.PlayerStart, pt(0.0, -54.0, 22.2), unreal.Rotator(roll=0.0, pitch=0.0, yaw=ps_yaw))
ps.set_actor_label("Stormcliff_PlayerStart")

ell.save_current_level()
print(f"SAVED LEVEL V4 AAA: {MAP_PATH}", flush=True)


def capture_shot(filename: str, cam_pos: unreal.Vector, look_target: unreal.Vector, fov: float = 64.0):
    rt = unreal.RenderingLibrary.create_render_target2d(
        ell.get_editor_world(), 1280, 720,
        unreal.TextureRenderTargetFormat.RTF_RGBA8_SRGB,
    )
    rot = unreal.MathLibrary.find_look_at_rotation(cam_pos, look_target)
    cap = ell.spawn_actor_from_class(unreal.SceneCapture2D, cam_pos, rot)
    cc = cap.capture_component2d
    cc.texture_target = rt
    cc.fov_angle = fov
    cc.capture_source = unreal.SceneCaptureSource.SCS_FINAL_COLOR_LDR
    cc.set_editor_property("capture_every_frame", False)
    cc.set_editor_property("capture_on_movement", False)
    cc.capture_scene()
    unreal.RenderingLibrary.export_render_target(ell.get_editor_world(), rt, PROOF_DIR, filename)
    ell.destroy_actor(cap)
    print(f"CAPTURED PROOF V4: {os.path.join(PROOF_DIR, filename)}", flush=True)


capture_shot("sc_v4_01_overview.png", pt(-72.0, -76.0, 58.0), pt(0.0, 32.0, 28.0), fov=60.0)
capture_shot("sc_v4_02_plaza_castle.png", pt(-14.0, -2.0, 26.5), pt(1.0, 42.0, 30.0), fov=64.0)
capture_shot("sc_v4_03_bridge_cliffs.png", pt(48.0, -48.0, 19.0), pt(-2.0, 16.0, 26.0), fov=62.0)

print("ALL_STORMCLIFF_V4_AAA_DONE", flush=True)
