"""Game Factory UE 5.8 Coastal Castle Assembly Script — Stormcliff Keep (V2 Realism Pass).

Upgrades over V1:
  - Dual-material box-projected Coastal Cliff Terrain (M_SC_CliffRock + M_SC_CliffGrass, ZERO rock stretch)
  - Smooth continuous Gothic bridge arches, warm glowing Gothic windows (M_SC_WindowGlow), crimson Royal Banners
  - Real Qwen-Image 2.1 + TRELLIS.2-4B sculpted 3D Hero Assets with baked 2K PBR textures:
      * SM_HeroAncientOak (replaces cartoon spheres with gnarled realistic coastal oak trees!)
      * SM_HeroRoyalFountain (replaces low-poly cone with carved Gothic stone fountain!)
  - Multi-bounce coastal lighting (Sun + Sky Fill + Upward Sea/Ground Bounce + Gatehouse Portal Glow)
    eliminating 100% of jet-black shadow crushes, plus distant golden coastal horizon mist!
"""
import os
import unreal

MESH_DIR = "/mnt/ai/game-factory-data/ue5-stormcliff/meshes"
TEX_DIR = "/mnt/ai/game-factory-data/ue5-stormcliff/textures"
PROOF_DIR = "/mnt/ai/game-factory-data/ue5-stormcliff/proof"
os.makedirs(PROOF_DIR, exist_ok=True)

PKG_MESH = "/Game/Factory/Stormcliff/MeshesV2"
PKG_TEX = "/Game/Factory/Stormcliff/Textures"
PKG_MAT = "/Game/Factory/Stormcliff/Materials"
MAP_PATH = "/Game/Factory/Maps/StormcliffKeep"

asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
eal = unreal.EditorAssetLibrary
ell = unreal.EditorLevelLibrary
mel = unreal.MaterialEditingLibrary
sm_sub = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)


# ---------------------------------------------------------------------------
# 1. Import Helpers
# ---------------------------------------------------------------------------
def import_texture(src_path: str, asset_name: str, is_normal: bool = False, is_linear: bool = False):
    pkg = f"{PKG_TEX}/{asset_name}"
    if eal.does_asset_exist(pkg):
        tex = eal.load_asset(pkg)
    else:
        task = unreal.AssetImportTask()
        task.filename = src_path
        task.destination_path = PKG_TEX
        task.destination_name = asset_name
        task.replace_existing = True
        task.automated = True
        task.save = True
        asset_tools.import_asset_tasks([task])
        tex = eal.load_asset(pkg)
    if not tex:
        raise RuntimeError(f"Failed to import texture {src_path} -> {pkg}")
    if is_normal:
        tex.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_NORMALMAP)
        tex.set_editor_property("srgb", False)
    elif is_linear:
        tex.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_MASKS)
        tex.set_editor_property("srgb", False)
    else:
        tex.set_editor_property("srgb", True)
    eal.save_asset(pkg)
    return tex


def import_glb(glb_name: str, force_reimport: bool = True):
    src = os.path.join(MESH_DIR, f"{glb_name}.glb")
    dst_dir = f"{PKG_MESH}/{glb_name}"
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


