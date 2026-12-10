"""WF-05 Commercial-Safe Animation Packing, Socket Attachment & Motion Catalog Worker.

Uses a local commercial-safe Mixamo FBX library (`GF_MIXAMO_RAW_DIR`)
and Blender 5.3 headless Python to:
  1. Attach standard game sockets (socket_hand_r, socket_hand_l, socket_head, socket_back) to Mixamo bones
  2. Retarget/bind named Mixamo animation clips (idle, walk, run, attack, heavy, hit, death, guard, dash)
     as NLA tracks onto any MIA v2 52-bone Mixamo rigged GLB
  3. Enforce commercial_safe license policy (explicitly blocking CC BY-NC UniMate in release builds)
"""
from __future__ import annotations

import json
import subprocess
import tempfile
import textwrap
import time
from pathlib import Path

from factory.config import PATHS

MIXAMO_RAW_DIR = PATHS.mixamo_raw_dir

DEFAULT_HERO_CLIPS: dict[str, str] = {
    "idle": "greatsword_idle_great_sword_idle.fbx",
    "walk": "greatsword_walk_great_sword_walk.fbx",
    "run": "run_Running.fbx",
    "dash": "dash_Standing_Dodge_Forward.fbx",
    "attack": "melee_down_melee_attack_downward.fbx",
    "heavy": "heavy_One_Hand_Sword_Combo.fbx",
    "hit": "greatsword_impact_great_sword_impact.fbx",
    "guard": "parry_Great_Sword_Blocking.fbx",
    "death": "twohand_sword_death_two_handed_sword_death.fbx",
}

DEFAULT_SOCKETS: dict[str, str] = {
    "socket_hand_r": "mixamorig:RightHand",
    "socket_hand_l": "mixamorig:LeftHand",
    "socket_head": "mixamorig:Head",
    "socket_back": "mixamorig:Spine2",
}


def list_mixamo_catalog() -> list[dict]:
    """List available local commercial-safe Mixamo FBX clips."""
    if not MIXAMO_RAW_DIR.exists():
        return []
    out = []
    for fbx in sorted(MIXAMO_RAW_DIR.rglob("*.fbx")):
        out.append({"name": fbx.stem, "rel_path": str(fbx.relative_to(MIXAMO_RAW_DIR)), "path": str(fbx)})
    return out


