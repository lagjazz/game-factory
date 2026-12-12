"""Blender: one bought FBX -> one small GLB whose top nodes are the parts the game moves.

Run by td_units.py with a job file. Each node is named after its role (body, turret, barrel, rotor, tail, leg_1 ...),
its origin is where it turns, forward is +x and up is +y in the GLB, as in kits/web/td/models.js.
"""
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as f:
    job = json.load(f)
bpy.ops.wm.read_factory_settings(use_empty=True)
if job["src"].lower().endswith(".glb"):  # a model we generated from a picture: one textured mesh
    bpy.ops.import_scene.gltf(filepath=job["src"])
    folder = os.path.dirname(job["src"])
else:
    bpy.ops.wm.fbx_import(filepath=job["src"])  # the old importer scatters 3ds Max parts
    folder = os.path.dirname(job["src"])
if job.get("turn"):  # degrees about up, so that the front faces -y like the bought models
    spin = Matrix.Rotation(math.radians(job["turn"]), 4, "Z")
    for o in [o for o in bpy.data.objects if o.parent is None]:
        o.matrix_world = spin @ o.matrix_world
    bpy.context.view_layer.update()  # children read their new place only after this

# ---- soldiers with a skeleton: pose a walk and bake each step into its own mesh (frame_0, frame_1 ...) ----
def turn_bone(arm, bone, axis, deg):
    """Turn a bone about an axis of the armature, around its own head."""
    pb = arm.pose.bones[bone]
    bpy.context.view_layer.update()
    head = pb.matrix.translation.copy()
    pb.matrix = Matrix.Translation(head) @ Matrix.Rotation(math.radians(deg), 4, Vector(axis)) @ Matrix.Translation(-head) @ pb.matrix
    bpy.context.view_layer.update()


def walk_pose(arm, w, phase):
    """Armature axes: forward +x, left +y, up +z. Gun in the right hand, left hand on its front grip."""
    b, a, t = w["bones"], w["arms"], 2 * math.pi * phase
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix()
    turn_bone(arm, b + "Spine", (0, 1, 0), -6)  # lean into the walk
    turn_bone(arm, b + "Spine", (0, 0, 1), 5 * math.sin(t))  # shoulders turn against the hips
    turn_bone(arm, b + "Pelvis", (0, 0, 1), -5 * math.sin(t))
    turn_bone(arm, b + "R UpperArm", (1, 0, 0), a["down"])
    turn_bone(arm, b + "R UpperArm", (0, 1, 0), -a["forward"])
    turn_bone(arm, b + "R Forearm", (0, 1, 0), -a["elbow"])
    turn_bone(arm, b + "R Hand", (0, 0, 1), a["wrist"])
    turn_bone(arm, b + "R Hand", (0, 1, 0), a["pitch"])
    for side, p in (("L", phase), ("R", phase + 0.5)):
        u = 2 * math.pi * p
        hip = w["stride"] * math.sin(u)  # forward is positive
        knee = 6 + w["knee"] * max(0.0, math.cos(u - 0.35)) ** 1.6  # the leg swinging forward bends
        turn_bone(arm, b + side + " Thigh", (0, 1, 0), -hip)
        turn_bone(arm, b + side + " Calf", (0, 1, 0), knee)
        turn_bone(arm, b + side + " Foot", (0, 1, 0), -(knee - hip) * 0.55)
    # the left hand reaches the gun by IK, elbow down and out
    gun = bpy.data.objects[w["gun"]].evaluated_get(bpy.context.evaluated_depsgraph_get())
    pts = [gun.matrix_world @ v.co for v in gun.data.vertices]
    ahead = arm.matrix_world.to_3x3() @ Vector((1, 0, 0))
    rear, front = min(pts, key=lambda q: q.dot(ahead)), max(pts, key=lambda q: q.dot(ahead))
    targets = {"grip": rear.lerp(front, w["grip"]) - Vector((0, 0, 0.02)),
               "elbow": arm.matrix_world @ Vector((5, 55, 75))}  # out to the left, below the shoulder
    for name, at in targets.items():
        e = bpy.data.objects.get(name) or bpy.data.objects.new(name, None)
        if e.name not in bpy.context.scene.collection.objects:
            bpy.context.scene.collection.objects.link(e)
        e.location = at
    ik = arm.pose.bones[b + "L Forearm"].constraints.get("IK") or arm.pose.bones[b + "L Forearm"].constraints.new("IK")
    ik.target, ik.pole_target, ik.chain_count, ik.pole_angle = bpy.data.objects["grip"], bpy.data.objects["elbow"], 2, math.radians(-90)
    bpy.context.view_layer.update()