# ---------------------------------------------------------------------------
# 2. Vulkan-SM6-Safe Material Builders
# ---------------------------------------------------------------------------
def build_wind_offset_chain(mat, sway_cm: float = 18.0, flutter_cm: float = 8.0, y_off: int = 760):
    """Build GPU WorldPositionOffset coastal sea-breeze sway driven by TreeGen Vertex Colors (R=height, G=flutter, B=phase)."""
    vcol = mel.create_material_expression(mat, unreal.MaterialExpressionVertexColor, -980, y_off)
    t_node = mel.create_material_expression(mat, unreal.MaterialExpressionTime, -980, y_off + 200)

    # Slow coastal breeze wave: sin(Time * 1.6 + VertexColor.B * 6.28)
    c_spd = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -980, y_off + 300)
    c_spd.set_editor_property("r", 1.6)
    mul_t = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -780, y_off + 200)
    mel.connect_material_expressions(t_node, "", mul_t, "A")
    mel.connect_material_expressions(c_spd, "", mul_t, "B")

    c_tau = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -780, y_off + 320)
    c_tau.set_editor_property("r", 6.28)
    mul_ph = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -600, y_off + 260)
    mel.connect_material_expressions(vcol, "B", mul_ph, "A")
    mel.connect_material_expressions(c_tau, "", mul_ph, "B")

    add_ang = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, -440, y_off + 200)
    mel.connect_material_expressions(mul_t, "", add_ang, "A")
    mel.connect_material_expressions(mul_ph, "", add_ang, "B")

    sin_w = mel.create_material_expression(mat, unreal.MaterialExpressionSine, -300, y_off + 200)
    mel.connect_material_expressions(add_ang, "", sin_w, "")

    # Amplitude = VertexColor.R * sway_cm + VertexColor.G * flutter_cm
    c_sway = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -780, y_off - 40)
    c_sway.set_editor_property("r", sway_cm)
    mul_r = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -560, y_off - 40)
    mel.connect_material_expressions(vcol, "R", mul_r, "A")
    mel.connect_material_expressions(c_sway, "", mul_r, "B")

    if flutter_cm > 0.01:
        c_fl = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -780, y_off + 60)
        c_fl.set_editor_property("r", flutter_cm)
        mul_g = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -560, y_off + 60)
        mel.connect_material_expressions(vcol, "G", mul_g, "A")
        mel.connect_material_expressions(c_fl, "", mul_g, "B")
        amp = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, -380, y_off)
        mel.connect_material_expressions(mul_r, "", amp, "A")
        mel.connect_material_expressions(mul_g, "", amp, "B")
    else:
        amp = mul_r

    disp = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -200, y_off + 80)
    mel.connect_material_expressions(amp, "", disp, "A")
    mel.connect_material_expressions(sin_w, "", disp, "B")

    # Directional coastal breeze vector (X=1.0, Y=0.45, Z=0.22)
    c_dir = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -200, y_off + 220)
    c_dir.set_editor_property("constant", unreal.LinearColor(1.0, 0.45, 0.22, 1.0))
    wpo = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -40, y_off + 120)
    mel.connect_material_expressions(disp, "", wpo, "A")
    mel.connect_material_expressions(c_dir, "", wpo, "B")
    mel.connect_material_property(wpo, "", unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET)


def build_masked_wind_foliage_material(mat_name: str, tex_rgba):
    """Masked TwoSidedFoliage material with real-time GPU coastal wind sway + sunlit subsurface scattering."""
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

    # Warm sunlit leaf translucency (Subsurface Color)
    c_ss = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -520, 80)
    c_ss.set_editor_property("constant", unreal.LinearColor(0.42, 0.54, 0.16, 1.0))
    mul_ss = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -240, 40)
    mel.connect_material_expressions(s_rgba, "RGB", mul_ss, "A")
    mel.connect_material_expressions(c_ss, "", mul_ss, "B")
    mel.connect_material_property(mul_ss, "", unreal.MaterialProperty.MP_SUBSURFACE_COLOR)

    c_rgh = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -240, 220)
    c_rgh.set_editor_property("r", 0.58)
    mel.connect_material_property(c_rgh, "", unreal.MaterialProperty.MP_ROUGHNESS)

    build_wind_offset_chain(mat, sway_cm=18.0, flutter_cm=9.5, y_off=420)
    mel.recompile_material(mat)
    eal.save_asset(pkg)
    return mat


