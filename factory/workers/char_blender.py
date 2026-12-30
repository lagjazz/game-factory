"""Runs inside Blender: rigged GLB + Mixamo FBX clips + weapon -> animated GLB, blade tracks, sprite frames.

Character space in the JSON: metres, +x forward, +y left, +z up, origin between the feet. The GLB faces +Z (glTF).
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

JOB = json.load(open(sys.argv[sys.argv.index("--") + 1]))
sys.path.insert(0, JOB["workers"])  # the script runs from a temp copy
import strikes  # noqa: E402  (plain numpy, tested in tests/test_strikes.py)
import hinge  # noqa: E402  (plain numpy, tested in tests/test_hinge.py)
import torso as torsos  # noqa: E402  (plain numpy, tested in tests/test_torso.py)
import timing  # noqa: E402  (plain Python, tested in tests/test_timing.py)
import fist as fists  # noqa: E402  (plain numpy, tested in tests/test_fist.py)
import feet  # noqa: E402  (plain numpy, tested in tests/test_feet.py)
import twists  # noqa: E402  (plain numpy, tested in tests/test_twists.py)
import mesh_strays  # noqa: E402  (plain numpy, tested in tests/test_mesh_strays.py)
OUT = JOB["out"]
FPS = JOB.get("fps", 30)  # poses a second in the baked clips
COARSE = max(1, round(FPS / 30))  # blows are found on every COARSE-th pose: the finder is tuned to 30 a second
IN_PLACE = {"idle", "walk", "run", "jump"}
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def local_verts(m):
    co = np.empty(len(m.data.vertices) * 3, np.float32)
    m.data.vertices.foreach_get("co", co)
    return co.reshape(-1, 3)


def world_verts(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        ev.to_mesh_clear()
        yield co.reshape(-1, 3) @ np.array(o.matrix_world.to_3x3()).T + np.array(o.matrix_world.translation)


def load_character():
    bpy.ops.import_scene.gltf(filepath=JOB["model"])
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    for o in [o for o in bpy.data.objects if o.type == "EMPTY" or (o.type == "MESH" and not o.vertex_groups)]:
        bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if arm.animation_data:
        arm.animation_data_clear()
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
        pb.rotation_mode = "QUATERNION"
    for m in meshes:  # a vertex no bone owns would stay behind and stretch the skin into spikes
        loose = [v.index for v in m.data.vertices if sum(g.weight for g in v.groups) < 1e-4]
        if loose:
            m.vertex_groups.get(bone_named(arm, "Hips")).add(loose, 1.0, "REPLACE")
    hand_tails(arm)
    forearm_twists(arm, meshes)
    limb_twists(arm, meshes)
    solid_skins(meshes)
    faces = sum(len(m.data.polygons) for m in meshes)
    for m in meshes:
        if faces > JOB["faces"]:
            mod = m.modifiers.new("dec", "DECIMATE")
            mod.ratio = JOB["faces"] / faces
            m.modifiers.move(len(m.modifiers) - 1, 0)
            bpy.context.view_layer.objects.active = m
            old = local_verts(m)
            bpy.ops.object.modifier_apply(modifier="dec")
            co, moved = mesh_strays.pull_back(local_verts(m), old)
            if moved:
                m.data.vertices.foreach_set("co", co.ravel())
                m.data.update()
    bpy.context.view_layer.update()
    co = np.concatenate(list(world_verts(meshes)))
    lo, hi = co.min(0), co.max(0)
    s = JOB["height"] / (hi[2] - lo[2])
    hips = bone_named(arm, "Hips")
    hx = arm.matrix_world @ arm.data.bones[hips].head_local
    top = [o for o in [arm, *meshes] if o.parent is None]
    M = Matrix.Scale(s, 4) @ Matrix.Translation((-hx.x, -hx.y, -lo[2]))
    for o in top:
        o.matrix_world = M @ o.matrix_world
    bpy.ops.object.select_all(action="DESELECT")
    for o in [arm, *meshes]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.context.view_layer.update()
    arm.animation_data_create()
    return arm, meshes


CUTOUT = ("hair", "lash", "moustache", "mustache", "beard", "brow", "fur")  # cards that really need see-through bits


def solid_skins(meshes):
    """Skin and clothes drawn solid; hair, lashes and beards cut out (glTF MASK), never blended. An FBX character
    (Mixamo) comes in with every texture's alpha wired to the shader, so the glTF had skin, trousers and boots as
    BLEND: blended surfaces do not hide what is behind them, and a leg or an arm showed through the body."""
    for mat in {s.material for m in meshes for s in m.material_slots if s.material and s.material.use_nodes}:
        tree = mat.node_tree
        bsdf = next((n for n in tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None or not bsdf.inputs["Alpha"].links:
            continue
        link = bsdf.inputs["Alpha"].links[0]
        src = link.from_socket
        tree.links.remove(link)
        if any(w in mat.name.lower() for w in CUTOUT):
            cut = tree.nodes.new("ShaderNodeMath")  # the glTF exporter writes Round on alpha as MASK, cutoff 0.5
            cut.operation = "ROUND"
            tree.links.new(src, cut.inputs[0])
            tree.links.new(cut.outputs[0], bsdf.inputs["Alpha"])
        else:
            bsdf.inputs["Alpha"].default_value = 1.0


def hand_tails(arm):
    """Each hand bone ends at its middle finger's knuckle. A glTF keeps no bone tails: the importer guesses them, and
    for a Mixamo rig exported at 0.01 scale it made the hands metres long, so a fist (strikes.LIMBS: 60% along the
    hand) was tracked 4 m away and no blow reached anyone."""
    knuckles = {}
    for side in ("Left", "Right"):
        try:
            knuckles[bone_named(arm, side + "Hand")] = bone_named(arm, side + "HandMiddle1")
        except StopIteration:
            continue
    if not knuckles:
        return
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    for hand, knuckle in knuckles.items():
        if (eb[knuckle].head - eb[hand].head).length > 1e-6:
            eb[hand].tail = eb[knuckle].head.copy()
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"


def forearm_twists(arm, meshes):
    """A rig with no lower-arm twist bone (Mixamo) gets one per forearm, and the forearm's skin is shared with it from
    nothing at the elbow to all of it at the wrist. Without it the hand alone carries the forearm's roll and the skin
    at the wrist wrings like a towel (a clip's knockdown rolls the forearm 150-170 degrees); twist_half turns it half
    as far as the hand, the way the bones of a forearm share pronation."""
    if any("twist" in key(b.name) and "lowerarm" in key(b.name) for b in arm.data.bones):
        return
    sides = []
    for side in ("Left", "Right"):
        try:
            fa, hand = bone_named(arm, side + "ForeArm"), bone_named(arm, side + "Hand")
        except StopIteration:
            continue
        sides.append((side, fa, hand))
    if not sides:
        return
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    spans = {}
    for side, fa, _ in sides:
        f = eb[fa]
        t = eb.new(side + "LowerArmTwist")
        t.head, t.tail, t.roll, t.parent, t.use_deform = f.head.copy(), f.head.lerp(f.tail, 0.5), f.roll, f, True
        spans[fa] = (t.name, arm.matrix_world @ f.head, arm.matrix_world @ f.tail)
    bpy.ops.object.mode_set(mode="OBJECT")
    for m in meshes:
        co = np.array([tuple(m.matrix_world @ v.co) for v in m.data.vertices])
        for fa, (tw, a, b) in spans.items():
            g = m.vertex_groups.get(fa)
            if g is None:
                continue
            a, b = np.array(a), np.array(b)
            t = np.clip((co - a) @ (b - a) / max(float((b - a) @ (b - a)), 1e-9), 0, 1)
            gt = m.vertex_groups.get(tw) or m.vertex_groups.new(name=tw)
            for v in m.data.vertices:
                w = next((x.weight for x in v.groups if x.group == g.index), 0.0)
                if w > 0:
                    g.add([v.index], w * (1 - t[v.index]), "REPLACE")
                    gt.add([v.index], w * t[v.index], "REPLACE")
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"


def limb_twists(arm, meshes):
    """A twist bone at the root of each upper arm and thigh (twists.py) that owns the skin at the shoulder or hip and
    none at the elbow or knee; turn_back keys it to undo half the limb's roll. A rig that has them already is left."""
    if any("twist" in key(b.name) and ("upperarm" in key(b.name) or "thigh" in key(b.name)) for b in arm.data.bones):
        return
    found = []
    for side in ("Left", "Right"):
        for limb, (after, name) in twists.LIMBS.items():
            try:
                found.append((bone_named(arm, side + limb), bone_named(arm, side + after), side + name))
            except StopIteration:
                continue
    if not found:
        return
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    spans = {}
    for limb, after, name in found:
        f, end = eb[limb], eb[after].head
        t = eb.new(name)
        t.head, t.tail, t.roll, t.parent, t.use_deform = f.head.copy(), f.head.lerp(f.tail, 0.5), f.roll, f, True
        spans[limb] = (t.name, arm.matrix_world @ f.head, arm.matrix_world @ end)
    bpy.ops.object.mode_set(mode="OBJECT")
    for m in meshes:
        co = np.array([tuple(m.matrix_world @ v.co) for v in m.data.vertices])
        for limb, (tw, a, b) in spans.items():
            g = m.vertex_groups.get(limb)
            if g is None:
                continue
            a, b = np.array(a), np.array(b)
            t = (co - a) @ (b - a) / max(float((b - a) @ (b - a)), 1e-9)
            gt = m.vertex_groups.get(tw) or m.vertex_groups.new(name=tw)
            for v in m.data.vertices:
                w = next((x.weight for x in v.groups if x.group == g.index), 0.0)
                if w > 0:
                    s = twists.share(t[v.index])
                    g.add([v.index], w * (1 - s), "REPLACE")
                    gt.add([v.index], w * s, "REPLACE")
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"


def turn_back(arm, poses):
    """Each upper-arm and thigh twist bone keyed to turn back half its limb's roll (twists.counter)."""
    pairs = [(b.parent.name, b.name) for b in arm.data.bones
             if b.parent and "twist" in key(b.name) and ("upperarm" in key(b.name) or "thigh" in key(b.name))]
    return [(o, {**q, **{tw: Quaternion(twists.counter(tuple(q[limb]))) for limb, tw in pairs if limb in q}}) for o, q in poses]


def key(name):
    return name.split(":")[-1].lower()


def bone_named(arm, name):
    return next(b.name for b in arm.data.bones if key(b.name) == name.lower())


def depth(bone):
    d = 0
    while bone.parent:
        bone, d = bone.parent, d + 1
    return d


def twist_drivers(arm, mapped):
    """Lower-arm twist bones: (twist bone, its parent, the hand beside it). They turn half as far as the hand does
    about the forearm, the way Unreal drives them; the clip's own twist keys are not used."""
    out = []
    for b in arm.data.bones:
        if "twist" in key(b.name) and "lowerarm" in key(b.name) and b.parent:
            hand = next((c for c in b.parent.children if c.name in mapped and "twist" not in key(c.name)), None)
            if hand:
                out.append((b.name, b.parent, hand))
    return out


def wrist_roll(drivers, q):
    """A forearm's turn about its own axis moves to the wrist: the hand ends up exactly where it was, the elbow stays a
    hinge, and twist_half spreads the turn along the forearm. Pronation lives near the wrist; at the elbow it wrings."""
    for _, fa, hand in drivers:
        if fa.name not in q or hand.name not in q:
            continue
        swing, angle = q[fa.name].to_swing_twist("Y")
        roll = Quaternion((0, 1, 0), angle)
        mh = (fa.matrix_local.inverted() @ hand.matrix_local).to_quaternion()
        q[fa.name] = swing
        q[hand.name] = mh.inverted() @ roll @ mh @ q[hand.name]


def twist_half(arm, drivers, q):
    for tw, fa, hand in drivers:
        mh = (fa.matrix_local.inverted() @ hand.matrix_local).to_quaternion()
        turn = (mh @ q.get(hand.name, Quaternion()) @ mh.inverted()).to_swing_twist("Y")[1]
        mt = (fa.matrix_local.inverted() @ arm.data.bones[tw].matrix_local).to_quaternion()
        q[tw] = mt.inverted() @ Quaternion((0, 1, 0), turn * 0.5) @ mt


def hinge_limbs(arm, mapped):
    """Elbows and knees of our rig: (upper, lower, end, rest of lower in upper, rest of end in lower, hinge in the
    lower bone's frame), for the limbs the clip moves. The hinge comes from our rest pose: an elbow folds forward,
    a knee backward; forward is the way the toes point."""
    B = lambda n: arm.data.bones[bone_named(arm, n)]  # noqa: E731
    try:
        fwd = B("LeftToeBase").head_local - B("LeftFoot").head_local
    except StopIteration:
        return []
    fwd.z = 0
    fwd = np.array(fwd.normalized())
    out = []
    for side in ("Left", "Right"):
        for names, bend in ((("Arm", "ForeArm", "Hand"), fwd), (("UpLeg", "Leg", "Foot"), -fwd)):
            try:
                up, lo, end = (B(side + n) for n in names)
            except StopIteration:
                continue
            if lo.name not in mapped or up.name not in mapped:
                continue
            rf = np.array((up.matrix_local.inverted() @ lo.matrix_local).to_3x3())
            re = np.array((lo.matrix_local.inverted() @ end.matrix_local).to_3x3())
            out.append((up.name, lo.name, end.name, rf, re, hinge.axis(np.array(lo.matrix_local.to_3x3()), bend)))
    return out


def onto_hinges(limbs, q, rolls):
    """Each elbow and knee re-rolled onto its hinge (hinge.solve); rolls carries each limb's roll to the next frame."""
    for up, lo, end, rf, re, h in limbs:
        if lo not in q:
            continue
        M = lambda n: np.array(q.get(n, Quaternion()).to_matrix())  # noqa: E731
        u, f, e, rolls[lo] = hinge.solve(M(up), M(lo), M(end), rf, re, h, rolls.get(lo))
        for n, m in ((up, u), (lo, f), (end, e)):
            q[n] = Matrix([list(r) for r in m]).to_quaternion()


def retarget(arm, fbx):
    """Poses of one FBX clip on our rig: [(hips offset in metres, {bone: quaternion})], one entry per source frame.

    The clip's rest pose need not be ours (Unreal packs rest in a guard, ours in a T-pose). Each source bone is first
    swung onto our rest direction from the trunk outwards, a child inheriting its parent's swing: per-bone shortest
    swings would leave upper arm and forearm with unrelated rolls, and the forearm skin wrings like a towel."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=fbx, automatic_bone_orientation=False, ignore_leaf_bones=True)
    new = [o for o in bpy.data.objects if o not in before]
    src = next(o for o in new if o.type == "ARMATURE")
    f0, f1 = (round(v) for v in src.animation_data.action.frame_range)
    step = scene.render.fps / scene.render.fps_base / FPS  # source frames per frame of ours: 2 for 60 fps mocap
    frames = [f0 + i * step for i in range(int((f1 - f0) / step) + 1)]
    tm = arm.matrix_world.to_3x3().normalized()
    sm = src.matrix_world.to_3x3().normalized()
    tgt = {key(b.name): b.name for b in arm.data.bones}
    pairs = sorted((b for b in src.data.bones if key(b.name) in tgt and "twist" not in key(b.name)), key=depth)
    names = {b.name for b in pairs}
    trest = {t: (tm @ arm.data.bones[t].matrix_local.to_3x3()).normalized() for t in tgt.values()}
    srest, align, parent, swing = {}, {}, {}, {}
    for b in pairs:  # parents first
        r = (sm @ b.matrix_local.to_3x3()).normalized()
        srest[b.name] = r.inverted()
        p = b.parent
        while p is not None and p.name not in names:
            p = p.parent
        parent[b.name] = p.name if p else None
        inherited = swing[p.name] if p else Matrix.Identity(3)
        swing[b.name] = (inherited @ r.col[1]).rotation_difference(trest[tgt[key(b.name)]].col[1]).to_matrix() @ inherited
        align[b.name] = swing[b.name].inverted()
    drivers = twist_drivers(arm, {tgt[key(b.name)] for b in pairs})
    limbs, rolls = hinge_limbs(arm, {tgt[key(b.name)] for b in pairs}), {}
    hips_s, hips_t = bone_named(src, "Hips"), bone_named(arm, "Hips")
    rest_s = src.matrix_world @ src.data.bones[hips_s].head_local
    ratio = (arm.matrix_world @ arm.data.bones[hips_t].head_local).z / max(rest_s.z, 1e-6)
    poses, prev = [], {}
    for f in frames:
        scene.frame_set(int(f), subframe=f % 1)
        dW = {b.name: (sm @ src.pose.bones[b.name].matrix.to_3x3()).normalized() @ srest[b.name] @ align[b.name] for b in pairs}
        q = {}
        for b in pairs:
            t = tgt[key(b.name)]
            rel = dW[parent[b.name]].inverted() @ dW[b.name] if parent[b.name] else dW[b.name]
            q[t] = (trest[t].inverted() @ rel @ trest[t]).to_quaternion()
        wrist_roll(drivers, q)
        onto_hinges(limbs, q, rolls)
        twist_half(arm, drivers, q)
        for t, r in q.items():
            if t in prev and r.dot(prev[t]) < 0:
                q[t] = r = -r
            prev[t] = r
        poses.append(((src.matrix_world @ src.pose.bones[hips_s].head - rest_s) * ratio, q))
    for o in new:
        bpy.data.objects.remove(o, do_unlink=True)
    return poses


def turn_about(arm, child, parent):
    """Degrees `child` turns about its own axis against `parent`, from the rest pose (posed now)."""
    c, p = arm.pose.bones[child], arm.pose.bones[parent]
    rest = (p.bone.matrix_local.inverted() @ c.bone.matrix_local).to_quaternion()
    now = (p.matrix.inverted() @ c.matrix).to_quaternion()
    return abs(math.degrees((now @ rest.inverted()).to_swing_twist("Y")[1]))


def elbow_turn(arm, drivers):
    """The largest turn about its own axis between neighbouring pieces of skin on the arms: upper arm to forearm, and
    forearm to hand, shared by the twist bone when there is one. Past 90 degrees the skin wrings like a towel."""
    worst, twisted = 0.0, {fa.name: tw for tw, fa, _ in drivers}
    for side in ("Left", "Right"):
        try:
            up, fa, hand = (bone_named(arm, side + n) for n in ("Arm", "ForeArm", "Hand"))
        except StopIteration:
            continue
        wrist = turn_about(arm, hand, fa) - (turn_about(arm, twisted[fa], fa) if fa in twisted else 0)
        worst = max(worst, turn_about(arm, fa, up), abs(wrist))
    return worst



def set_pose(arm, pose):
    off, quats = pose
    for t, q in quats.items():
        arm.pose.bones[t].rotation_quaternion = q
    h = bone_named(arm, "Hips")
    rest = arm.matrix_world.to_3x3() @ arm.data.bones[h].matrix_local.to_3x3()
    arm.pose.bones[h].location = rest.inverted() @ Vector(off)
    bpy.context.view_layer.update()


def smooth(x, n):
    return np.convolve(np.pad(x, n // 2, mode="edge"), np.ones(n) / n, "valid")


def ground(arm, meshes, poses, flying):
    """Move the hips so that the lowest vertex touches the floor."""
    low = []
    for p in poses:
        set_pose(arm, p)
        low.append(min(v[:, 2].min() for v in world_verts(meshes)))
    low = np.array(low)
    fix = np.full(len(low), low[:3].min()) if flying else smooth(low, 4 * COARSE + 1)
    return [(Vector((o.x, o.y, o.z - float(d))), q) for (o, q), d in zip(poses, fix)]


def palm(arm, side):
    w = arm.matrix_world
    hand = arm.pose.bones[bone_named(arm, side + "Hand")]
    mid = next((b for b in arm.pose.bones if key(b.name) == (side + "HandMiddle1").lower()), None)
    end = w @ (mid.head if mid else hand.tail)
    return (w @ hand.head).lerp(end, 0.75), (w @ hand.matrix).to_3x3().normalized()


def attach_weapon(arm, poses):
    """Blade along the line of the two fists, edge toward the knuckles."""
    w = JOB["weapon"]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=w["model"])
    new = [o for o in bpy.data.objects if o not in before]
    mesh = [o for o in new if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in mesh:
        o.data.transform(o.matrix_world)
        o.parent = None
        o.matrix_world = Matrix.Identity(4)
        o.select_set(True)
    bpy.context.view_layer.objects.active = mesh[0]
    if len(mesh) > 1:
        bpy.ops.object.join()
    weapon = bpy.context.view_layer.objects.active
    for o in new:
        if o.name in bpy.data.objects and o is not weapon:
            bpy.data.objects.remove(o, do_unlink=True)
    weapon.name = "weapon"
    if len(weapon.data.polygons) > 6000:
        mod = weapon.modifiers.new("dec", "DECIMATE")
        mod.ratio = 6000 / len(weapon.data.polygons)
        bpy.ops.object.modifier_apply(modifier="dec")
    co = np.empty(len(weapon.data.vertices) * 3, np.float32)
    weapon.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    size = co.max(0) - co.min(0)
    if JOB.get("hold", "blade") == "blade":
        mesh_strays.check_upright(size, w["model"])
    scale = w.get("length", float(size[2])) / float(size[2])
    weapon.data.transform(Matrix.Scale(scale, 4))
    top = float(co[:, 2].max()) * scale
    if JOB.get("hold") == "gun":
        return hold_gun(arm, poses, weapon, top)
    dirs = []
    for p in poses[:: max(1, len(poses) // 20)]:
        set_pose(arm, p)
        (r, hand), (left, _) = palm(arm, "Right"), palm(arm, "Left")
        d = hand.inverted() @ (r - left).normalized()
        dirs.append(d)
    blade = sum(dirs, Vector()).normalized()
    agree = sum(d.dot(blade) for d in dirs) / len(dirs)
    edge = Vector((0, 1, 0))
    edge = (edge - blade * edge.dot(blade)).normalized()
    wide = 0 if size[0] >= size[1] else 1
    cols = [None, None, blade]
    cols[wide] = edge
    cols[1 - wide] = blade.cross(edge) if wide == 0 else edge.cross(blade)
    local = Matrix(cols).transposed()
    set_pose(arm, poses[0])
    pos, hand = palm(arm, "Right")
    hb = bone_named(arm, "RightHand")
    weapon.parent, weapon.parent_type, weapon.parent_bone = arm, "BONE", hb
    bpy.context.view_layer.update()
    weapon.matrix_world = Matrix.Translation(pos) @ (hand @ local).to_4x4()
    bpy.context.view_layer.update()
    return weapon, top, agree


def hold_gun(arm, poses, gun, top):
    """A gun (barrel on +Z, top on +Y, origin at its grip; gf gun-prep) in the right palm, the barrel out through the
    left hand, its top as near the sky as the hands allow."""
    fwd, sky = Vector(), Vector()
    for p in poses[:: max(1, len(poses) // 20)]:
        set_pose(arm, p)
        (r, hand), (left, _) = palm(arm, "Right"), palm(arm, "Left")
        inv = hand.inverted()
        fwd += inv @ (left - r).normalized()
        sky += inv @ Vector((0, 0, 1))
    fwd.normalize()
    up = (sky - fwd * sky.dot(fwd)).normalized()
    local = Matrix((up.cross(fwd), up, fwd)).transposed()  # gun X, Y, Z in the hand's frame
    set_pose(arm, poses[0])
    pos, hand = palm(arm, "Right")
    gun.parent, gun.parent_type, gun.parent_bone = arm, "BONE", bone_named(arm, "RightHand")
    bpy.context.view_layer.update()
    gun.matrix_world = Matrix.Translation(pos) @ (hand @ local).to_4x4()
    bpy.context.view_layer.update()
    return gun, top, 1.0


def to_char(v):
    return [round(-v.y, 3), round(v.x, 3), round(v.z, 3)]


def grip_axis(arm):
    """The way a stick lies in the right fist, tip toward the thumb, in the hand bone's own axes. Every model here rests
    in a T-pose with its palms down: there the thumb points where the body faces."""
    bone = arm.data.bones[bone_named(arm, "RightHand")]
    return ((arm.matrix_world @ bone.matrix_local).to_3x3().normalized().inverted() @ Vector((0, -1, 0))).normalized()


def grasp(arm, poses, roll):
    """The hands of an armed clip rolled about the fingers so the stick runs along the fist, not through the palm.
    roll: degrees for the right and the left hand (measured on the pack: which way it holds its weapon)."""
    turns = {bone_named(arm, side + "Hand"): Quaternion((0, 1, 0), math.radians(deg)) for side, deg in zip(("Right", "Left"), roll) if deg}
    return [(o, {**q, **{b: q.get(b, Quaternion()) @ t for b, t in turns.items()}}) for o, q in poses]


def limb_tracks(arm, poses):
    """Where each striking point is, frame by frame, in character space, and where it reaches out from (shoulder, hip):
    ({limb: [[x, y, z], ...]}, {limb: [[x, y, z], ...]})."""
    w = arm.matrix_world
    bones = {k: (arm.pose.bones[bone_named(arm, b)], t) for k, (b, t) in strikes.LIMBS.items()}
    root_bones = {k: arm.pose.bones[bone_named(arm, b)] for k, b in strikes.ROOTS.items()}
    hip_bone = arm.pose.bones[bone_named(arm, "Hips")]
    out = {k: [] for k in (*strikes.LIMBS, "tip")}  # tip: a metre up the stick in the right fist (an armed clip)
    roots = {k: [] for k in out}
    axis, hand = grip_axis(arm), bones["rfist"][0]
    hips = []
    for p in poses:
        set_pose(arm, p)
        for k, (pb, t) in bones.items():
            out[k].append(to_char(w @ pb.head.lerp(pb.tail, t)))
            roots[k].append(to_char(w @ root_bones[k].head))
        fist = w @ hand.head.lerp(hand.tail, bones["rfist"][1])
        out["tip"].append(to_char(fist + ((w @ hand.matrix).to_3x3().normalized() @ axis).normalized()))
        roots["tip"].append(roots["rfist"][-1])
        hips.append(to_char(w @ hip_bone.head))
    return out, roots, hips


def coarse(tracks):
    """Tracks at the 30 poses a second the blow finder (strikes.py) is tuned to."""
    return {k: v[::COARSE] for k, v in tracks.items()}


def fine(blows):
    """Blows found on coarse tracks, in poses of ours."""
    return [[a * COARSE, b * COARSE] for a, b in blows]


def named_limbs(spec, limbs, roots):
    """The limbs a clip names ("limb": "rfoot" or a list), or all of them. "point": what is held points ahead all through
    the clip (a thrust: a stick lies across a fist, and no straight arm can aim it), and the game draws it so."""
    if spec.get("point"):
        limbs = {**limbs, "tip": [[round(x + 1, 3), y, z] for x, y, z in limbs["rfist"]]}
    want = "tip" if spec.get("armed") else spec.get("limb")
    if not want:
        return {k: v for k, v in limbs.items() if k != "tip"}, {k: v for k, v in roots.items() if k != "tip"}
    want = [want] if isinstance(want, str) else want
    return {k: limbs[k] for k in want}, {k: roots[k] for k in want}


def tracks(arm, weapon, top, poses):
    base, tip = [], []
    for p in poses:
        set_pose(arm, p)
        if weapon:
            m = weapon.matrix_world
            base.append(to_char(m @ Vector((0, 0, top * 0.12))))
            tip.append(to_char(m @ Vector((0, 0, top))))
        else:
            r, _ = palm(arm, "Right")
            base.append(to_char(r))
            tip.append(to_char(r))
    return base, tip


def windows(tip, speed, v=None):
    """[start, end] frame pairs where the tip moves fast enough to cut (v: per-frame step lengths, when known)."""
    v = smooth((np.linalg.norm(np.diff(np.array(tip), axis=0), axis=1) if v is None else np.asarray(v)[1:]) * FPS * speed, 3)
    on = v > 0.45 * v.max()
    out = []
    for i, flag in enumerate(on):
        if flag and (i == 0 or not on[i - 1]):
            out.append([i, i])
        if flag:
            out[-1][1] = i + 1
    merged = []
    for w in out:
        if merged and w[0] - merged[-1][1] < 0.16 * FPS * speed:
            merged[-1][1] = w[1]
        else:
            merged.append(w)
    return sorted(sorted(merged, key=lambda w: -float(v[w[0] : w[1]].max()))), v


def cut(spec, tip, wins=None, frames=None):
    """Attack clips: (name, first, last, window) with the dead time before and after the swing removed.
    A clip with "hits": n stays whole and keeps its n fastest blows: window is then a list of them.
    wins: the blows when already found (bare hands: strikes.find_blows), else the blade tip's fast runs."""
    speed = spec.get("speed", 1.0)
    n = len(tip) if tip is not None else frames
    if wins is None:
        wins, _ = windows(tip, speed)
    if spec.get("hits", 1) > 1:
        if len(wins) < spec["hits"]:
            raise SystemExit(f"clip {spec['name']}: wanted {spec['hits']} hits, found {len(wins)}")
        keep = sorted(sorted(wins, key=lambda w: -(w[1] - w[0]))[: spec["hits"]])
        pre, post = spec.get("windup", 0.35) * FPS * speed, spec.get("recover", 0.45) * FPS * speed
        first, last = int(max(0, keep[0][0] - pre)), int(min(n - 1, keep[-1][1] + post))
        return [(spec["name"], first, last, [[a - first, b - first] for a, b in keep])]
    names = spec.get("split") or [spec["name"]]
    if len(wins) < len(names):
        raise SystemExit(f"clip {spec['name']}: wanted {len(names)} swings, found {len(wins)}")
    if len(wins) > len(names) and tip is None:  # bare hands: the longest blows
        wins = sorted(sorted(wins, key=lambda w: -(w[1] - w[0]))[: len(names)])
    elif len(wins) > len(names):  # keep the ones that travel furthest, in time order
        t = np.array(tip)
        far = sorted(wins, key=lambda w: -np.linalg.norm(np.diff(t[w[0] : w[1] + 1], axis=0), axis=1).sum())[: len(names)]
        wins = sorted(far)
    pre, post = spec.get("windup", 0.35) * FPS * speed, spec.get("recover", 0.45) * FPS * speed
    if spec.get("timing"):  # the whole clip unless cut: its wind-up becomes the startup, its way back the recovery
        pre = pre if "windup" in spec else n
        post = post if "recover" in spec else n
    out, floor = [], 0
    for i, (name, (a, b)) in enumerate(zip(names, wins)):
        stop = wins[i + 1][0] if i + 1 < len(wins) else n
        last = int(min(n - 1, b + post, max(b + 2, stop)))
        first = int(max(floor, a - pre, 0))
        out.append((name, first, last, [a - first, b - first]))
        floor = b
    return out


def bake(arm, name, poses):
    act = bpy.data.actions.new(name)
    arm.animation_data.action = act
    h = bone_named(arm, "Hips")
    for f, p in enumerate(poses):
        set_pose(arm, p)
        for t in p[1]:
            arm.pose.bones[t].keyframe_insert("rotation_quaternion", frame=f)
        arm.pose.bones[h].keyframe_insert("location", frame=f)
    arm.animation_data.action = None
    tr = arm.animation_data.nla_tracks.new()
    tr.name = name
    tr.strips.new(name, 0, act).name = name
    tr.mute = True


def retime(arm, poses, win, spec, speed):
    """Fighting-game timing (timing.py): startup, snap out, hold at full extension, recover. Returns the new poses and
    the blow's window in them."""
    limbs, roots, _ = limb_tracks(arm, poses)
    limbs, roots = named_limbs(spec, limbs, roots)
    limb = strikes.describe(limbs, win[0], win[1], FPS, speed, roots)["limb"]
    reach = [float(np.linalg.norm(np.subtract(p, q))) for p, q in zip(limbs[limb], roots[limb])]
    home = timing.back(reach, win[1])
    src, win = timing.plan(len(poses), win[0], win[1], timing.frames(spec["timing"]), FPS, back=home)
    out = []
    for x in src:
        i = min(int(x), len(poses) - 2)
        f = x - i
        (o0, q0), (o1, q1) = poses[i], poses[i + 1]
        out.append((o0.lerp(o1, f), {k: q0[k].slerp(q1[k] if q0[k].dot(q1[k]) >= 0 else -q1[k], f) for k in q0}))  # the short way
    return out, win


def fist_pose(arm):
    """Local rotations that close every finger of our rig into a fist (fist.py), from its rest pose. Empty when the rig
    has no finger bones."""
    out = {}
    for side in ("Left", "Right"):
        try:
            # a list, not a generator: a StopIteration inside a generator turns into a RuntimeError (a rig without fingers)
            hand, mid, thumb = [arm.data.bones[bone_named(arm, side + n)] for n in ("Hand", "HandMiddle1", "HandThumb1")]
        except StopIteration:
            continue
        normal = fists.palm_normal(hand.head_local, mid.head_local, thumb.head_local, side == "Right")
        for finger, angles in fists.ANGLES.items():
            for j, deg in enumerate(angles, 1):
                try:
                    b = arm.data.bones[bone_named(arm, f"{side}Hand{finger}{j}")]
                except StopIteration:
                    continue
                d = b.tail_local - b.head_local
                axis = fists.curl_axis(d, normal) if finger != "Thumb" else fists.thumb_axis(d, normal, fists.THUMB_MIX[j - 1])
                local = b.matrix_local.to_3x3().inverted() @ Vector(axis)
                out[b.name] = Quaternion(local.normalized(), math.radians(deg))
    return out


def relax_feet(arm, poses):
    """Each foot off the floor bent at most feet.LIMITS from rest at the ankle and the toes (feet.py)."""
    mw = arm.matrix_world
    sides = []
    for side in ("Left", "Right"):
        try:
            sides.append((bone_named(arm, side + "Foot"), {n: bone_named(arm, side + n) for n in feet.LIMITS}))
        except StopIteration:
            continue
    out = []
    for off, quats in poses:
        set_pose(arm, (off, quats))
        q = dict(quats)
        for ankle, bones in sides:
            w = feet.weight((mw @ arm.pose.bones[ankle].head).z)
            for n, b in bones.items():
                if w > 0 and b in q:
                    q[b] = Quaternion(feet.limit(tuple(q[b]), feet.LIMITS[n], w))
        out.append((off, q))
    return out


def clench(poses, grip, wrists=()):
    """The fingers of every pose set to the fist; the wrists named keep only their roll about the forearm, so a punch
    lands with the fist in line with the arm instead of bent down like a slap."""
    def straight(q):
        return {w: Quaternion(fists.twist(tuple(q[w]))) for w in wrists if w in q}
    return [(o, {**q, **grip, **straight(q)}) for o, q in poses]


def elbows_down(arm, poses):
    """Each arm's elbow turned to point down (fist.elbow_turn): the upper arm turns about the shoulder-wrist line, so
    the fist lands where the clip put it and the forearm and hand go round with it."""
    mw = arm.matrix_world.to_3x3().normalized()
    sides = [[arm.pose.bones[bone_named(arm, s + n)] for n in ("Arm", "ForeArm", "Hand")] for s in ("Left", "Right")]
    out = []
    for off, quats in poses:
        q = dict(quats)
        set_pose(arm, (off, q))
        heads = [arm.matrix_world @ up.head for up, _, _ in sides]
        for k, (up, fa, hand) in enumerate(sides):
            s, e, w = heads[k], arm.matrix_world @ fa.head, arm.matrix_world @ hand.head
            outward = s - (heads[0] + heads[1]) / 2
            outward.z = 0
            phi = fists.elbow_turn(s, e, w, outward)
            if not phi or up.name not in q:
                continue
            turn = mw.inverted() @ Matrix.Rotation(phi, 3, (w - s).normalized()) @ mw  # in the armature's space
            M = up.matrix.to_3x3().normalized()
            C = M @ q[up.name].to_matrix().inverted()  # parent and rest, without this bone's own turn
            q[up.name] = (C.inverted() @ turn @ M).to_quaternion()
        out.append((off, q))
    return out


def torso_turn(arm, poses, win, twist=0.0, lean=0.0):
    """The upper body twisted about the vertical (degrees, counter-clockwise seen from above) and leaned toward the
    fighter's left, spread over the spine bones and eased in to the blow and out again (torso.envelope). The hips
    and legs stay, so the feet do not slide; the arms ride on the chest."""
    weights = torsos.envelope(len(poses), win)
    names = [n for n in (find_bone(arm, s) for s in ("Spine", "Spine1", "Spine2")) if n]
    share = torsos.shares(len(names))
    mw = arm.matrix_world.to_3x3().normalized()
    forward = Vector((0, -1, 0))  # characters face -Y in the bake (to_char)
    out = []
    for (off, quats), k in zip(poses, weights):
        q = dict(quats)
        if k > 1e-3:
            for name, s in zip(names, share):
                if name not in q:
                    continue
                set_pose(arm, (off, q))
                world = Matrix.Rotation(math.radians(twist * k * s), 3, "Z") @ Matrix.Rotation(math.radians(-lean * k * s), 3, forward)
                turn = mw.inverted() @ world @ mw
                M = arm.pose.bones[name].matrix.to_3x3().normalized()
                C = M @ q[name].to_matrix().inverted()
                q[name] = (C.inverted() @ turn @ M).to_quaternion()
        out.append((off, q))
    return out


def find_bone(arm, name):
    return next((b.name for b in arm.data.bones if key(b.name) == name.lower()), None)


def turned(arm, poses, angle):
    """Every pose turned about the vertical by angle (radians, counter-clockwise seen from above)."""
    hips = bone_named(arm, "Hips")
    rest = (arm.matrix_world.to_3x3().normalized() @ arm.data.bones[hips].matrix_local.to_3x3()).normalized()
    turn = (rest.inverted() @ Matrix.Rotation(angle, 3, "Z") @ rest).to_quaternion()
    about = Matrix.Rotation(angle, 3, "Z")
    return [(about @ o, {**q, hips: turn @ q[hips]}) for o, q in poses]


def split_root(poses, keep):
    """Horizontal travel leaves the animation and becomes a track the game applies (or is thrown away when keep is False)."""
    x0, y0 = poses[0][0].x, poses[0][0].y
    root = [[round(-(o.y - y0), 3), round(o.x - x0, 3)] for o, _ in poses] if keep else None
    return [(Vector((0, 0, o.z)), q) for o, q in poses], root


def process(arm, meshes):
    drivers = twist_drivers(arm, {b.name for b in arm.data.bones})
    first = retarget(arm, JOB["grip_fbx"])
    weapon, top, agree = attach_weapon(arm, first) if JOB.get("weapon") else (None, 0, 1)
    clips = {}
    grip = fist_pose(arm) if JOB.get("hold") == "fist" else {}
    wrists = [bone_named(arm, s + "Hand") for s in ("Left", "Right")] if grip else []
    for spec in JOB["clips"]:
        speed = spec.get("speed", 1.0)
        flying = spec.get("flying", spec["name"].startswith("jump"))  # airborne clips keep their height
        poses = retarget(arm, spec["fbx"])
        if spec.get("turn"):  # a clip captured facing elsewhere: turned about the vertical to face the fighter's front
            poses = turned(arm, poses, math.radians(spec["turn"]))
        poses = ground(arm, meshes, poses, flying)
        if spec.get("lift"):  # an airborne loop that spins too near the floor
            poses = [(o + Vector((0, 0, spec["lift"])), q) for o, q in poses]
        if spec.get("trim"):
            a, b = (round(t * FPS) for t in spec["trim"])
            poses = poses[a : b + 1]
        if spec.get("level"):  # a whole jump cut to its air part: the game moves the body along its own jump
            poses = ground(arm, meshes, [(Vector((o.x, o.y, 0.0)), q) for o, q in poses], True)
        fist = JOB.get("hold") == "fist"
        if spec.get("attack") and fist:
            limbs_all, roots_all, hips_all = limb_tracks(arm, grasp(arm, poses, spec["armed"]) if spec.get("armed") else poses)
            limbs_all, roots_all = named_limbs(spec, limbs_all, roots_all)
            if spec.get("blows") == "front":  # a spinning kick: each pass of the foot in front is a hit
                blows = fine(strikes.front_blows(coarse(limbs_all)[next(iter(limbs_all))]))
                spec = {**spec, "hits": len(blows)} if len(blows) > 1 else spec
            else:
                blows = fine(strikes.find_blows(coarse(limbs_all), FPS / COARSE, speed, coarse(roots_all), hips_all[::COARSE] if spec.get("limb") or spec.get("armed") else None))
            if not blows:
                raise SystemExit(f"clip {spec['name']}: no blow found (no fist, elbow, knee or foot goes out fast)")
            if isinstance(spec.get("blows"), int):  # a flurry: one long run of quick punches, counted apart
                blows = strikes.flurry(blows, spec["blows"])
                spec = {**spec, "hits": len(blows)}
            parts = cut(spec, None, blows, len(poses))
        elif spec.get("attack"):
            parts = cut(spec, tracks(arm, weapon, top, poses)[1])
        else:
            parts = [(spec["name"], 0, len(poses) - 1, None)]
        for name, a, b, win in parts:
            travels = not JOB.get("in_place") and name not in IN_PLACE and not name.startswith("jump")
            sub, rate = poses[a : b + 1], speed
            if grip and spec.get("hands", "fist") == "fist":  # after the blows are found: the fist moves a little
                sub = clench(sub, grip, wrists if spec.get("attack") else ())
            if spec.get("armed"):
                sub = grasp(arm, sub, spec["armed"])
            if spec.get("elbows") == "down":
                sub = elbows_down(arm, sub)
            if spec.get("torso") and win:
                sub = torso_turn(arm, sub, win, spec["torso"].get("twist", 0), spec["torso"].get("lean", 0))
            if fist:  # after the blows are found: a foot off the floor keeps the shape of its shoe
                sub = relax_feet(arm, sub)
            sub = turn_back(arm, sub)  # last of the turns: the skin at shoulders and hips takes half each limb's roll
            if spec.get("timing") and fist and win and not isinstance(win[0], list):
                sub, win = retime(arm, sub, win, spec, speed)
                rate = 1.0  # the timing is in real frames: no further speed-up
            part, root = split_root(sub, travels)
            row = {"duration": round((len(part) - 1) / FPS / rate, 3), "rate": rate, "frames": len(part)}
            if spec.get("loop"):
                row["loop"] = True
            if spec.get("slam"):  # half of a captured pair: the other lands on the ground at this time of the cut clip
                win = [round(v / rate, 3) for v in spec["slam"]]
                hand = limb_tracks(arm, part)[0]["rfist"]
                row |= {"pair": True, "window": win, "limb": "rfist", "reach": 0.6, "hits": [{"window": win, "limb": "rfist", "reach": 0.6}], "limbs": {"rfist": hand}}
            if spec.get("attack") and fist:
                limbs, roots, _ = limb_tracks(arm, part)
                limbs, roots = named_limbs(spec, limbs, roots)
                wins = win if isinstance(win[0], list) else [win]
                if len(wins) == 1 and not spec.get("blows"):  # one blow: it lands at full stretch, not on its way
                    k = strikes.striker(limbs, *wins[0], roots)
                    a, b = wins[0]
                    # a leg swings through: it is thrown where it is furthest in front, not where the swing ends
                    at = max(range(a, b + 1), key=lambda i: limbs[k][min(i, len(limbs[k]) - 1)][0]) if k.endswith("foot") else b
                    out = strikes.stretch(limbs[k], roots[k], at)
                    # above a head there is nobody to land on: an uppercut lands on its way up
                    wins = [strikes.landing(strikes.below(out, [p[2] for p in limbs[k]]), *wins[0], 2 * COARSE)]
                    limbs, roots = {k: limbs[k]}, {k: roots[k]}
                hits = [strikes.describe(limbs, a, b, FPS, rate, roots) for a, b in wins]
                # the game reads tracks at time t * fps; window/limb/reach of the first blow, hits for all of them
                row |= {"window": hits[0]["window"], "limb": hits[0]["limb"], "reach": hits[0]["reach"], "hits": hits, "fps": FPS * rate,
                        "limbs": {k: limbs[k] for k in sorted({h["limb"] for h in hits})}}
                if spec.get("armed"):  # both ends of the metre of stick: the game stretches it to the weapon it is
                    row["limbs"]["rfist"] = limb_tracks(arm, part)[0]["rfist"]
                if spec.get("point"):
                    row["point"] = True
            elif spec.get("attack"):
                base, tip = tracks(arm, weapon, top, part)
                # the game reads these at time t * fps
                row |= {"window": [round(v / FPS / rate, 3) for v in win], "fps": FPS * rate, "base": base, "tip": tip}
                row["reach"] = round(max(math.hypot(*tip[i][:2]) + root[i][0] * 0 for i in range(win[0], win[1] + 1)), 2)
            if root:
                row |= {"root": root, "fps": FPS * rate}
            elbow = 0.0
            for p in part:
                set_pose(arm, p)
                elbow = max(elbow, elbow_turn(arm, drivers))
            row["elbow"] = round(elbow)
            if fist:  # how high the head is: crouching ducks a high blow, a jump clears a low one
                head = arm.pose.bones[bone_named(arm, "Head")]
                row["head"] = []
                for p in part:
                    set_pose(arm, p)
                    row["head"].append(round((arm.matrix_world @ head.head).z, 2))
                row["fps"] = FPS * rate
            bake(arm, name, part)
            clips[name] = row
    return weapon, clips, agree


def export_glb(path):
    for t in bpy.data.objects:
        t.select_set(t.type in ("ARMATURE", "MESH"))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    for t in arm.animation_data.nla_tracks:
        t.mute = False
    # each FBX read sets the scene to its own frame rate, and the exporter turns frames into seconds by it: left as the
    # last one had it, every clip of both heroes came out half as long and played at twice its speed
    scene.render.fps, scene.render.fps_base = FPS, 1.0
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_animation_mode="NLA_TRACKS", export_force_sampling=True, export_frame_step=1)
    for t in arm.animation_data.nla_tracks:
        t.mute = True


