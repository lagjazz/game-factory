"""Wire weapons, damage windows and melee components without opening a graph."""
import unreal

from .assets import save

EAL = unreal.EditorAssetLibrary


def weapon_data(path, mesh, **props):
    """Create/update a GFWeaponData. props use snake_case names, e.g. two_handed=True, blade_tip=unreal.Vector(0,0,95)."""
    folder, name = path.rsplit("/", 1)
    if EAL.does_asset_exist(path):
        data = unreal.load_asset(path)
    else:
        f = unreal.DataAssetFactory()
        f.set_editor_property("data_asset_class", unreal.GFWeaponData)
        data = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, unreal.GFWeaponData, f)
    data.set_editor_property("mesh", unreal.load_asset(mesh))
    for k, v in props.items():
        data.set_editor_property(k, v)
    save(data)
    return data


def add_melee(bp_path, weapon, hit_react=None):
    """Give a character Blueprint a GFMeleeComponent holding `weapon`. Safe to repeat.

    hit_react = montage played when this character is struck.
    """
    bp = unreal.load_asset(bp_path)
    sub = unreal.get_engine_subsystem(unreal.SubobjectDataSubsystem)
    lib = unreal.SubobjectDataBlueprintFunctionLibrary
    handles = sub.k2_gather_subobject_data_for_blueprint(bp)

    def obj(h):
        return lib.get_object(sub.k2_find_subobject_data_from_handle(h))

    comp = next((obj(h) for h in handles if isinstance(obj(h), unreal.GFMeleeComponent)), None)
    if comp is None:
        params = unreal.AddNewSubobjectParams(parent_handle=handles[0], new_class=unreal.GFMeleeComponent, blueprint_context=bp)
        handle, reason = sub.add_new_subobject(params)
        comp = obj(handle)
        if comp is None:
            raise RuntimeError("could not add GFMeleeComponent: " + str(reason))
    comp.set_editor_property("weapon", weapon)
    if hit_react:
        comp.set_editor_property("hit_react", unreal.load_asset(hit_react))
    unreal.BlueprintEditorLibrary.compile_blueprint(bp)
    save(bp)
    return comp.get_name()


def set_trace_windows(anim_path, windows, remove=("AnimNotify_DoAttackTrace",)):
    """windows = [(start_s, end_s, damage_scale), ...]. Replaces earlier GF windows and the template's sphere trace."""
    anim = unreal.load_asset(anim_path)
    lib = unreal.AnimationLibrary
    length = anim.get_play_length()
    for start, end, _ in windows:
        if not 0 <= start < end <= length:
            raise ValueError("window %.2f-%.2f outside 0-%.2f" % (start, end, length))
    track = "GFTrace"
    if track in [str(t) for t in lib.get_animation_notify_track_names(anim)]:
        lib.remove_animation_notify_events_by_track(anim, track)
    else:
        lib.add_animation_notify_track(anim, track)
    for event in lib.get_animation_notify_events(anim):
        notify = event.get_editor_property("notify")
        if notify and notify.get_class().get_name() in remove:
            lib.remove_animation_notify_events_by_name(anim, event.get_editor_property("notify_name"))
    for start, end, scale in windows:
        state = lib.add_animation_notify_state_event(anim, track, start, end - start, unreal.GFAnimNotifyState_WeaponTrace)
        state.set_editor_property("damage_scale", scale)
    save(anim)
    return len(windows)


def montage(seq_path, out_path, slot="DefaultSlot"):
    folder, name = out_path.rsplit("/", 1)
    if EAL.does_asset_exist(out_path):
        return unreal.load_asset(out_path)
    f = unreal.AnimMontageFactory()
    f.set_editor_property("source_animation", unreal.load_asset(seq_path))
    return unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, unreal.AnimMontage, f)