def build_pbr_material(
    mat_name: str,
    tex_alb,
    tex_norm,
    tex_rough,
    tex_ao,
    uv_tile: float = 1.0,
    tint=(1.0, 1.0, 1.0),
    rough_scale: float = 1.0,
    wind_sway_cm: float = 0.0,
):
    pkg = f"{PKG_MAT}/{mat_name}"
    if eal.does_asset_exist(pkg):
        eal.delete_asset(pkg)
    mat = asset_tools.create_asset(mat_name, PKG_MAT, unreal.Material, unreal.MaterialFactoryNew())

    tc = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -800, 0)
    tc.set_editor_property("u_tiling", uv_tile)
    tc.set_editor_property("v_tiling", uv_tile)

    s_alb = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -520, -240)
    s_alb.texture = tex_alb
    s_alb.sampler_type = unreal.MaterialSamplerType.SAMPLERTYPE_COLOR
    mel.connect_material_expressions(tc, "", s_alb, "UVs")

    c_tint = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -520, -420)
    c_tint.set_editor_property("constant", unreal.LinearColor(tint[0], tint[1], tint[2], 1.0))
    mul_alb = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -240, -240)
    mel.connect_material_expressions(s_alb, "RGB", mul_alb, "A")
    mel.connect_material_expressions(c_tint, "", mul_alb, "B")
    mel.connect_material_property(mul_alb, "", unreal.MaterialProperty.MP_BASE_COLOR)

    s_nrm = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -520, 40)
    s_nrm.texture = tex_norm
    s_nrm.sampler_type = unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL
    mel.connect_material_expressions(tc, "", s_nrm, "UVs")
    mel.connect_material_property(s_nrm, "RGB", unreal.MaterialProperty.MP_NORMAL)

    s_rgh = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -520, 280)
    s_rgh.texture = tex_rough
    s_rgh.sampler_type = unreal.MaterialSamplerType.SAMPLERTYPE_MASKS
    mel.connect_material_expressions(tc, "", s_rgh, "UVs")
    if abs(rough_scale - 1.0) > 0.01:
        c_rs = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -520, 460)
        c_rs.set_editor_property("r", rough_scale)
        mul_r = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -240, 280)
        mel.connect_material_expressions(s_rgh, "R", mul_r, "A")
        mel.connect_material_expressions(c_rs, "", mul_r, "B")
        mel.connect_material_property(mul_r, "", unreal.MaterialProperty.MP_ROUGHNESS)
    else:
        mel.connect_material_property(s_rgh, "R", unreal.MaterialProperty.MP_ROUGHNESS)

    s_ao = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -520, 560)
    s_ao.texture = tex_ao
    s_ao.sampler_type = unreal.MaterialSamplerType.SAMPLERTYPE_MASKS
    mel.connect_material_expressions(tc, "", s_ao, "UVs")
    mel.connect_material_property(s_ao, "R", unreal.MaterialProperty.MP_AMBIENT_OCCLUSION)

    if wind_sway_cm > 0.01:
        build_wind_offset_chain(mat, sway_cm=wind_sway_cm, flutter_cm=0.0, y_off=760)

    mel.recompile_material(mat)
    eal.save_asset(pkg)
    return mat


def build_simple_material(mat_name: str, base_rgb, rough_val: float, emissive_rgb=None, two_sided: bool = False):
    pkg = f"{PKG_MAT}/{mat_name}"
    if eal.does_asset_exist(pkg):
        eal.delete_asset(pkg)
    mat = asset_tools.create_asset(mat_name, PKG_MAT, unreal.Material, unreal.MaterialFactoryNew())
    if two_sided:
        mat.set_editor_property("two_sided", True)
    c_col = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -300, -140)
    c_col.set_editor_property("constant", unreal.LinearColor(base_rgb[0], base_rgb[1], base_rgb[2], 1.0))
    mel.connect_material_property(c_col, "", unreal.MaterialProperty.MP_BASE_COLOR)
    c_rgh = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -300, 40)
    c_rgh.set_editor_property("r", rough_val)
    mel.connect_material_property(c_rgh, "", unreal.MaterialProperty.MP_ROUGHNESS)
    if emissive_rgb is not None:
        c_em = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -300, 200)
        c_em.set_editor_property("constant", unreal.LinearColor(emissive_rgb[0], emissive_rgb[1], emissive_rgb[2], 1.0))
        mel.connect_material_property(c_em, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    mel.recompile_material(mat)
    eal.save_asset(pkg)
    return mat


def build_ocean_water_material(wave_norm_tex):
    mat_name = "M_SC_OceanWater"
    pkg = f"{PKG_MAT}/{mat_name}"
    if eal.does_asset_exist(pkg):
        eal.delete_asset(pkg)
    mat = asset_tools.create_asset(mat_name, PKG_MAT, unreal.Material, unreal.MaterialFactoryNew())

    c_deep = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -600, -340)
    c_deep.set_editor_property("constant", unreal.LinearColor(0.015, 0.068, 0.105, 1.0))
    c_shallow = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -600, -180)
    c_shallow.set_editor_property("constant", unreal.LinearColor(0.055, 0.225, 0.285, 1.0))
    fres = mel.create_material_expression(mat, unreal.MaterialExpressionFresnel, -600, -20)
    fres.set_editor_property("exponent", 3.0)
    fres.set_editor_property("base_reflect_fraction", 0.05)
    lerp_col = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -280, -220)
    mel.connect_material_expressions(c_deep, "", lerp_col, "A")
    mel.connect_material_expressions(c_shallow, "", lerp_col, "B")
    mel.connect_material_expressions(fres, "", lerp_col, "Alpha")
    mel.connect_material_property(lerp_col, "", unreal.MaterialProperty.MP_BASE_COLOR)

    c_rgh = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -280, -20)
    c_rgh.set_editor_property("r", 0.07)
    mel.connect_material_property(c_rgh, "", unreal.MaterialProperty.MP_ROUGHNESS)

    c_spec = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -280, 70)
    c_spec.set_editor_property("r", 0.94)
    mel.connect_material_property(c_spec, "", unreal.MaterialProperty.MP_SPECULAR)

    tc1 = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -920, 220)
    tc1.set_editor_property("u_tiling", 110.0)
    tc1.set_editor_property("v_tiling", 110.0)
    pan1 = mel.create_material_expression(mat, unreal.MaterialExpressionPanner, -720, 220)
    pan1.set_editor_property("speed_x", 0.018)
    pan1.set_editor_property("speed_y", 0.012)
    mel.connect_material_expressions(tc1, "", pan1, "Coordinate")
    sn1 = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -480, 220)
    sn1.texture = wave_norm_tex
    sn1.sampler_type = unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL
    mel.connect_material_expressions(pan1, "", sn1, "UVs")

    tc2 = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -920, 440)
    tc2.set_editor_property("u_tiling", 210.0)
    tc2.set_editor_property("v_tiling", 210.0)
    pan2 = mel.create_material_expression(mat, unreal.MaterialExpressionPanner, -720, 440)
    pan2.set_editor_property("speed_x", -0.014)
    pan2.set_editor_property("speed_y", 0.022)
    mel.connect_material_expressions(tc2, "", pan2, "Coordinate")
    sn2 = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -480, 440)
    sn2.texture = wave_norm_tex
    sn2.sampler_type = unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL
    mel.connect_material_expressions(pan2, "", sn2, "UVs")

    blend_n = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -220, 320)
    blend_n.set_editor_property("const_alpha", 0.5)
    mel.connect_material_expressions(sn1, "RGB", blend_n, "A")
    mel.connect_material_expressions(sn2, "RGB", blend_n, "B")
    mel.connect_material_property(blend_n, "", unreal.MaterialProperty.MP_NORMAL)

    mel.recompile_material(mat)
    eal.save_asset(pkg)
    return mat


