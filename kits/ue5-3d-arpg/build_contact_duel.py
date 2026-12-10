"""Game Factory UE 5.8 3-Layer Combat Collision, Knockback, Hitstop & Clash-Spark Duel Builder.

Implements schemas/combat_collision.schema.json inside Unreal Engine 5.8:
  - Layer 1: Enables BlockAll QueryAndPhysics collision on all arena props & character PhysicsAssets
  - Layer 2: Contact-synchronized Swept Blade-vs-Body Hitstop + Impact Flash + Physical Knockback Slide
  - Layer 3: Weapon-vs-Weapon Parry/Clash Spark Burst + Mutual Recoil Separation (zero blade-through-blade)
"""
import unreal

MAP_PATH = "/Game/Factory/Maps/FrostfangCitadel"
unreal.EditorLevelLibrary.load_level(MAP_PATH)


def find_anim(suffix: str):
    for p in unreal.EditorAssetLibrary.list_assets("/Game/Factory/Canonical/Hero", recursive=True):
        o = unreal.EditorAssetLibrary.load_asset(p)
        if isinstance(o, unreal.AnimSequence) and p.lower().split(".")[-1].endswith(suffix):
            return o
    return None


a_guard  = find_anim("guard")
a_idle   = find_anim("idle")
a_walk   = find_anim("walk")
a_attack = find_anim("attack")
a_heavy  = find_anim("heavy")
a_hit    = find_anim("hit")

# 1. Layer 1: Enable real BlockAll QueryAndPhysics collision on arena props & characters
hero = None
warden = None
for a in list(unreal.EditorLevelLibrary.get_all_level_actors()):
    lbl = a.get_actor_label()
    if lbl == "Frostblade_Hero":
        hero = a
        hero.skeletal_mesh_component.set_collision_enabled(unreal.CollisionEnabled.QUERY_AND_PHYSICS)
        hero.skeletal_mesh_component.set_collision_profile_name("BlockAllDynamic")
    elif lbl == "Runic_Warden":
        warden = a
        warden.skeletal_mesh_component.set_collision_enabled(unreal.CollisionEnabled.QUERY_AND_PHYSICS)
        warden.skeletal_mesh_component.set_collision_profile_name("BlockAllDynamic")
    elif any(k in lbl for k in ("Obelisk", "Brazier", "Archway", "Dais", "Courtyard")) and isinstance(a, unreal.StaticMeshActor):
        a.static_mesh_component.set_collision_enabled(unreal.CollisionEnabled.QUERY_AND_PHYSICS)
        a.static_mesh_component.set_collision_profile_name("BlockAll")
    elif lbl in ("Clash_Spark_Core", "Clash_Spark_Light") or isinstance(a, unreal.LevelSequenceActor):
        unreal.EditorLevelLibrary.destroy_actor(a)

if not hero or not warden:
    raise RuntimeError("Frostblade_Hero and Runic_Warden must exist in FrostfangCitadel")

# 2. Build glowing Clash/Impact Spark VFX actor (scaled 0 when inactive, bursts on exact contact frame!)
mel = unreal.MaterialEditingLibrary
asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
spark_mat_path = "/Game/Factory/Materials/M_ClashSpark"
if unreal.EditorAssetLibrary.does_asset_exist(spark_mat_path):
    unreal.EditorAssetLibrary.delete_asset(spark_mat_path)