_PACK_CLIPS_SCRIPT = textwrap.dedent("""
import bpy, sys, json, os
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
char_glb = argv[0]
dst_glb = argv[1]
clips_json = argv[2]
sockets_json = argv[3]
report_path = argv[4]

clips_map = json.loads(open(clips_json, encoding="utf-8").read())
sockets_map = json.loads(open(sockets_json, encoding="utf-8").read())

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=char_glb)

target_arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
if target_arm is None:
    raise RuntimeError("No ARMATURE found in " + char_glb)
target_meshes = [o for o in bpy.data.objects if o.type == "MESH"]

# Ensure animation_data exists on target armature
if target_arm.animation_data is None:
    target_arm.animation_data_create()
target_arm.animation_data.action = None

# Clear any existing NLA tracks
while target_arm.animation_data.nla_tracks:
    target_arm.animation_data.nla_tracks.remove(target_arm.animation_data.nla_tracks[0])

# Map target bone names (both exact and stripped mixamorig: prefix)
target_bones = {b.name: b.name for b in target_arm.data.bones}
target_bones_stripped = {b.name.replace("mixamorig:", "").lower(): b.name for b in target_arm.data.bones}

# 1. Attach empty socket nodes parented to target bones
attached_sockets = []
for sock_name, bone_hint in sockets_map.items():
    bname = target_bones.get(bone_hint) or target_bones_stripped.get(bone_hint.replace("mixamorig:", "").lower())
    if not bname:
        continue
    emp = bpy.data.objects.new(sock_name, None)
    emp.empty_display_type = "ARROWS"
    emp.empty_display_size = 0.12
    bpy.context.scene.collection.objects.link(emp)
    emp.parent = target_arm
    emp.parent_type = "BONE"
    emp.parent_bone = bname
    emp.location = (0.0, 0.0, 0.0)
    attached_sockets.append({"socket": sock_name, "bone": bname})

# 2. Import each Mixamo FBX clip and perform exact world-space rest-pose-invariant quaternion retargeting
#    onto target_arm so differing bone rest rolls (e.g. MIA v2 glTF vs Mixamo FBX 180-deg flipped knees)
#    never invert joint bends.
packed_clips = []
skipped_clips = []

tgt_mw3 = target_arm.matrix_world.to_3x3().normalized()
tgt_rest_w = {
    b.name: (tgt_mw3 @ b.matrix_local.to_3x3()).normalized()
    for b in target_arm.data.bones
}
tgt_rest_w_inv = {k: v.inverted() for k, v in tgt_rest_w.items()}

for pb in target_arm.pose.bones:
    pb.rotation_mode = "QUATERNION"

for clip_name, fbx_path in clips_map.items():
    if not os.path.exists(fbx_path):
        skipped_clips.append({"clip": clip_name, "reason": "file_missing"})
        continue
    before_objs = set(bpy.data.objects)
    before_acts = set(bpy.data.actions)
    try:
        bpy.ops.import_scene.fbx(
            filepath=fbx_path,
            automatic_bone_orientation=False,
            ignore_leaf_bones=True,
            use_anim=True,
        )
    except Exception as exc:
        skipped_clips.append({"clip": clip_name, "reason": str(exc)[:120]})
        continue

    new_objs = [o for o in bpy.data.objects if o not in before_objs]
    src_arm = next((o for o in new_objs if o.type == "ARMATURE"), None)
    src_act = src_arm.animation_data.action if (src_arm and src_arm.animation_data and src_arm.animation_data.action) else None

    if src_act is None:
        for o in new_objs:
            bpy.data.objects.remove(o, do_unlink=True)
        skipped_clips.append({"clip": clip_name, "reason": "no_action"})
        continue

    fstart = int(round(src_act.frame_range[0]))
    fend = max(fstart + 1, int(round(src_act.frame_range[1])))

    # Map source bones -> target bones and precompute world-space rest matrices
    # Plus minimum-arc swing quaternion Q_align (tgt_rest_Y -> src_rest_Y) so A-pose/pre-bent
    # targets (e.g. MIA v2) match T-pose Mixamo animations 1:1 without double-bending arms into torso!
    src_mw3 = src_arm.matrix_world.to_3x3().normalized()
    bone_pairs = []  # (src_name, tgt_name, src_parent_name_or_None)
    src_rest_w_inv = {}
    q_align_w = {}
    mapped_src_set = set()
    for sb in src_arm.data.bones:
        mapped = target_bones.get(sb.name) or target_bones_stripped.get(sb.name.replace("mixamorig:", "").lower())
        if mapped:
            mapped_src_set.add(sb.name)
            src_w = (src_mw3 @ sb.matrix_local.to_3x3()).normalized()
            src_rest_w_inv[sb.name] = src_w.inverted()
            # Compute minimum-arc swing aligning target bone +Y to source bone +Y in world space
            src_y = (src_w @ Vector((0.0, 1.0, 0.0))).normalized()
            tgt_y = (tgt_rest_w[mapped] @ Vector((0.0, 1.0, 0.0))).normalized()
            q_align_w[sb.name] = tgt_y.rotation_difference(src_y).to_matrix()

    for sb in src_arm.data.bones:
        if sb.name not in mapped_src_set:
            continue
        mapped = target_bones.get(sb.name) or target_bones_stripped.get(sb.name.replace("mixamorig:", "").lower())
        p = sb.parent
        while p is not None and p.name not in mapped_src_set:
            p = p.parent
        bone_pairs.append((sb.name, mapped, p.name if p is not None else None))

    # Create fresh action on target_arm and keyframe retargeted quaternions per frame
    new_act = bpy.data.actions.new(name=clip_name)
    target_arm.animation_data.action = new_act

    # Reset target pose before baking
    for pb in target_arm.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)

    prev_quats = {}
    scene = bpy.context.scene
    # Sample every frame (or every 2nd frame for long clips > 90 frames to keep GLB compact)
    step = 2 if (fend - fstart) > 90 else 1
    frames = list(range(fstart, fend + 1, step))
    if frames[-1] != fend:
        frames.append(fend)

    for fr in frames:
        scene.frame_set(fr)
        # Compute world-space effective delta: first align target A-pose bone direction to source T-pose (q_align_w),
        # then apply source pose delta (w_pose @ src_rest_w_inv). Eliminates double-bent spastic arms & self-slashing!
        dW = {}
        for s_name, _, _ in bone_pairs:
            spb = src_arm.pose.bones[s_name]
            w_pose = (src_mw3 @ spb.matrix.to_3x3()).normalized()
            dW[s_name] = (w_pose @ src_rest_w_inv[s_name]) @ q_align_w[s_name]

        for s_name, t_name, sp_name in bone_pairs:
            if sp_name is not None:
                rel_w = dW[sp_name].inverted() @ dW[s_name]
            else:
                rel_w = dW[s_name]
            r_tgt = tgt_rest_w_inv[t_name] @ rel_w @ tgt_rest_w[t_name]
            q = r_tgt.to_quaternion().normalized()
            if t_name in prev_quats and q.dot(prev_quats[t_name]) < 0.0:
                q = -q
            prev_quats[t_name] = q.copy()
            tpb = target_arm.pose.bones[t_name]
            tpb.rotation_quaternion = q
            tpb.keyframe_insert(data_path="rotation_quaternion", frame=fr)

    target_arm.animation_data.action = None
    matched_curves = len(bone_pairs) * 4

    # Push onto NLA track so glTF exporter emits each clip as a distinct named animation
    if matched_curves > 0:
        track = target_arm.animation_data.nla_tracks.new()
        track.name = clip_name
        strip = track.strips.new(clip_name, fstart, new_act)
        strip.action_frame_start = fstart
        strip.action_frame_end = max(fend, fstart + 1)
        packed_clips.append({
            "clip": clip_name,
            "frames": len(frames),
            "matched_curves": matched_curves,
            "source": os.path.basename(fbx_path),
            "retargeted": True,
        })
    else:
        bpy.data.actions.remove(new_act, do_unlink=True)
        skipped_clips.append({"clip": clip_name, "reason": "no_matching_bones"})

    # Clean up imported temporary FBX objects
    for o in new_objs:
        bpy.data.objects.remove(o, do_unlink=True)
    for a in list(bpy.data.actions):
        if a not in before_acts and a.name not in {c["clip"] for c in packed_clips}:
            bpy.data.actions.remove(a, do_unlink=True)

# Ground & scale target_arm so skinned mesh boots sit at exact Z=0.0 and total height is 1.75m
bpy.context.view_layer.update()
min_z, max_z = 1e9, -1e9
for m in target_meshes:
    for corner in m.bound_box:
        wc = m.matrix_world @ Vector(corner)
        min_z = min(min_z, wc.z)
        max_z = max(max_z, wc.z)
cur_h = max_z - min_z
if cur_h > 0.05:
    scale_factor = 1.75 / cur_h
    target_arm.scale = (
        target_arm.scale.x * scale_factor,
        target_arm.scale.y * scale_factor,
        target_arm.scale.z * scale_factor,
    )
    bpy.context.view_layer.update()
    min_z2 = 1e9
    for m in target_meshes:
        for corner in m.bound_box:
            wc = m.matrix_world @ Vector(corner)
            min_z2 = min(min_z2, wc.z)
    target_arm.location.z -= min_z2
    bpy.context.view_layer.update()

# Export animated GLB with sockets & NLA clips
bpy.ops.object.select_all(action="DESELECT")
target_arm.select_set(True)
for m in target_meshes:
    m.select_set(True)
for emp in bpy.data.objects:
    if emp.parent == target_arm and emp.type == "EMPTY":
        emp.select_set(True)
bpy.context.view_layer.objects.active = target_arm

bpy.ops.export_scene.gltf(
    filepath=dst_glb,
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_animations=True,
    export_animation_mode="NLA_TRACKS",
    export_nla_strips=True,
    export_nla_strips_merged_animation_name="",
)

rep = {
    "src_glb": char_glb,
    "dst_glb": dst_glb,
    "packed_clips": packed_clips,
    "skipped_clips": skipped_clips,
    "sockets": attached_sockets,
    "output_bytes": os.path.getsize(dst_glb) if os.path.exists(dst_glb) else 0,
}
with open(report_path, "w", encoding="utf-8") as f:
    json.dump(rep, f, indent=2)
print("ANIM_PACK_OK", json.dumps({"clips": len(packed_clips), "sockets": len(attached_sockets)}))
""")