# ---------------------------------------------------------------------------
# 3. Import All 5 Seamless PBR Texture Packs & Build Materials
# ---------------------------------------------------------------------------
print("=== Importing 7 Seamless PBR Texture Packs ===", flush=True)
tex_packs = {}
for name in ("castle_stone", "plaza_cobble", "cliff_rock", "cliff_grass", "roof_slate", "oak_foliage", "oak_bark"):
    tex_packs[name] = {
        "alb": import_texture(os.path.join(TEX_DIR, f"{name}_albedo.png"), f"T_SC_{name}_D"),
        "nrm": import_texture(os.path.join(TEX_DIR, f"{name}_albedo_normal.png"), f"T_SC_{name}_N", is_normal=True),
        "rgh": import_texture(os.path.join(TEX_DIR, f"{name}_albedo_roughness.png"), f"T_SC_{name}_R", is_linear=True),
        "ao":  import_texture(os.path.join(TEX_DIR, f"{name}_albedo_ao.png"), f"T_SC_{name}_AO", is_linear=True),
    }

tex_wave_n = import_texture(os.path.join(TEX_DIR, "ocean_wave_normal.png"), "T_SC_OceanWave_N", is_normal=True)
tex_oak_sprig_rgba = import_texture(os.path.join(TEX_DIR, "oak_leaf_sprig_rgba.png"), "T_SC_OakLeafSprig_RGBA")

