"""Import generated sounds with 3D falloff and hand them to a weapon."""
import os

import unreal

from .assets import save

EAL = unreal.EditorAssetLibrary
FOLDER = "/Game/GF/Audio"


def _attenuation(radius_m=25.0):
    path = FOLDER + "/ATT_Combat"
    if EAL.does_asset_exist(path):
        return unreal.load_asset(path)
    att = unreal.AssetToolsHelpers.get_asset_tools().create_asset("ATT_Combat", FOLDER, unreal.SoundAttenuation, unreal.SoundAttenuationFactory())
    a = att.get_editor_property("attenuation")
    a.set_editor_property("falloff_distance", radius_m * 100.0)
    att.set_editor_property("attenuation", a)
    save(att)
    return att


def import_set(manifest):
    """manifest = sfx_manifest.json from `gf sfx-set`. Returns {event: [SoundWave, ...]}."""
    att = _attenuation()
    out = {}
    for event, files in manifest["events"].items():
        out[event] = []
        for f in files:
            task = unreal.AssetImportTask()
            task.set_editor_properties({"filename": f, "destination_path": FOLDER + "/" + event, "automated": True, "replace_existing": True, "save": True})
            unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
            wave = unreal.load_asset(FOLDER + "/" + event + "/" + os.path.splitext(os.path.basename(f))[0])
            if wave is None:
                raise RuntimeError("sound import failed: " + f)
            wave.set_editor_property("attenuation_settings", att)
            save(wave)
            out[event].append(wave)
    return out


def equip(manifest, weapon_path, swing, impact):
    """Put two events of the set on a GFWeaponData asset."""
    only = {k: manifest["events"][k] for k in {swing, impact}}
    waves = import_set({"events": only})
    data = unreal.load_asset(weapon_path)
    data.set_editor_property("swing_sounds", waves[swing])
    data.set_editor_property("impact_sounds", waves[impact])
    save(data)
    return {k: len(v) for k, v in waves.items()}