def bake_walk(w):
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    if arm.animation_data:
        arm.animation_data_clear()
    skinned = [o for o in bpy.data.objects if o.type == "MESH" and not any(d in o.name for d in job["drop"])]
    for k in range(w["frames"]):
        walk_pose(arm, w, k / w["frames"])
        graph = bpy.context.evaluated_depsgraph_get()
        for o in skinned:
            seen = o.evaluated_get(graph)
            mesh = bpy.data.meshes.new_from_object(seen, depsgraph=graph)
            mesh.transform(seen.matrix_world)
            baked = bpy.data.objects.new(f"frame_{k}:{o.name}", mesh)
            bpy.context.scene.collection.objects.link(baked)
            job["roles"][baked.name] = f"frame_{k}"
    for o in skinned + [arm]:
        bpy.data.objects.remove(o)


if job.get("walk"):
    bake_walk(job["walk"])

textures = os.path.join(folder, "textures")

for o in list(bpy.data.objects):
    if o.type != "MESH" or any(d in o.name for d in job["drop"]):
        bpy.data.objects.remove(o)
meshes = list(bpy.data.objects)


def role_of(o):
    return job["roles"].get(o.name, "body")


# forward was -y: turn it to +x, then bake every transform into the vertices
turn = Matrix.Rotation(math.pi / 2, 4, "Z")
pivots = {}
for o in meshes:
    world = turn @ o.matrix_world
    if role_of(o) not in pivots:
        pivots[role_of(o)] = world.translation.copy()
    for m in o.modifiers:
        o.modifiers.remove(m)
    o.parent = None
    o.data.transform(world)
    o.matrix_world = Matrix.Identity(4)


def bounds(objs):
    pts = [v.co for o in objs for v in o.data.vertices]
    return Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)])


lo, hi = bounds(meshes)
scale = job["length"] / (hi.x - lo.x) if job["length"] else job["height"] / (hi.z - lo.z)
body_lo, body_hi = bounds([o for o in meshes if role_of(o) == "body"] or meshes)
shift = Vector(((body_lo.x + body_hi.x) / -2, (body_lo.y + body_hi.y) / -2, -lo.z))
fit = Matrix.Scale(scale, 4) @ Matrix.Translation(shift)
for o in meshes:
    o.data.transform(fit)
pivots = {r: fit @ p for r, p in pivots.items()}


def texture_for(mat):
    for d in (folder, textures):
        for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
            low = f.lower()
            if low.endswith((".png", ".jpg", ".bmp", ".tga")) and (low.startswith(mat.name.lower().strip() + "_albedo") or (d == folder and low.endswith(".bmp"))):
                return os.path.join(d, f)
    return None


for mat in bpy.data.materials:
    if mat.node_tree is None:
        continue
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        continue
    for link in list(links):
        if link.to_node == bsdf and link.to_socket.name != "Base Color":
            links.remove(link)  # roughness and alpha come from the game, not from Unity's packed maps
    bsdf.inputs["Alpha"].default_value = 1.0
    bsdf.inputs["Metallic"].default_value = 0.0
    image = next((link.from_node.image for link in links if link.to_node == bsdf and getattr(link.from_node, "image", None)), None)
    if image is not None and not image.has_data and image.packed_file is None:  # the FBX points at a file on the author's disk (a GLB's own pictures are packed and load when used)
        for link in [link for link in links if link.to_node == bsdf and link.to_socket.name == "Base Color"]:
            links.remove(link)
        image = None
    if image is None:
        path = texture_for(mat)
        if path:
            image = bpy.data.images.load(path)
            tex = nodes.new("ShaderNodeTexImage")
            tex.image = image
            links.new(tex.outputs[0], bsdf.inputs["Base Color"])
        elif mat.name in job["colours"]:
            bsdf.inputs["Base Color"].default_value = (*job["colours"][mat.name], 1.0)
    if image is not None and max(image.size) > job["texture"]:
        k = job["texture"] / max(image.size)
        image.scale(max(1, round(image.size[0] * k)), max(1, round(image.size[1] * k)))
    if image is not None:
        image.file_format = "JPEG"


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    objs[0].name = name
    return objs[0]


groups = {}
for o in meshes:
    groups.setdefault(role_of(o), []).append(o)
parts = {role: join(objs, role) for role, objs in groups.items()}  # joining removes the other objects


def split_legs(body):
    """Faces below the hips become two legs that swing."""
    blo, bhi = bounds([body])
    hip = blo.z + (bhi.z - blo.z) * 0.46
    mid = (blo.y + bhi.y) / 2
    legs = []
    for side, keep in ((1, lambda c: c.y >= mid), (2, lambda c: c.y < mid)):
        leg = body.copy()
        leg.data = body.data.copy()
        bpy.context.scene.collection.objects.link(leg)
        bm = bmesh.new()
        bm.from_mesh(leg.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if not (f.calc_center_median().z < hip and keep(f.calc_center_median()))], context="FACES")
        bm.to_mesh(leg.data)
        bm.free()
        leg.name = f"leg_{side}"
        llo, lhi = bounds([leg])
        pivots[leg.name] = Vector(((llo.x + lhi.x) / 2, (llo.y + lhi.y) / 2, hip))
        legs.append(leg)
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z < hip], context="FACES")
    bm.to_mesh(body.data)
    bm.free()
    return legs