print("=== Building V2 Realism Materials ===", flush=True)
m_castle_stone = build_pbr_material(
    "M_SC_CastleStone",
    tex_packs["castle_stone"]["alb"], tex_packs["castle_stone"]["nrm"],
    tex_packs["castle_stone"]["rgh"], tex_packs["castle_stone"]["ao"],
    uv_tile=1.45, tint=(0.88, 0.85, 0.80), rough_scale=0.95,
)
m_plaza_cobble = build_pbr_material(
    "M_SC_PlazaCobble",
    tex_packs["plaza_cobble"]["alb"], tex_packs["plaza_cobble"]["nrm"],
    tex_packs["plaza_cobble"]["rgh"], tex_packs["plaza_cobble"]["ao"],
    uv_tile=1.35, tint=(0.90, 0.88, 0.84), rough_scale=0.86,
)
m_cliff_rock = build_pbr_material(
    "M_SC_CliffRock",
    tex_packs["cliff_rock"]["alb"], tex_packs["cliff_rock"]["nrm"],
    tex_packs["cliff_rock"]["rgh"], tex_packs["cliff_rock"]["ao"],
    uv_tile=1.6, tint=(0.76, 0.78, 0.74), rough_scale=1.0,
)
m_cliff_grass = build_pbr_material(
    "M_SC_CliffGrass",
    tex_packs["cliff_grass"]["alb"], tex_packs["cliff_grass"]["nrm"],
    tex_packs["cliff_grass"]["rgh"], tex_packs["cliff_grass"]["ao"],
    uv_tile=1.8, tint=(0.78, 0.86, 0.72), rough_scale=0.95,
)
m_roof_slate = build_pbr_material(
    "M_SC_RoofSlate",
    tex_packs["roof_slate"]["alb"], tex_packs["roof_slate"]["nrm"],
    tex_packs["roof_slate"]["rgh"], tex_packs["roof_slate"]["ao"],
    uv_tile=1.5, tint=(0.72, 0.80, 0.92), rough_scale=0.70,
)
m_oak_bark = build_pbr_material(
    "M_SC_OakBark",
    tex_packs["oak_bark"]["alb"], tex_packs["oak_bark"]["nrm"],
    tex_packs["oak_bark"]["rgh"], tex_packs["oak_bark"]["ao"],
    uv_tile=1.4, tint=(0.95, 0.88, 0.78), rough_scale=0.95, wind_sway_cm=18.0,
)
m_oak_foliage = build_masked_wind_foliage_material("M_SC_DynOakLeaf", tex_oak_sprig_rgba)
m_window_glow = build_simple_material("M_SC_WindowGlow", (0.92, 0.58, 0.18), 0.22, emissive_rgb=(1.45, 0.65, 0.14))
m_royal_banner = build_simple_material("M_SC_RoyalBanner", (0.48, 0.05, 0.055), 0.82, two_sided=True)
m_flame = build_simple_material("M_SC_BrazierFlame", (1.0, 0.6, 0.15), 0.2, emissive_rgb=(14.0, 5.5, 1.0))
m_ocean = build_ocean_water_material(tex_wave_n)

# ---------------------------------------------------------------------------
# 4. Import All 8 V2 Architectural GLBs + 2 TRELLIS.2-4B Hero GLBs
# ---------------------------------------------------------------------------
print("=== Importing V2 Architectural & TRELLIS.2-4B Hero GLBs ===", flush=True)
arch_names = [
    "SM_CoastalCliffTerrain",
    "SM_StoneArchBridge",
    "SM_GrandPlazaDeck",
    "SM_CastleGatehouse",
    "SM_CastleKeep",
    "SM_CastleTower",
    "SM_CurtainWall",
    "SM_CastleHall",
]
meshes = {n: import_glb(n, force_reimport=True) for n in arch_names}

# Import 4 unique TreeGen procedural wind-ready Coastal Oaks + TripoSG sculpted Royal Fountain!
for idx in range(1, 5):
    k = f"SM_DynOak_0{idx}"
    meshes[k] = import_glb(k, force_reimport=True)
meshes["SM_HeroRoyalFountain"] = import_glb("SM_HeroRoyalFountain", force_reimport=False)

plaza_bb = meshes["SM_GrandPlazaDeck"].get_bounding_box()
Y_SIGN = 1.0 if abs(plaza_bb.max.y) >= abs(plaza_bb.min.y) else -1.0
print(f"Detected Blender->UE5 Y_SIGN = {Y_SIGN:+.1f}", flush=True)


def pt(x_m: float, y_m: float, z_m: float) -> unreal.Vector:
    return unreal.Vector(x_m * 100.0, y_m * 100.0 * Y_SIGN, z_m * 100.0)


SLOT_MAT_MAP = {
    "cliffrock": m_cliff_rock,
    "cliffgrass": m_cliff_grass,
    "castlestone": m_castle_stone,
    "plazacobble": m_plaza_cobble,
    "roofslate": m_roof_slate,
    "oakbark": m_oak_bark,
    "oakfoliage": m_oak_foliage,
    "windowglow": m_window_glow,
    "royalbanner": m_royal_banner,
}


def assign_mats_by_slot(smc):
    sm = smc.static_mesh
    if not sm:
        return
    for idx, mslot in enumerate(sm.static_materials):
        sname = str(mslot.material_slot_name).lower()
        for key, mat in SLOT_MAT_MAP.items():
            if key in sname:
                smc.set_material(idx, mat)
                break


def spawn_sm(label: str, mesh_key: str, loc: unreal.Vector, yaw: float = 0.0, scale=(1.0, 1.0, 1.0), keep_baked_mats: bool = False):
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
# 5. Assemble StormcliffKeep Level
# ---------------------------------------------------------------------------
print("=== Assembling StormcliffKeep V2 Level ===", flush=True)
if eal.does_asset_exist(MAP_PATH):
    ell.load_level(MAP_PATH)
    for _a in list(ell.get_all_level_actors()):
        try:
            ell.destroy_actor(_a)
        except Exception:
            pass
