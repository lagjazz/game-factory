"""Scanned tiling surfaces: one master material, one instance per Poly Haven texture set."""
import os

import unreal

from .assets import save

EAL = unreal.EditorAssetLibrary
MEL = unreal.MaterialEditingLibrary
MASTER = "/Game/GF/Materials/M_GF_Surface"
MP = unreal.MaterialProperty


def _node(mat, cls, x, y, **props):
    n = MEL.create_material_expression(mat, cls, x, y)
    for k, v in props.items():
        n.set_editor_property(k, v)
    return n


def _scalar(mat, name, value, x, y):
    return _node(mat, unreal.MaterialExpressionScalarParameter, x, y, parameter_name=name, default_value=value)


def _bin(mat, cls, a, b, x, y, a_out="", b_out=""):
    n = _node(mat, cls, x, y)
    MEL.connect_material_expressions(a, a_out, n, "A")
    MEL.connect_material_expressions(b, b_out, n, "B")
    return n


def _sampler(mat, name, tex, kind, uv, x, y):
    n = _node(mat, unreal.MaterialExpressionTextureSampleParameter2D, x, y, parameter_name=name, texture=tex, sampler_type=kind)
    MEL.connect_material_expressions(uv, "", n, "UVs")
    return n


def master(sample):
    """UVs are metres (see the modular kit), so TilesPerMetre = 1 / real size of the scan."""
    if EAL.does_asset_exist(MASTER):
        return unreal.load_asset(MASTER)
    folder, name = MASTER.rsplit("/", 1)
    mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, unreal.Material, unreal.MaterialFactoryNew())
    Mul = unreal.MaterialExpressionMultiply
    # Python hides MP_DISPLACEMENT, so everything goes through one material-attributes node instead.
    attrs = _node(mat, unreal.MaterialExpressionMakeMaterialAttributes, 100, 0)

    def wire(node, out, pin):
        if not MEL.connect_material_expressions(node, out, attrs, pin):
            raise RuntimeError("cannot connect material pin " + pin)

    uv = _bin(mat, Mul, _node(mat, unreal.MaterialExpressionTextureCoordinate, -1400, 0), _scalar(mat, "TilesPerMetre", 0.5, -1400, 150), -1200, 0)
    ST = unreal.MaterialSamplerType
    diff = _sampler(mat, "Diffuse", sample["diff"], ST.SAMPLERTYPE_COLOR, uv, -900, -300)
    nor = _sampler(mat, "Normal", sample["nor"], ST.SAMPLERTYPE_NORMAL, uv, -900, 0)
    arm = _sampler(mat, "ARM", sample["arm"], ST.SAMPLERTYPE_MASKS, uv, -900, 300)
    # large, soft brightness variation in world space hides the tiling
    pos = _node(mat, unreal.MaterialExpressionWorldPosition, -1400, -600)
    noise = _node(mat, unreal.MaterialExpressionNoise, -1100, -600, scale=0.004, levels=3, output_min=0.0, output_max=1.0)
    MEL.connect_material_expressions(pos, "", noise, "Position")
    lerp = _node(mat, unreal.MaterialExpressionLinearInterpolate, -800, -600)
    MEL.connect_material_expressions(_scalar(mat, "MacroDark", 0.7, -1100, -800), "", lerp, "A")
    MEL.connect_material_expressions(_scalar(mat, "MacroLight", 1.1, -1100, -720), "", lerp, "B")
    MEL.connect_material_expressions(noise, "", lerp, "Alpha")
    tint = _node(mat, unreal.MaterialExpressionVectorParameter, -800, -420, parameter_name="Tint", default_value=unreal.LinearColor(1, 1, 1, 1))
    base = _bin(mat, Mul, _bin(mat, Mul, diff, lerp, -500, -400, "RGB"), tint, -300, -400)
    wire(base, "", "BaseColor")
    flat = _node(mat, unreal.MaterialExpressionConstant3Vector, -700, 60, constant=unreal.LinearColor(0, 0, 1, 1))
    strength = _node(mat, unreal.MaterialExpressionLinearInterpolate, -400, 0)
    MEL.connect_material_expressions(flat, "", strength, "A")
    MEL.connect_material_expressions(nor, "RGB", strength, "B")
    MEL.connect_material_expressions(_scalar(mat, "NormalStrength", 1.0, -700, 160), "", strength, "Alpha")
    wire(strength, "", "Normal")
    wire(arm, "R", "AmbientOcclusion")
    rough = _bin(mat, Mul, arm, _scalar(mat, "RoughnessScale", 1.0, -700, 420), -400, 350, "G")
    wire(rough, "", "Roughness")
    metal = _bin(mat, Mul, arm, _scalar(mat, "MetallicScale", 0.0, -700, 560), -400, 500, "B")
    wire(metal, "", "Metallic")
    if "disp" in sample:  # real relief through Nanite tessellation
        disp = _sampler(mat, "Displacement", sample["disp"], ST.SAMPLERTYPE_LINEAR_GRAYSCALE, uv, -900, 650)
        # 0.5 + (height - 0.5) * DisplacementScale: turn it down on thin trim, or mullions dissolve
        half = _node(mat, unreal.MaterialExpressionConstant, -700, 800, r=0.5)
        centred = _bin(mat, unreal.MaterialExpressionSubtract, disp, half, -600, 650, "R")
        scaled = _bin(mat, Mul, centred, _scalar(mat, "DisplacementScale", 1.0, -700, 900), -400, 650)
        wire(_bin(mat, unreal.MaterialExpressionAdd, scaled, half, -200, 650), "", "Displacement")
        mat.set_editor_property("enable_tessellation", True)
        ds = mat.get_editor_property("displacement_scaling")
        ds.set_editor_property("magnitude", 4.0)
        ds.set_editor_property("center", 0.5)
        mat.set_editor_property("displacement_scaling", ds)
    mat.set_editor_property("use_material_attributes", True)
    if not MEL.connect_material_property(attrs, "", MP.MP_MATERIAL_ATTRIBUTES):
        raise RuntimeError("cannot connect material attributes")
    for flag in ("used_with_nanite", "used_with_instanced_static_meshes"):
        mat.set_editor_property(flag, True)
    MEL.recompile_material(mat)
    if MEL.get_statistics(mat).num_pixel_shader_instructions == 0:
        EAL.delete_asset(MASTER)
        raise RuntimeError("master material failed to compile; see LogMaterial in Saved/Logs/editor.log")
    save(mat)
    return mat


