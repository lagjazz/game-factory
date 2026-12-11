"""Upgrade StormcliffKeep with Full Procedural Wind-Animated Botanical Ecosystem (V5 Flora Pass).

Populates /Game/Factory/Maps/StormcliffKeep with:
  - 16 Towering Ancient Coastal Oaks (24m-28m tall, 4 unique TreeGen seeds, 1,248 curved oak leaf cards each)
  - 30 Flowering Coastal Shrubs / Bushes (3 unique PlantGen seeds)
  - 44 Wind-Swept Coastal Highland Grass & Fern Clumps (2 unique PlantGen seeds)
  - 8 Cascading Castle Ivy Vines draping over stone balustrades & grand staircase walls
All driven by UE 5.8 Masked TwoSidedFoliage + real-time GPU WorldPositionOffset coastal wind shaders!
"""
import math
import os
import random
import unreal

MESH_DIR = "/mnt/ai/game-factory-data/ue5-stormcliff/meshes"
TEX_DIR = "/mnt/ai/game-factory-data/ue5-stormcliff/textures"
PROOF_DIR = "/mnt/ai/game-factory-data/ue5-stormcliff/proof"
os.makedirs(PROOF_DIR, exist_ok=True)

PKG_FLORA = "/Game/Factory/Stormcliff/MeshesFlora"
PKG_TEX = "/Game/Factory/Stormcliff/Textures"
PKG_MAT = "/Game/Factory/Stormcliff/Materials"
MAP_PATH = "/Game/Factory/Maps/StormcliffKeep"

asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
eal = unreal.EditorAssetLibrary
ell = unreal.EditorLevelLibrary
mel = unreal.MaterialEditingLibrary
sm_sub = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)


def import_texture(src_path: str, asset_name: str):
    pkg = f"{PKG_TEX}/{asset_name}"
    if eal.does_asset_exist(pkg):
        return eal.load_asset(pkg)
    task = unreal.AssetImportTask()
    task.filename = src_path
    task.destination_path = PKG_TEX
    task.destination_name = asset_name
    task.replace_existing = True
    task.automated = True
    task.save = True
    asset_tools.import_asset_tasks([task])
    tex = eal.load_asset(pkg)
    tex.set_editor_property("srgb", True)
    eal.save_asset(pkg)
    return tex


def import_glb(glb_name: str):
    src = os.path.join(MESH_DIR, f"{glb_name}.glb")
    dst_dir = f"{PKG_FLORA}/{glb_name}"
    if eal.does_directory_exist(dst_dir):
        eal.delete_directory(dst_dir)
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
            ns = obj.get_editor_property("nanite_settings")
            if ns.enabled:
                ns.enabled = False
                sm_sub.set_nanite_settings(obj, ns, apply_changes=True)
                eal.save_asset(obj.get_path_name())
            return obj
    raise RuntimeError(f"No StaticMesh found after importing {src}")


