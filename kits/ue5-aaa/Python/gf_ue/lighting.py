"""Physically based outdoor lighting. One sun, one sky, real GI: never add shadowless fill lights."""
import unreal

# lux, sun pitch, yaw, colour temperature, fog density, exposure bias (EV)
PRESETS = {
    "noon": (90000.0, -55.0, 35.0, 6000.0, 0.008, 0.0),
    "golden": (60000.0, -17.0, 40.0, 5600.0, 0.012, 0.3),
    "overcast": (30000.0, -48.0, 20.0, 6500.0, 0.012, -0.2),
    "moonlit": (2.0, -38.0, -30.0, 7500.0, 0.025, 1.2),
}


# cloud coverage, and how much of the direct sun the clouds swallow
CLOUDS = {"noon": (-0.25, 0.0), "golden": (-0.2, 0.0), "overcast": (0.55, 0.97), "moonlit": (-0.1, 0.0)}


def _cloud_material(preset):
    EAL, MEL = unreal.EditorAssetLibrary, unreal.MaterialEditingLibrary
    name = "MI_GF_Clouds_" + preset
    path = "/Game/GF/Sky/" + name
    if EAL.does_asset_exist(path):
        return unreal.load_asset(path)
    mi = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, "/Game/GF/Sky", unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    MEL.set_material_instance_parent(mi, unreal.load_asset("/Engine/EngineSky/VolumetricClouds/m_SimpleVolumetricCloud_Inst"))
    MEL.set_material_instance_scalar_parameter_value(mi, "Cloud_GlobalCoverage", CLOUDS[preset][0])
    MEL.update_material_instance(mi)
    EAL.save_loaded_asset(mi)
    return mi


def _find_or_spawn(cls, label):
    sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    for a in sub.get_all_level_actors():
        if isinstance(a, cls):
            return a
    a = sub.spawn_actor_from_class(cls, unreal.Vector(0, 0, 300))
    a.set_actor_label(label)
    return a


def setup(preset="golden"):
    if preset not in PRESETS:
        raise ValueError("preset must be one of " + ", ".join(PRESETS))
    lux, pitch, yaw, kelvin, fog, bias = PRESETS[preset]
    sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    for a in sub.get_all_level_actors():
        if isinstance(a, unreal.DirectionalLight) and a.get_actor_label() != "GF_Sun":
            sub.destroy_actor(a)

    sun = _find_or_spawn(unreal.DirectionalLight, "GF_Sun")
    sun.set_actor_label("GF_Sun")
    c = sun.get_component_by_class(unreal.DirectionalLightComponent)
    c.set_mobility(unreal.ComponentMobility.MOVABLE)
    sun.set_actor_rotation(unreal.Rotator(roll=0, pitch=pitch, yaw=yaw), False)
    c.set_intensity(lux)
    c.set_editor_property("use_temperature", True)
    c.set_temperature(kelvin)
    c.set_editor_property("atmosphere_sun_light", True)
    c.set_cast_shadows(True)
    c.set_editor_property("volumetric_scattering_intensity", 1.5)
    c.set_editor_property("light_source_angle", 0.53)
    swallowed = CLOUDS[preset][1]
    c.set_editor_property("cast_cloud_shadows", swallowed > 0)
    c.set_editor_property("cloud_shadow_strength", swallowed)
    c.set_editor_property("cloud_shadow_on_surface_strength", swallowed)

    _find_or_spawn(unreal.SkyAtmosphere, "GF_Atmosphere")
    sky = _find_or_spawn(unreal.SkyLight, "GF_Sky").get_component_by_class(unreal.SkyLightComponent)
    sky.set_mobility(unreal.ComponentMobility.MOVABLE)
    sky.set_editor_property("real_time_capture", True)
    sky.set_intensity(1.0)

    fc = _find_or_spawn(unreal.ExponentialHeightFog, "GF_Fog").get_component_by_class(unreal.ExponentialHeightFogComponent)
    fc.set_fog_density(fog)
    fc.set_volumetric_fog(True)

    clouds = _find_or_spawn(unreal.VolumetricCloud, "GF_Clouds").get_component_by_class(unreal.VolumetricCloudComponent)
    clouds.set_material(_cloud_material(preset))

    ppv = _find_or_spawn(unreal.PostProcessVolume, "GF_Post")
    ppv.set_editor_property("unbound", True)
    s = ppv.get_editor_property("settings")
    for key, value in {
        "auto_exposure_bias": bias,
        "bloom_intensity": 0.5,
        "ambient_occlusion_intensity": 0.6,
        "lumen_scene_lighting_quality": 2.0,
        "lumen_final_gather_quality": 2.0,
        "motion_blur_amount": 0.35,
    }.items():
        s.set_editor_property("override_" + key, True)
        s.set_editor_property(key, value)
    ppv.set_editor_property("settings", s)
    return {"preset": preset, "sun_lux": lux}