def split_spider(body, count, cut):
    """Faces out beyond the body's sides become count legs, grouped by their angle round the middle.

    Each leg turns at its hip (where it leaves the body). Legs are named spider_<set>_<n>: going from front to back
    the sets alternate and change sides, so each set of four stands on the ground while the other steps.
    """
    blo, bhi = bounds([body])
    edge = cut * max(-blo.y, bhi.y)
    bm = bmesh.new()
    bm.from_mesh(body.data)
    out = [f for f in bm.faces if abs(f.calc_center_median().y) > edge]
    sides = {1: [f for f in out if f.calc_center_median().y > 0], -1: [f for f in out if f.calc_center_median().y < 0]}
    legs = []
    for side_no, (side, faces) in enumerate(sides.items()):
        angle = {f: math.atan2(f.calc_center_median().x, abs(f.calc_center_median().y)) for f in faces}
        groups = kmeans_1d(angle, count // 2)
        for rank, group in enumerate(sorted(groups, key=lambda g: -sum(angle[f] for f in g) / len(g))):  # front first
            name = f"spider_{(rank + side_no) % 2}_{side_no * (count // 2) + rank}"
            leg = body.copy()
            leg.data = body.data.copy()
            bpy.context.scene.collection.objects.link(leg)
            keep = {f.index for f in group}
            lbm = bmesh.new()
            lbm.from_mesh(leg.data)
            bmesh.ops.delete(lbm, geom=[f for f in lbm.faces if f.index not in keep], context="FACES")
            lbm.to_mesh(leg.data)
            lbm.free()
            leg.name = name
            hip = [v.co for v in leg.data.vertices if abs(v.co.y) < edge + 0.08 * (bhi.y - blo.y)] or [v.co for v in leg.data.vertices]
            pivots[name] = sum(hip, Vector()) / len(hip)
            legs.append(leg)
            print("LEG " + json.dumps({"name": name, "faces": len(group), "hip": [round(c, 2) for c in pivots[name]]}))
    bmesh.ops.delete(bm, geom=out, context="FACES")
    bm.to_mesh(body.data)
    bm.free()
    return legs


def kmeans_1d(value, k, rounds=30):
    """Split the keys of value into k groups of similar value."""
    keys = sorted(value, key=value.get)
    centres = [value[keys[int((i + 0.5) * len(keys) / k)]] for i in range(k)]
    for _ in range(rounds):
        groups = [[] for _ in range(k)]
        for key in keys:
            groups[min(range(k), key=lambda i: abs(value[key] - centres[i]))].append(key)
        centres = [sum(value[x] for x in g) / len(g) if g else c for g, c in zip(groups, centres)]
    return [g for g in groups if g]


if job["legs"]:
    for leg in split_legs(parts["body"]):
        parts[leg.name] = leg
if job.get("spider"):
    for leg in split_spider(parts["body"], job["spider"]["legs"], job["spider"]["cut"]):
        parts[leg.name] = leg

# where each part turns: turrets and barrels on the turret ring, rotors on their hub, the hull on the ground
if "barrel" in parts and "turret" in pivots:
    pivots["barrel"] = Vector((pivots["turret"].x, pivots["turret"].y, pivots["barrel"].z))
for name in ("rotor", "tail"):
    if name in parts:
        plo, phi = bounds([parts[name]])
        pivots[name] = (plo + phi) / 2
pivots["body"] = Vector((0, 0, 0))
for name, part in parts.items():
    if name.startswith("frame_"):  # each step of a walk stands on its own lowest point, so the body bobs
        pivots[name] = Vector((0, 0, 0))
        part.data.transform(Matrix.Translation((0, 0, -bounds([part])[0].z)))

size = [round(v, 2) for v in (bounds(list(parts.values()))[1] - bounds(list(parts.values()))[0])]
tris_before = sum(sum(len(f.vertices) - 2 for f in p.data.polygons) for p in parts.values())
for name, part in parts.items():
    if tris_before > job["tris"]:
        dec = part.modifiers.new("thin", "DECIMATE")
        dec.ratio = job["tris"] / tris_before
        bpy.context.view_layer.objects.active = part
        bpy.ops.object.modifier_apply(modifier=dec.name)
    at = pivots.get(name, Vector((0, 0, 0)))
    part.data.transform(Matrix.Translation(-at))
    part.location = at

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=job["out"], export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
                          export_animations=False, export_image_format="JPEG", export_jpeg_quality=85, export_normals=True)
tris = sum(sum(len(f.vertices) - 2 for f in p.data.polygons) for p in parts.values())
print("STATS " + json.dumps({"tris": tris, "before": tris_before, "parts": sorted(parts), "size": size}))