def build_wind_foliage_mat(mat_name: str, tex_rgba, sway_cm: float, flutter_cm: float, speed: float, ss_rgb):
    pkg = f"{PKG_MAT}/{mat_name}"
    if eal.does_asset_exist(pkg):
        eal.delete_asset(pkg)
    mat = asset_tools.create_asset(mat_name, PKG_MAT, unreal.Material, unreal.MaterialFactoryNew())
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
    mat.set_editor_property("two_sided", True)
    mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
    mat.set_editor_property("opacity_mask_clip_value", 0.35)

    s_rgba = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -520, -180)
    s_rgba.texture = tex_rgba
    s_rgba.sampler_type = unreal.MaterialSamplerType.SAMPLERTYPE_COLOR
    mel.connect_material_property(s_rgba, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(s_rgba, "A", unreal.MaterialProperty.MP_OPACITY_MASK)

    c_ss = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -520, 80)
    c_ss.set_editor_property("constant", unreal.LinearColor(ss_rgb[0], ss_rgb[1], ss_rgb[2], 1.0))
    mul_ss = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -240, 40)
    mel.connect_material_expressions(s_rgba, "RGB", mul_ss, "A")
    mel.connect_material_expressions(c_ss, "", mul_ss, "B")
    mel.connect_material_property(mul_ss, "", unreal.MaterialProperty.MP_SUBSURFACE_COLOR)

    c_rgh = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -240, 220)
    c_rgh.set_editor_property("r", 0.56)
    mel.connect_material_property(c_rgh, "", unreal.MaterialProperty.MP_ROUGHNESS)

    # Real-time GPU coastal wind wave driven by Vertex Color (R=height, G=tip flutter, B=phase)
    vcol = mel.create_material_expression(mat, unreal.MaterialExpressionVertexColor, -980, 420)
    t_node = mel.create_material_expression(mat, unreal.MaterialExpressionTime, -980, 620)
    c_spd = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -980, 720)
    c_spd.set_editor_property("r", speed)
    mul_t = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -780, 620)
    mel.connect_material_expressions(t_node, "", mul_t, "A")
    mel.connect_material_expressions(c_spd, "", mul_t, "B")

    c_tau = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -780, 740)
    c_tau.set_editor_property("r", 6.28)
    mul_ph = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -600, 680)
    mel.connect_material_expressions(vcol, "B", mul_ph, "A")
    mel.connect_material_expressions(c_tau, "", mul_ph, "B")

    add_ang = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, -440, 620)
    mel.connect_material_expressions(mul_t, "", add_ang, "A")
    mel.connect_material_expressions(mul_ph, "", add_ang, "B")
    sin_w = mel.create_material_expression(mat, unreal.MaterialExpressionSine, -300, 620)
    mel.connect_material_expressions(add_ang, "", sin_w, "")

    c_sw = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -780, 380)
    c_sw.set_editor_property("r", sway_cm)
    mul_r = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -560, 380)
    mel.connect_material_expressions(vcol, "R", mul_r, "A")
    mel.connect_material_expressions(c_sw, "", mul_r, "B")

    c_fl = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -780, 480)
    c_fl.set_editor_property("r", flutter_cm)
    mul_g = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -560, 480)
    mel.connect_material_expressions(vcol, "G", mul_g, "A")
    mel.connect_material_expressions(c_fl, "", mul_g, "B")

    amp = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, -380, 420)
    mel.connect_material_expressions(mul_r, "", amp, "A")
    mel.connect_material_expressions(mul_g, "", amp, "B")

    disp = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -200, 500)
    mel.connect_material_expressions(amp, "", disp, "A")
    mel.connect_material_expressions(sin_w, "", disp, "B")

    c_dir = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -200, 640)
    c_dir.set_editor_property("constant", unreal.LinearColor(1.0, 0.45, 0.22, 1.0))
    wpo = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -40, 540)
    mel.connect_material_expressions(disp, "", wpo, "A")
    mel.connect_material_expressions(c_dir, "", wpo, "B")
    mel.connect_material_property(wpo, "", unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET)

    mel.recompile_material(mat)
    eal.save_asset(pkg)
    return mat


print("=== Importing Bush & Grass RGBA Textures + Building Wind Foliage Shaders ===", flush=True)
t_bush = import_texture(os.path.join(TEX_DIR, "bush_flowers_rgba.png"), "T_SC_BushFlowers_RGBA")
t_grass = import_texture(os.path.join(TEX_DIR, "coastal_grass_fern_rgba.png"), "T_SC_CoastalGrass_RGBA")

m_oak_bark = eal.load_asset(f"{PKG_MAT}/M_SC_OakBark")
m_oak_leaf = eal.load_asset(f"{PKG_MAT}/M_SC_DynOakLeaf")
m_bush_leaf = build_wind_foliage_mat("M_SC_DynBushLeaf", t_bush, sway_cm=6.0, flutter_cm=5.5, speed=2.1, ss_rgb=(0.38, 0.52, 0.16))
m_grass_leaf = build_wind_foliage_mat("M_SC_DynGrassLeaf", t_grass, sway_cm=4.0, flutter_cm=11.0, speed=2.8, ss_rgb=(0.45, 0.60, 0.18))

print("=== Importing 11 Procedural Flora GLBs ===", flush=True)
flora_meshes = {}
for n in [
    "SM_ToweringOak_01", "SM_ToweringOak_02", "SM_ToweringOak_03", "SM_ToweringOak_04",
    "SM_CoastalBush_01", "SM_CoastalBush_02", "SM_CoastalBush_03",
    "SM_CoastalGrass_01", "SM_CoastalGrass_02",
    "SM_CastleIvy_01", "SM_CastleIvy_02",
]:
    flora_meshes[n] = import_glb(n)

SLOT_MAP = {
    "oakbark": m_oak_bark,
    "oakfoliage": m_oak_leaf,
    "bushfoliage": m_bush_leaf,
    "grassfoliage": m_grass_leaf,
}

ell.load_level(MAP_PATH)

# Remove old trees & flora actors before repopulating
for a in list(ell.get_all_level_actors()):
    lbl = a.get_actor_label()
    if any(lbl.startswith(p) for p in ("Oak_", "Towering_Oak_", "Coastal_Bush_", "Coastal_Grass_", "Castle_Ivy_")):
        ell.destroy_actor(a)

Y_SIGN = -1.0
def pt(x_m, y_m, z_m):
    return unreal.Vector(x_m * 100.0, y_m * 100.0 * Y_SIGN, z_m * 100.0)