def _textures(asset_id, maps):
    folder = "/Game/GF/Textures/" + asset_id
    out = {}
    for kind, path in maps.items():
        if not os.path.isfile(path):
            raise FileNotFoundError(path)
        asset = folder + "/" + os.path.splitext(os.path.basename(path))[0]
        if not EAL.does_asset_exist(asset):
            task = unreal.AssetImportTask()
            task.set_editor_properties({"filename": path, "destination_path": folder, "automated": True, "replace_existing": True, "save": True})
            unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
        tex = unreal.load_asset(asset)
        if tex is None:
            raise RuntimeError("texture import failed: " + path)
        TC = unreal.TextureCompressionSettings
        settings = {"diff": (TC.TC_DEFAULT, True), "nor": (TC.TC_NORMALMAP, False), "arm": (TC.TC_MASKS, False), "disp": (TC.TC_GRAYSCALE, False)}
        comp, srgb = settings[kind]
        tex.set_editor_property("compression_settings", comp)
        tex.set_editor_property("srgb", srgb)
        save(tex)
        out[kind] = tex
    return out


def surface(asset_id, maps, size_m, name=None, **scalars):
    """Material instance for a Poly Haven set. scalars: NormalStrength, RoughnessScale, MacroDark, MacroLight, MetallicScale."""
    tex = _textures(asset_id, maps)
    parent = master(tex)
    path = "/Game/GF/Materials/MI_" + (name or asset_id)
    if EAL.does_asset_exist(path):
        mi = unreal.load_asset(path)
    else:
        folder, leaf = path.rsplit("/", 1)
        mi = unreal.AssetToolsHelpers.get_asset_tools().create_asset(leaf, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    MEL.set_material_instance_parent(mi, parent)
    for kind, param in (("diff", "Diffuse"), ("nor", "Normal"), ("arm", "ARM"), ("disp", "Displacement")):
        if kind in tex:
            MEL.set_material_instance_texture_parameter_value(mi, param, tex[kind])
    values = dict({"TilesPerMetre": 1.0 / size_m}, **scalars)
    for k, v in values.items():
        MEL.set_material_instance_scalar_parameter_value(mi, k, float(v))
    MEL.update_material_instance(mi)
    save(mi)
    return path