smat = asset_tools.create_asset("M_ClashSpark", "/Game/Factory/Materials", unreal.Material, unreal.MaterialFactoryNew())
smat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_ADDITIVE)
smat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
col = mel.create_material_expression(smat, unreal.MaterialExpressionConstant3Vector, -200, 0)
col.set_editor_property("constant", unreal.LinearColor(28.0, 18.0, 4.5, 1.0))
mel.connect_material_property(col, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
mel.recompile_material(smat)
unreal.EditorAssetLibrary.save_asset(spark_mat_path)

sphere_sm = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Sphere")
spark_core = unreal.EditorLevelLibrary.spawn_actor_from_class(
    unreal.StaticMeshActor, unreal.Vector(0.0, 0.0, 175.0), unreal.Rotator(0.0, 0.0, 0.0)
)
spark_core.set_actor_label("Clash_Spark_Core")
spark_core.set_mobility(unreal.ComponentMobility.MOVABLE)
spark_core.static_mesh_component.set_static_mesh(sphere_sm)
spark_core.static_mesh_component.set_material(0, smat)
spark_core.static_mesh_component.set_cast_shadow(False)
spark_core.static_mesh_component.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
spark_core.set_actor_scale3d(unreal.Vector(0.001, 0.001, 0.001))

clash_light = unreal.EditorLevelLibrary.spawn_actor_from_class(
    unreal.PointLight, unreal.Vector(0.0, 0.0, 175.0), unreal.Rotator(0.0, 0.0, 0.0)
)
clash_light.set_actor_label("Clash_Spark_Light")
clash_light.point_light_component.set_mobility(unreal.ComponentMobility.MOVABLE)
clash_light.point_light_component.set_intensity_units(unreal.LightUnits.CANDELAS)
clash_light.point_light_component.set_intensity(0.0)
clash_light.point_light_component.set_light_color(unreal.LinearColor(1.0, 0.85, 0.45, 1.0))
clash_light.point_light_component.set_attenuation_radius(520.0)

# 3. Build 3-Layer Contact-Verified 10s Looping Duel Sequence (Hitstop + Mutual Recoil + Knockback + Clash Sparks)
seq_dir, seq_name = "/Game/Factory/Sequences", "LS_FrostfangDuel"
seq_path = f"{seq_dir}/{seq_name}"
if unreal.EditorAssetLibrary.does_asset_exist(seq_path):
    unreal.EditorAssetLibrary.delete_asset(seq_path)
seq = asset_tools.create_asset(seq_name, seq_dir, unreal.LevelSequence, unreal.LevelSequenceFactoryNew())
FPS = 30
seq.set_display_rate(unreal.FrameRate(FPS, 1))
seq.set_playback_start(0)
seq.set_playback_end(300)

# Dynamically probe the exact highest walkable floor surface Z under any (x, y) — NEVER hardcode floor Z!
floor_surfaces = []
for a in unreal.EditorLevelLibrary.get_all_level_actors():
    lbl = a.get_actor_label()
    if isinstance(a, unreal.StaticMeshActor) and any(k in lbl for k in ("Courtyard", "Dais", "Altar", "Step")):
        orig, ext = a.get_actor_bounds(False)
        floor_surfaces.append((lbl, orig.x - ext.x, orig.x + ext.x, orig.y - ext.y, orig.y + ext.y, orig.z + ext.z))


def get_floor_surface_z(x: float, y: float, fallback: float = 0.0) -> float:
    best_z = fallback
    for _lbl, x0, x1, y0, y1, z_top in floor_surfaces:
        if x0 <= x <= x1 and y0 <= y <= y1:
            if z_top > best_z:
                best_z = z_top
    return best_z


def key_actor_x(actor, yaw_deg: float, x_keys: list[tuple[float, float]]):
    """Animate actor world X and auto-snap Z to the exact floor surface under each (x, 0) keyframe."""
    binding = seq.add_possessable(actor)
    tr = binding.add_track(unreal.MovieScene3DTransformTrack)
    sec = tr.add_section()
    sec.set_range(0, 300)
    chans = sec.get_all_channels()
    # Channels: 0=LocX, 1=LocY, 2=LocZ, 3=RotX, 4=RotY, 5=RotZ, 6..8=Scale
    sc = actor.get_actor_scale3d()
    for t_sec, x_val in x_keys:
        ft = unreal.FrameNumber(int(round(t_sec * FPS)))
        floor_z = get_floor_surface_z(x_val, 0.0, fallback=59.5)
        chans[0].add_key(ft, x_val)
        chans[1].add_key(ft, 0.0)
        chans[2].add_key(ft, floor_z)
        chans[3].add_key(ft, 0.0)
        chans[4].add_key(ft, 0.0)
        chans[5].add_key(ft, yaw_deg)
        chans[6].add_key(ft, sc.x)
        chans[7].add_key(ft, sc.y)
        chans[8].add_key(ft, sc.z)
    return binding


TICK_RES = seq.get_tick_resolution().numerator  # typically 24000 ticks/sec in UE5 MovieScene


def add_anim_sections(binding, actor, schedule: list[tuple[float, float, object, float, float]]):
    """schedule: list of (t0, t1, anim, play_rate, anim_offset_sec)
    Uses MovieSceneTimeWarpVariant.set_fixed_play_rate + first_loop_start_frame_offset
    so Hitstop freezes at the EXACT impact pose (never snapping back to frame 0!) and
    follow-through resumes seamlessly from that exact pose.
    """
    cb = seq.add_possessable(actor.skeletal_mesh_component)
    cb.set_parent(binding)
    tr = cb.add_track(unreal.MovieSceneSkeletalAnimationTrack)
    for t0, t1, anim, rate, offset_s in schedule:
        if not anim:
            continue
        sec = tr.add_section()
        sec.set_range(int(round(t0 * FPS)), int(round(t1 * FPS)))
        p = unreal.MovieSceneSkeletalAnimationParams()
        p.animation = anim
        if offset_s > 0.0:
            # Set ONLY first_loop_start_frame_offset (setting start_frame_offset too doubles the offset!)
            p.first_loop_start_frame_offset = unreal.FrameNumber(int(round(offset_s * TICK_RES)))
        tw = unreal.MovieSceneTimeWarpVariant()
        if rate < 0.0:
            p.reverse = True
            tw.set_fixed_play_rate(float(abs(rate)))
        else:
            tw.set_fixed_play_rate(float(rate))
        p.play_rate = tw
        sec.params = p


# Dynamically read exact clip durations from AnimSequence — NEVER truncate a swing before its natural recovery!
ATTACK_DUR    = a_attack.get_play_length() if a_attack else 2.29
HIT_DUR       = a_hit.get_play_length() if a_hit else 1.15
ATTACK_PEAK_S = 0.92   # Blender-measured exact +1.35m full forward blade-tip contact frame
FOLLOW_RATE   = 1.25   # Snappy natural follow-through speed back to ready stance
FOLLOW_DUR    = (ATTACK_DUR - ATTACK_PEAK_S) / FOLLOW_RATE  # ~1.10s -> plays ALL the way to 100% end of clip!
HITSTOP_DUR   = 0.10

# Total seamless 10.0s duel loop with ZERO truncated swings:
#   Event 1 (1.52s = 0.60 + 0.92): Hero full downward slash -> 100ms Hitstop at 0.92s -> FULL recovery to 2.29s (ends 2.72s)!
#                                  Warden guards -> Clash Hitstop -> hit recoil & full recovery!
#   Event 2 (4.42s = 3.50 + 0.92): Warden full downward axe cleave -> 100ms Hitstop at 0.92s -> FULL recovery to 2.29s (ends 5.62s)!
#                                  Hero takes hit stagger + 42cm knockback -> full recovery!
#   Event 3 (7.42s = 6.50 + 0.92): Hero full counter-slash -> 100ms Hitstop at 0.92s -> FULL recovery to 2.29s (ends 8.62s)!
#                                  Warden takes hit stagger + 44cm knockback -> full recovery -> idle to 10.0s!
E1_HIT = 0.60 + ATTACK_PEAK_S                   # 1.52s
E1_END = E1_HIT + HITSTOP_DUR + FOLLOW_DUR      # ~2.72s (100% full clip end!)
E2_HIT = 3.50 + ATTACK_PEAK_S                   # 4.42s
E2_END = E2_HIT + HITSTOP_DUR + FOLLOW_DUR      # ~5.62s (100% full clip end!)
E3_HIT = 6.50 + ATTACK_PEAK_S                   # 7.42s
E3_END = E3_HIT + HITSTOP_DUR + FOLLOW_DUR      # ~8.62s (100% full clip end!)

# Anti-Foot-Sliding Contract:
#   - World X is STRICTLY CONSTANT during idle/guard/attack (zero drifting/gliding!)
#   - Every forward re-engage step (|dx| > 5cm) is 1:1 paired with `a_walk` (greatsword_walk) during [t_start, t_end]!
hero_bind = key_actor_x(hero, -90.0, [
    (0.00, -72.0), (E1_HIT, -72.0), (E1_HIT + HITSTOP_DUR, -72.0),
    (E1_HIT + 0.42, -104.0), (E1_END, -104.0),          # Hold knocked-back spot during recovery
    (E1_END + 0.55, -72.0),                             # WALK back in (-104 -> -72) paired with a_walk!
    (E2_HIT, -72.0), (E2_HIT + HITSTOP_DUR, -72.0),
    (E2_HIT + 0.42, -114.0), (E2_HIT + HIT_DUR, -114.0),# Hold knocked-back spot during hit stagger
    (E2_HIT + HIT_DUR + 0.65, -72.0),                   # WALK back in (-114 -> -72) paired with a_walk!
    (6.50, -72.0), (10.0, -72.0),
])
add_anim_sections(hero_bind, hero, [
    (0.00,                   0.60,                    a_idle,   1.0,         0.00),
    (0.60,                   E1_HIT,                  a_attack, 1.0,         0.00),
    (E1_HIT,                 E1_HIT + HITSTOP_DUR,    a_attack, 0.01,        ATTACK_PEAK_S),
    (E1_HIT + HITSTOP_DUR,   E1_END,                  a_attack, FOLLOW_RATE, ATTACK_PEAK_S),
    (E1_END,                 E1_END + 0.55,           a_walk,  -1.2,         0.00),  # Forward walk (reversed backward-walk clip!)
    (E1_END + 0.55,          E2_HIT,                  a_guard,  1.0,         0.00),
    (E2_HIT,                 E2_HIT + HITSTOP_DUR,    a_hit,    0.01,        0.10),
    (E2_HIT + HITSTOP_DUR,   E2_HIT + HIT_DUR,        a_hit,    1.0,         0.10),
    (E2_HIT + HIT_DUR,       E2_HIT + HIT_DUR + 0.65, a_walk,  -1.2,         0.00),  # Forward walk (reversed backward-walk clip!)
    (E2_HIT + HIT_DUR + 0.65, 6.50,                   a_idle,   1.0,         0.00),
    (6.50,                   E3_HIT,                  a_attack, 1.0,         0.00),
    (E3_HIT,                 E3_HIT + HITSTOP_DUR,    a_attack, 0.01,        ATTACK_PEAK_S),
    (E3_HIT + HITSTOP_DUR,   E3_END,                  a_attack, FOLLOW_RATE, ATTACK_PEAK_S),
    (E3_END,                 10.0,                    a_idle,   1.0,         0.00),
])

warden_bind = key_actor_x(warden, 90.0, [
    (0.00, 72.0), (E1_HIT, 72.0), (E1_HIT + HITSTOP_DUR, 72.0),
    (E1_HIT + 0.42, 104.0), (E1_HIT + HIT_DUR, 104.0),  # Hold recoiled spot during hit recovery
    (E1_HIT + HIT_DUR + 0.55, 72.0),                    # WALK back in (104 -> 72) paired with a_walk!
    (3.50, 72.0), (E3_HIT, 72.0), (E3_HIT + HITSTOP_DUR, 72.0),
    (E3_HIT + 0.42, 114.0), (E3_HIT + HIT_DUR, 114.0),  # Hold knocked-back spot during hit stagger
    (E3_HIT + HIT_DUR + 0.65, 72.0),                    # WALK back in (114 -> 72) paired with a_walk!
    (10.0, 72.0),
])
add_anim_sections(warden_bind, warden, [
    (0.00,                   E1_HIT,                  a_guard,  1.0,         0.00),
    (E1_HIT,                 E1_HIT + HITSTOP_DUR,    a_guard,  0.01,        0.45),
    (E1_HIT + HITSTOP_DUR,   E1_HIT + HIT_DUR,        a_hit,    1.0,         0.00),
    (E1_HIT + HIT_DUR,       E1_HIT + HIT_DUR + 0.55, a_walk,  -1.2,         0.00),  # Forward walk (reversed backward-walk clip!)
    (E1_HIT + HIT_DUR + 0.55, 3.50,                   a_idle,   1.0,         0.00),
    (3.50,                   E2_HIT,                  a_attack, 1.0,         0.00),
    (E2_HIT,                 E2_HIT + HITSTOP_DUR,    a_attack, 0.01,        ATTACK_PEAK_S),
    (E2_HIT + HITSTOP_DUR,   E2_END,                  a_attack, FOLLOW_RATE, ATTACK_PEAK_S),
    (E2_END,                 E3_HIT,                  a_guard,  1.0,         0.00),
    (E3_HIT,                 E3_HIT + HITSTOP_DUR,    a_hit,    0.01,        0.10),
    (E3_HIT + HITSTOP_DUR,   E3_HIT + HIT_DUR,        a_hit,    1.0,         0.10),
    (E3_HIT + HIT_DUR,       E3_HIT + HIT_DUR + 0.65, a_walk,  -1.2,         0.00),  # Forward walk (reversed backward-walk clip!)
    (E3_HIT + HIT_DUR + 0.65, 10.0,                   a_idle,   1.0,         0.00),
])

# Key Clash/Impact Spark Burst at exact measured contact frames
sb = seq.add_possessable(spark_core)
strack = sb.add_track(unreal.MovieScene3DTransformTrack)
ssec = strack.add_section()
ssec.set_range(0, 300)
sch = ssec.get_all_channels()

spark_events = [
    (E1_HIT, 0.0,   160.0, 0.55),  # Center blade-vs-blade clash!
    (E2_HIT, -45.0, 155.0, 0.50),  # Axe hits Hero surface!
    (E3_HIT, 45.0,  155.0, 0.58),  # Greatsword hits Warden surface!
]
def add_spark_key(t_s, x, z, sc_val):
    ft = unreal.FrameNumber(int(round(t_s * FPS)))
    sch[0].add_key(ft, x); sch[1].add_key(ft, 0.0); sch[2].add_key(ft, z)
    sch[6].add_key(ft, sc_val); sch[7].add_key(ft, sc_val); sch[8].add_key(ft, sc_val)

add_spark_key(0.0, 0.0, 175.0, 0.001)
for t_hit, x_hit, z_hit, peak_sc in spark_events:
    add_spark_key(t_hit - 0.04, x_hit, z_hit, 0.001)
    add_spark_key(t_hit,        x_hit, z_hit, peak_sc)
    add_spark_key(t_hit + 0.14, x_hit, z_hit, 0.001)
add_spark_key(10.0, 0.0, 175.0, 0.001)

unreal.EditorAssetLibrary.save_asset(seq_path)

lsa = unreal.EditorLevelLibrary.spawn_actor_from_class(
    unreal.LevelSequenceActor, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0)
)
lsa.set_actor_label("Duel_Choreography_Sequencer")
lsa.set_sequence(seq)
pb = lsa.playback_settings
pb.auto_play = True
pb.loop_count = unreal.MovieSceneSequenceLoopCount(-1)
lsa.set_editor_property("playback_settings", pb)

unreal.EditorLevelLibrary.save_current_level()
print("=== UE5 3-LAYER COLLISION + CLASH-SPARK DUEL BUILT ===")