def spawn_flora(label, mkey, x_m, y_m, z_m, yaw, scale=(1.0, 1.0, 1.0), no_collision=False):
    actor = ell.spawn_actor_from_class(unreal.StaticMeshActor, pt(x_m, y_m, z_m), unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw))
    actor.set_actor_label(label)
    actor.set_actor_scale3d(unreal.Vector(scale[0], scale[1], scale[2]))
    smc = actor.static_mesh_component
    smc.set_static_mesh(flora_meshes[mkey])
    if no_collision:
        smc.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
    else:
        smc.set_collision_enabled(unreal.CollisionEnabled.QUERY_AND_PHYSICS)
        smc.set_collision_profile_name("BlockAll")
    for idx, mslot in enumerate(smc.static_mesh.static_materials):
        sn = str(mslot.material_slot_name).lower()
        for k, mat in SLOT_MAP.items():
            if k in sn and mat is not None:
                smc.set_material(idx, mat)
                break
    return actor


# 1. 16 Towering Ancient Coastal Oaks (24m-28m tall! Majestic scale next to the 52m cathedral keep!)
towering_oak_specs = [
    ("Towering_Oak_Plaza_SW", -23.5, 10.5, 19.7,  25.0, 1.02),
    ("Towering_Oak_Plaza_SE",  23.5, 10.5, 19.7, 140.0, 1.08),
    ("Towering_Oak_Plaza_NW", -23.5, 33.0, 19.7, 210.0, 1.00),
    ("Towering_Oak_Plaza_NE",  23.5, 33.0, 19.7, 315.0, 1.05),
    ("Towering_Oak_Stairs_L", -17.5, 42.5, 19.7,  65.0, 0.88),
    ("Towering_Oak_Stairs_R",  17.5, 42.5, 19.7, 255.0, 0.90),
    ("Towering_Oak_Bridge_SW", -14.5, -54.0, 19.4,  15.0, 1.05),
    ("Towering_Oak_Bridge_SE",  14.5, -54.0, 19.4, 195.0, 1.02),
    ("Towering_Oak_App_W",     -24.0, -70.0, 19.0, 110.0, 1.15),
    ("Towering_Oak_App_E",      24.0, -70.0, 19.0, 290.0, 1.12),
    ("Towering_Oak_Bailey_W",  -16.5, 62.0, 27.6,  45.0, 0.85),
    ("Towering_Oak_Bailey_E",   16.5, 62.0, 27.6, 225.0, 0.88),
    ("Towering_Oak_Terr_W",    -35.5, 62.0, 26.2, 130.0, 0.98),
    ("Towering_Oak_Terr_E",     35.5, 62.0, 26.2, 310.0, 1.02),
    ("Towering_Oak_Rear_W",    -33.5, 86.0, 26.5, 175.0, 1.05),
    ("Towering_Oak_Rear_E",     33.5, 86.0, 26.5, 355.0, 1.02),
]
for i, (lbl, x, y, z, yaw, sc) in enumerate(towering_oak_specs):
    spawn_flora(lbl, f"SM_ToweringOak_0{(i % 4) + 1}", x, y, z, yaw, scale=(sc, sc, sc))

# 2. 30 Lush Flowering Coastal Bushes framing Plaza Balustrades, Fountain Base, Statues & Castle Walls!
rng = random.Random(909)
bush_coords = [
    # Along West & East Plaza Balustrades
    (-27.2,  5.0, 19.9), (-27.2, 16.0, 19.9), (-27.2, 26.5, 19.9), (-27.2, 38.5, 19.9), (-27.2, 44.5, 19.9),
    ( 27.2,  5.0, 19.9), ( 27.2, 16.0, 19.9), ( 27.2, 26.5, 19.9), ( 27.2, 38.5, 19.9), ( 27.2, 44.5, 19.9),
    # South Plaza Balustrade flanking Bridge entrance
    (-19.5,  2.4, 19.9), (-11.5,  2.4, 19.9), ( 11.5,  2.4, 19.9), ( 19.5,  2.4, 19.9),
    # Accent shrubs around the Royal Fountain & Knight Statues
    (-13.8, 10.5, 19.9), ( 13.8, 10.5, 19.9), (-13.8, 35.5, 19.9), ( 13.8, 35.5, 19.9),
    # Flanking the Grand Staircase walls
    (-11.8, 41.5, 19.9), ( 11.8, 41.5, 19.9), (-11.8, 46.0, 19.9), ( 11.8, 46.0, 19.9),
    # Upper Castle Terrace flanking the Gatehouse & Curtain Walls
    (-14.0, 50.5, 27.9), ( 14.0, 50.5, 27.9), (-22.0, 50.5, 27.9), ( 22.0, 50.5, 27.9),
    # Southern Approach Bridgehead
    (-9.0, -49.5, 19.6), ( 9.0, -49.5, 19.6), (-18.0, -56.0, 19.5), ( 18.0, -56.0, 19.5),
]
for i, (bx, by, bz) in enumerate(bush_coords):
    sc = rng.uniform(0.85, 1.25)
    spawn_flora(f"Coastal_Bush_{i:02d}", f"SM_CoastalBush_0{(i % 3) + 1}", bx, by, bz, rng.uniform(0, 360), scale=(sc, sc, sc), no_collision=True)