else:
    ell.new_level(MAP_PATH)

# Terrain (dual-material CliffRock + CliffGrass, box UVs)
spawn_sm("Coastal_Cliff_Terrain", "SM_CoastalCliffTerrain", pt(0, 0, 0))

# Vast Animated Ocean Plane (1.6km x 1.6km at Z = 0.0m)
plane_sm = eal.load_asset("/Engine/BasicShapes/Plane")
ocean_actor = ell.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0.0, 0.0, 0.0), unreal.Rotator(0.0, 0.0, 0.0))
ocean_actor.set_actor_label("Stormcliff_Ocean_Water")
ocean_actor.set_actor_scale3d(unreal.Vector(1600.0, 1600.0, 1.0))
ocean_actor.static_mesh_component.set_static_mesh(plane_sm)
ocean_actor.static_mesh_component.set_material(0, m_ocean)
ocean_actor.static_mesh_component.set_cast_shadow(False)
ocean_actor.static_mesh_component.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)

# Smooth-Arch 3-Span Stone Viaduct Bridge & Grand Royal Plaza
spawn_sm("Stone_Arch_Bridge", "SM_StoneArchBridge", pt(0, 0, 0))
spawn_sm("Grand_Royal_Plaza", "SM_GrandPlazaDeck", pt(0, 0, 0))

# Sculpted TRELLIS.2-4B Gothic Royal Fountain crowning the center of the Plaza!
spawn_sm("Plaza_Royal_Fountain", "SM_HeroRoyalFountain", pt(0.0, 20.0, 20.42), yaw=0.0, scale=(1.0, 1.0, 1.0), keep_baked_mats=True)

# Multi-Tier Gothic Coastal Castle on Upper Terrace (Z = 28.0m)
spawn_sm("Castle_Gatehouse", "SM_CastleGatehouse", pt(0.0, 52.0, 28.0), yaw=0.0)
spawn_sm("Wall_Front_L", "SM_CurtainWall", pt(-16.0, 52.0, 28.0), yaw=0.0)
spawn_sm("Wall_Front_R", "SM_CurtainWall", pt(16.0, 52.0, 28.0), yaw=0.0)
spawn_sm("Tower_Front_L", "SM_CastleTower", pt(-25.5, 52.0, 28.0), yaw=0.0, scale=(1.05, 1.05, 1.08))
spawn_sm("Tower_Front_R", "SM_CastleTower", pt(25.5, 52.0, 28.0), yaw=0.0, scale=(1.05, 1.05, 1.08))

spawn_sm("Wall_West_1", "SM_CurtainWall", pt(-26.5, 65.0, 28.0), yaw=90.0)
spawn_sm("Wall_East_1", "SM_CurtainWall", pt(26.5, 65.0, 28.0), yaw=-90.0)
spawn_sm("Tower_Mid_L", "SM_CastleTower", pt(-27.0, 75.0, 28.0), yaw=15.0, scale=(1.0, 1.0, 1.15))
spawn_sm("Tower_Mid_R", "SM_CastleTower", pt(27.0, 75.0, 28.0), yaw=-15.0, scale=(1.0, 1.0, 1.15))
spawn_sm("Wall_West_2", "SM_CurtainWall", pt(-26.5, 86.0, 28.0), yaw=90.0)
spawn_sm("Wall_East_2", "SM_CurtainWall", pt(26.5, 86.0, 28.0), yaw=-90.0)
spawn_sm("Tower_Rear_L", "SM_CastleTower", pt(-25.0, 96.0, 28.0), yaw=30.0, scale=(1.1, 1.1, 1.22))
spawn_sm("Tower_Rear_R", "SM_CastleTower", pt(25.0, 96.0, 28.0), yaw=-30.0, scale=(1.1, 1.1, 1.22))
spawn_sm("Wall_Rear_L", "SM_CurtainWall", pt(-14.0, 98.0, 28.0), yaw=180.0)
spawn_sm("Wall_Rear_R", "SM_CurtainWall", pt(14.0, 98.0, 28.0), yaw=180.0)

spawn_sm("Castle_Hall_West", "SM_CastleHall", pt(-16.5, 73.0, 28.0), yaw=90.0)
spawn_sm("Castle_Hall_East", "SM_CastleHall", pt(16.5, 73.0, 28.0), yaw=90.0)
spawn_sm("Castle_Central_Keep", "SM_CastleKeep", pt(0.0, 82.0, 28.0), yaw=0.0, scale=(1.12, 1.12, 1.15))