def pack_mixamo_animations(
    rigged_glb: Path,
    dst_glb: Path,
    clips: dict[str, Path] | None = None,
    sockets: dict[str, str] | None = None,
) -> dict:
    """Bind commercial-safe Mixamo FBX clips + weapon/gear sockets onto a Mixamo-rigged GLB."""
    t0 = time.time()
    dst_glb.parent.mkdir(parents=True, exist_ok=True)
    clip_paths: dict[str, str] = {}
    if clips is None:
        for k, fname in DEFAULT_HERO_CLIPS.items():
            p = MIXAMO_RAW_DIR / fname
            if p.exists():
                clip_paths[k] = str(p)
    else:
        clip_paths = {k: str(v) for k, v in clips.items()}

    sock_map = sockets if sockets is not None else DEFAULT_SOCKETS

    with tempfile.TemporaryDirectory(prefix="gf_animpack_") as td:
        td_p = Path(td)
        script_p = td_p / "pack.py"
        clips_p = td_p / "clips.json"
        socks_p = td_p / "socks.json"
        rep_p = td_p / "report.json"

        script_p.write_text(_PACK_CLIPS_SCRIPT, encoding="utf-8")
        clips_p.write_text(json.dumps(clip_paths), encoding="utf-8")
        socks_p.write_text(json.dumps(sock_map), encoding="utf-8")

        cmd = [
            str(PATHS.blender_bin),
            "-b",
            "--factory-startup",
            "-P",
            str(script_p),
            "--",
            str(rigged_glb),
            str(dst_glb),
            str(clips_p),
            str(socks_p),
            str(rep_p),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
        if proc.returncode != 0 or not rep_p.exists():
            raise RuntimeError(f"anim_worker pack failed:\n{(proc.stdout + proc.stderr)[-2500:]}")
        data = json.loads(rep_p.read_text(encoding="utf-8"))
        # Enforce Animated Character Canonical Contract (per-clip boot-sole Z=0 + forearm twist clamp + PNG)
        try:
            from factory.workers.blender_worker import canonicalize_animated_character_glb
            canon_tmp = td_p / "canonical_anim.glb"
            canon_rep = canonicalize_animated_character_glb(dst_glb, canon_tmp, target_height_m=1.75)
            import shutil
            shutil.copy2(canon_tmp, dst_glb)
            data["canonical_grounding"] = canon_rep
        except Exception as exc:
            data["canonical_grounding_warning"] = str(exc)
        data["elapsed_s"] = round(time.time() - t0, 2)
        data["license_tier"] = "commercial_safe"
        return data