# 3. 44 Wind-Swept Coastal Highland Grass & Fern Clumps along plaza edges, tree roots & cliff rims!
grass_coords = []
# Clusters around the 4 Plaza Towering Oak root bases & balustrades
for ox, oy in [(-23.5, 10.5), (23.5, 10.5), (-23.5, 33.0), (23.5, 33.0), (-17.5, 42.5), (17.5, 42.5)]:
    for k in range(3):
        ang = rng.uniform(0, 6.28)
        r = rng.uniform(2.4, 4.2)
        grass_coords.append((ox + math.cos(ang) * r, oy + math.sin(ang) * r, 19.95))
# Along balustrade edges & stair corners
for gx, gy in [
    (-28.0, 10.0), (-28.0, 21.0), (-28.0, 32.0), (-28.0, 42.0),
    ( 28.0, 10.0), ( 28.0, 21.0), ( 28.0, 32.0), ( 28.0, 42.0),
    (-15.0,  1.8), ( -8.0,  1.8), (  8.0,  1.8), ( 15.0,  1.8),
    (-10.8, 37.5), ( 10.8, 37.5), (-10.8, 44.0), ( 10.8, 44.0),
]:
    grass_coords.append((gx, gy, 19.95))
# Approach headland & cliff grass tufts
for gx, gy in [
    (-8.0, -52.0), (8.0, -52.0), (-12.0, -58.0), (12.0, -58.0),
    (-16.0, -64.0), (16.0, -64.0), (-7.0, -62.0), (7.0, -62.0),
    (-19.0, 50.5), (19.0, 50.5),
]:
    grass_coords.append((gx, gy, 19.5 if gy < 0 else 27.95))

for i, (gx, gy, gz) in enumerate(grass_coords):
    sc = rng.uniform(0.85, 1.35)
    spawn_flora(f"Coastal_Grass_{i:02d}", f"SM_CoastalGrass_0{(i % 2) + 1}", gx, gy, gz, rng.uniform(0, 360), scale=(sc, sc, sc), no_collision=True)

# 4. 8 Cascading Castle Ivy Vines draping over Plaza Cliff Balustrades & Grand Staircase Side Walls!
ivy_specs = [
    ("Castle_Ivy_01", -29.8, 14.0, 20.8,  90.0),
    ("Castle_Ivy_02", -29.8, 28.0, 20.8,  90.0),
    ("Castle_Ivy_03",  29.8, 14.0, 20.8, -90.0),
    ("Castle_Ivy_04",  29.8, 28.0, 20.8, -90.0),
    ("Castle_Ivy_05", -18.0,  0.2, 20.8,   0.0),
    ("Castle_Ivy_06",  18.0,  0.2, 20.8,   0.0),
    ("Castle_Ivy_07", -10.5, 43.0, 28.2,  90.0),
    ("Castle_Ivy_08",  10.5, 43.0, 28.2, -90.0),
]
for i, (lbl, ix, iy, iz, iyaw) in enumerate(ivy_specs):
    spawn_flora(lbl, f"SM_CastleIvy_0{(i % 2) + 1}", ix, iy, iz, iyaw, scale=(1.0, 1.0, 1.0), no_collision=True)

ell.save_current_level()
print("SAVED LEVEL V5 FLORA ECOSYSTEM!", flush=True)


def capture_shot(filename, cam_pos, look_target, fov=64.0):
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
    print(f"CAPTURED_V5_FLORA: {os.path.join(PROOF_DIR, filename)}", flush=True)


capture_shot("sc_v5_01_overview.png", pt(-74.0, -78.0, 60.0), pt(0.0, 32.0, 28.0), fov=60.0)
capture_shot("sc_v5_02_plaza_flora.png", pt(-14.0, -2.0, 26.5), pt(1.0, 42.0, 30.0), fov=64.0)
capture_shot("sc_v5_03_bridge_oaks.png", pt(48.0, -48.0, 19.0), pt(-2.0, 16.0, 26.0), fov=62.0)
print("V5_FLORA_COMPLETE", flush=True)