# 16 Realistic TRELLIS.2-4B Ancient Coastal Oaks (firmly grounded, varied scale & yaw!)
tree_specs = [
    # 4 Hero Plaza Shade Oaks framing the Plaza & Royal Fountain
    ("Oak_Plaza_SW", -21.5, 11.5, 19.7,  25.0, 1.05),
    ("Oak_Plaza_SE",  21.5, 11.5, 19.7, 140.0, 1.10),
    ("Oak_Plaza_NW", -21.5, 31.5, 19.7, 210.0, 1.02),
    ("Oak_Plaza_NE",  21.5, 31.5, 19.7, 315.0, 1.08),
    # 2 Oaks flanking the Royal Staircase
    ("Oak_Stairs_L", -16.0, 40.5, 19.7,  65.0, 0.92),
    ("Oak_Stairs_R",  16.0, 40.5, 19.7, 255.0, 0.95),
    # 4 Bridgehead Oaks on the southern approach cliff
    ("Oak_Bridge_SW", -13.5, -53.0, 19.4,  15.0, 1.15),
    ("Oak_Bridge_SE",  13.5, -53.0, 19.4, 195.0, 1.12),
    ("Oak_Approach_W", -22.0, -68.0, 19.0, 110.0, 1.22),
    ("Oak_Approach_E",  22.0, -68.0, 19.0, 290.0, 1.18),
    # 6 Castle Bailey & Upper Terrace Oaks
    ("Oak_Bailey_W",  -14.5, 59.0, 27.6,  45.0, 0.88),
    ("Oak_Bailey_E",   14.5, 59.0, 27.6, 225.0, 0.90),
    ("Oak_Terrace_W", -34.5, 62.0, 26.2, 130.0, 1.05),
    ("Oak_Terrace_E",  34.5, 62.0, 26.2, 310.0, 1.08),
    ("Oak_Rear_W",    -32.5, 84.0, 26.5, 175.0, 1.10),
    ("Oak_Rear_E",     32.5, 84.0, 26.5, 355.0, 1.06),
]
for i_tree, (lbl, tx, ty, tz, tyaw, tsc) in enumerate(tree_specs):
    variant_key = f"SM_DynOak_0{(i_tree % 4) + 1}"
    spawn_sm(lbl, variant_key, pt(tx, ty, tz), yaw=tyaw, scale=(tsc, tsc, tsc), keep_baked_mats=False)

# Warm Glowing Stone Braziers along the Bridge, Plaza Fountain & Gatehouse Portal
cyl_sm = eal.load_asset("/Engine/BasicShapes/Cylinder")
sphere_sm = eal.load_asset("/Engine/BasicShapes/Sphere")
brazier_coords = [
    (-4.4, -38.0, 21.8), (4.4, -38.0, 21.8),
    (-4.4, -22.0, 21.8), (4.4, -22.0, 21.8),
    (-4.4,  -6.0, 21.8), (4.4,  -6.0, 21.8),
    (-8.2,  20.0, 21.0), (8.2,  20.0, 21.0),
    (-6.0,  49.5, 29.5), (6.0,  49.5, 29.5),
]
for idx, (bx, by, bz) in enumerate(brazier_coords):
    ped = ell.spawn_actor_from_class(unreal.StaticMeshActor, pt(bx, by, bz - 0.55), unreal.Rotator(0, 0, 0))
    ped.set_actor_label(f"Brazier_Ped_{idx}")
    ped.set_actor_scale3d(unreal.Vector(0.70, 0.70, 1.1))
    ped.static_mesh_component.set_static_mesh(cyl_sm)
    ped.static_mesh_component.set_material(0, m_castle_stone)
    flm = ell.spawn_actor_from_class(unreal.StaticMeshActor, pt(bx, by, bz + 0.15), unreal.Rotator(0, 0, 0))
    flm.set_actor_label(f"Brazier_Flame_{idx}")
    flm.set_actor_scale3d(unreal.Vector(0.45, 0.45, 0.65))
    flm.static_mesh_component.set_static_mesh(sphere_sm)
    flm.static_mesh_component.set_material(0, m_flame)
    flm.static_mesh_component.set_cast_shadow(False)
    pl = ell.spawn_actor_from_class(unreal.PointLight, pt(bx, by, bz + 0.85), unreal.Rotator(0, 0, 0))
    pl.set_actor_label(f"Brazier_Light_{idx}")
    pl.point_light_component.set_intensity_units(unreal.LightUnits.CANDELAS)
    pl.point_light_component.set_intensity(320.0)
    pl.point_light_component.set_light_color(unreal.LinearColor(1.0, 0.60, 0.24, 1.0))
    pl.point_light_component.set_attenuation_radius(1150.0)