def emission_normals():
    """Camera-space normals as colour, for lighting the sprite in the game."""
    m = bpy.data.materials.new("normals")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    geo, vt, mad, em, out = (nt.nodes.new(n) for n in ("ShaderNodeNewGeometry", "ShaderNodeVectorTransform", "ShaderNodeVectorMath", "ShaderNodeEmission", "ShaderNodeOutputMaterial"))
    vt.vector_type, vt.convert_from, vt.convert_to = "NORMAL", "WORLD", "CAMERA"
    mad.operation = "MULTIPLY_ADD"
    mad.inputs[1].default_value = (0.5, 0.5, -0.5)  # Blender's camera space looks down +Z here; glTF wants +Z toward the viewer
    mad.inputs[2].default_value = (0.5, 0.5, 0.5)
    nt.links.new(geo.outputs["Normal"], vt.inputs["Vector"])  # by name: 5.3 put a hidden socket first
    nt.links.new(vt.outputs[0], mad.inputs[0])
    nt.links.new(mad.outputs[0], em.inputs[0])
    nt.links.new(em.outputs[0], out.inputs[0])
    return m


def light_studio():
    world = bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    # bright above, dark below: even light makes metal look like grey plastic
    geo, sep, ramp = (nt.nodes.new(n) for n in ("ShaderNodeNewGeometry", "ShaderNodeSeparateXYZ", "ShaderNodeValToRGB"))
    nt.links.new(geo.outputs["Incoming"], sep.inputs[0])
    nt.links.new(sep.outputs["Z"], ramp.inputs[0])
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.0, (1.0, 1.05, 1.15, 1)
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.5, (0.05, 0.045, 0.04, 1)
    nt.links.new(ramp.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 1.0
    for energy, rot, color in ((3.6, (50, 0, 35), (1, 0.95, 0.86)), (4.5, (60, 0, 200), (0.75, 0.85, 1))):
        light = bpy.data.lights.new("sun", "SUN")
        light.energy, light.color = energy, color
        o = bpy.data.objects.new("sun", light)
        o.rotation_euler = [math.radians(a) for a in rot]
        scene.collection.objects.link(o)


def render_sprites(arm, clips):
    sp = JOB["sprites"]
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.eevee.taa_render_samples = 16
    light_studio()
    cam_data = bpy.data.cameras.new("cam")
    cam_data.type, cam_data.ortho_scale = "ORTHO", sp["span"]
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    el = math.radians(sp["elevation"])
    mid = Vector((0, 0, sp["span"] * 0.30))
    cam.location = mid + Vector((0, -20 * math.cos(el), 20 * math.sin(el)))
    cam.rotation_euler = (math.pi / 2 - el, 0, 0)
    r = scene.render
    r.resolution_x = r.resolution_y = sp["cell"]
    r.resolution_percentage = 100
    r.film_transparent = True
    r.image_settings.file_format, r.image_settings.color_mode = "PNG", "RGBA"
    r.image_settings.compression = 10
    passes = [("c", None, "Standard")] + ([("n", emission_normals(), "Raw")] if sp.get("normals") else [])
    layer = bpy.context.view_layer
    for name, row in clips.items():
        n = max(2, min(40, round(row["duration"] * sp["fps"]) + 1))
        row["sprite_frames"] = n
        for t in arm.animation_data.nla_tracks:
            t.mute = t.name != name
        for d in range(sp["directions"]):
            arm.rotation_mode = "XYZ"
            arm.rotation_euler = (0, 0, math.pi / 2 + math.tau * d / sp["directions"])
            for i in range(n):
                f = i / (n if row.get("loop") else n - 1) * (row["frames"] - 1)
                scene.frame_set(int(f), subframe=f % 1)
                for tag, mat, view in passes:
                    layer.material_override = mat
                    scene.view_settings.view_transform = view
                    r.filepath = os.path.join(OUT, "frames", f"{name}_{d}_{i:02d}_{tag}.png")
                    bpy.ops.render.render(write_still=True)
    # where the feet are in the cell, 0..1 from the top left
    from bpy_extras.object_utils import world_to_camera_view

    u, v, _ = world_to_camera_view(scene, cam, Vector((0, 0, 0)))
    return [u, 1 - v]


arm, meshes = load_character()
weapon, clips, agree = process(arm, meshes)
export_glb(os.path.join(OUT, JOB["name"] + "_raw.glb"))
report = {"clips": clips, "grip_agreement": round(agree, 2)}
if JOB.get("sprites"):
    report["feet"] = render_sprites(arm, clips)
json.dump(report, open(os.path.join(OUT, "bake.json"), "w"))