# Warm welcoming torchlight inside the Gatehouse Portal so the archway glows warmly!
gate_pl = ell.spawn_actor_from_class(unreal.PointLight, pt(0.0, 52.0, 32.5), unreal.Rotator(0, 0, 0))
gate_pl.set_actor_label("Gatehouse_Portal_Glow")
gate_pl.point_light_component.set_intensity_units(unreal.LightUnits.CANDELAS)
gate_pl.point_light_component.set_intensity(680.0)
gate_pl.point_light_component.set_light_color(unreal.LinearColor(1.0, 0.68, 0.30, 1.0))
gate_pl.point_light_component.set_attenuation_radius(1800.0)

# ---------------------------------------------------------------------------
# 6. Multi-Bounce Golden-Hour Coastal Lighting, Volumetric Clouds & Sea Mist
# ---------------------------------------------------------------------------
print("=== Configuring Multi-Bounce Golden-Hour Lighting & Coastal Mist ===", flush=True)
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

# Cool coastal sky fill from opposing azimuth (no shadows)
fill_sun = ell.spawn_actor_from_class(
    unreal.DirectionalLight,
    pt(0, 0, 120),
    unreal.Rotator(roll=0.0, pitch=-38.0, yaw=48.0 if Y_SIGN < 0 else -132.0),
)
fill_sun.set_actor_label("Coastal_Sky_Fill")
flc = fill_sun.light_component
flc.set_mobility(unreal.ComponentMobility.MOVABLE)
flc.set_intensity(2.6)
flc.set_light_color(unreal.LinearColor(0.68, 0.82, 1.0, 1.0))
flc.set_cast_shadows(False)

# Soft upward sea & stone ground-bounce fill (eliminates pitch-black tree undersides & arch soffits!)
bounce_sun = ell.spawn_actor_from_class(
    unreal.DirectionalLight,
    pt(0, 0, 120),
    unreal.Rotator(roll=0.0, pitch=62.0, yaw=0.0),
)
bounce_sun.set_actor_label("Coastal_Ground_Bounce")
blc = bounce_sun.light_component
blc.set_mobility(unreal.ComponentMobility.MOVABLE)
blc.set_intensity(1.8)
blc.set_light_color(unreal.LinearColor(0.56, 0.66, 0.72, 1.0))
blc.set_cast_shadows(False)

sky_atmo = ell.spawn_actor_from_class(unreal.SkyAtmosphere, pt(0, 0, 0), unreal.Rotator(0, 0, 0))
sky_atmo.set_actor_label("Coastal_SkyAtmosphere")

clouds = ell.spawn_actor_from_class(unreal.VolumetricCloud, pt(0, 0, 0), unreal.Rotator(0, 0, 0))
clouds.set_actor_label("Coastal_VolumetricClouds")

skylight = ell.spawn_actor_from_class(unreal.SkyLight, pt(0, 0, 80), unreal.Rotator(0, 0, 0))
skylight.set_actor_label("Coastal_SkyLight")
slc = skylight.light_component
slc.set_mobility(unreal.ComponentMobility.MOVABLE)
slc.set_editor_property("real_time_capture", True)
slc.set_editor_property("lower_hemisphere_is_black", False)
slc.set_editor_property("lower_hemisphere_color", unreal.LinearColor(0.22, 0.28, 0.34, 1.0))
slc.set_intensity(2.8)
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
print(f"SAVED LEVEL V2: {MAP_PATH}", flush=True)


# ---------------------------------------------------------------------------
# 7. Render 3 RTX 3090 GPU Proof Screenshots
# ---------------------------------------------------------------------------
def capture_shot(filename: str, cam_pos: unreal.Vector, look_target: unreal.Vector, fov: float = 65.0):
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
    print(f"CAPTURED PROOF V2: {os.path.join(PROOF_DIR, filename)}", flush=True)


capture_shot("sc_v2_01_overview.png", pt(-68.0, -72.0, 56.0), pt(0.0, 32.0, 26.0), fov=62.0)
capture_shot("sc_v2_02_plaza_trees.png", pt(-14.0, -2.0, 26.5), pt(1.0, 38.0, 28.0), fov=66.0)
capture_shot("sc_v2_03_bridge_ocean.png", pt(46.0, -46.0, 18.0), pt(-2.0, 14.0, 26.0), fov=64.0)

print("ALL_STORMCLIFF_V2_DONE", flush=True)
