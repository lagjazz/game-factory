"""Runs inside Blender: simulate one burst of fire and smoke, render it as three light passes per frame.

Args: job.json {"out", "kind", "seed", "frames", "cells", "size", "samples"}.
Writes out/{sun,sky,fire}_NNN.png. `sun` and `sky` are white smoke under one light each; `fire` is the glow alone.
The game mixes them, so one flipbook gives any colour of smoke under any light.
"""
import json
import math
import random
import sys

import bpy

job = json.load(open(sys.argv[sys.argv.index("--") + 1]))
random.seed(job["seed"])
kind, out = job["kind"], job["out"]

# size: metres of the simulated box; the rest is how the gas behaves
KINDS = {
    # a shell hits the ground: a hard short burst that rolls up and darkens
    "explosion": dict(box=(10, 10, 9), emit_until=5, density=1.5, fuel=1.6, temp=2.4, blast=12.0, up=8.0, balls=20, spread=0.85, radius=0.34, dissolve=26, vort=0.6, thick=7.0, sim=1.2, buoy=1.3, gust=7.0, glow=22.0, burn=0.65, look=2.6),
    # a puff without fire: dust, muzzle smoke, trails
    "puff": dict(box=(8, 8, 8), emit_until=5, density=1.2, fuel=0.0, temp=0.8, blast=7.0, up=2.0, balls=16, spread=0.7, radius=0.34, dissolve=40, vort=0.5, thick=3.4, sim=1.0, buoy=0.6, gust=5.0, glow=0.0, burn=1.0, look=2.9),
    # flames that keep burning on a wreck; the middle of the run is cut into a loop
    "fire": dict(box=(4, 4, 6.5), emit_until=9999, density=0.15, fuel=1.1, temp=2.4, blast=0.3, up=1.0, balls=10, spread=0.6, radius=0.2, dissolve=18, vort=0.8, thick=1.6, sim=1.2, buoy=3.0, gust=2.5, glow=6.0, burn=1.1, look=1.5),
}
K = KINDS[kind]

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.fps = 30


def new_mesh(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new(name, me)
    sc.collection.objects.link(ob)
    return ob


bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, K["box"][2] / 2 - 0.4))
dom = bpy.context.object
dom.scale = K["box"]
bpy.ops.object.transform_apply(scale=True)
mod = dom.modifiers.new("fluid", "FLUID")
mod.fluid_type = "DOMAIN"
d = mod.domain_settings
d.domain_type = "GAS"
d.resolution_max = job["cells"]
d.cache_directory = out + "/cache"
d.cache_type = "ALL"
d.cache_frame_start, d.cache_frame_end = 1, job["frames"]
d.use_adaptive_domain = False
d.time_scale = K["sim"]
d.alpha, d.beta = 0.4, K["buoy"]
d.vorticity = K["vort"]
d.use_dissolve_smoke = True
d.dissolve_speed = K["dissolve"]
d.use_dissolve_smoke_log = True
d.burning_rate = K["burn"]
d.flame_smoke = 1.6
d.flame_vorticity = 0.6
d.flame_max_temp = 3.0
for side in ("top", "front", "back", "left", "right"):
    setattr(d, "use_collision_border_" + side, False)
d.use_noise = True  # fine curls on top of the coarse motion
d.noise_scale = 2
d.noise_strength = 1.6
bpy.ops.object.effector_add(type="TURBULENCE", location=(0, 0, 1))
gust = bpy.context.object.field
gust.strength, gust.size, gust.noise = K["gust"], 0.7, 1.0
gust.seed = job["seed"]
d.use_collision_border_bottom = kind != "puff"

for i in range(K["balls"]):
    a = random.uniform(0, 2 * math.pi)
    r = K["spread"] * math.sqrt(random.random())
    bpy.ops.mesh.primitive_uv_sphere_add(radius=K["radius"] * random.uniform(0.6, 1.2), location=(math.cos(a) * r, math.sin(a) * r, random.random() * 0.5 + (1.3 if kind == "puff" else 0)))
    ob = bpy.context.object
    m = ob.modifiers.new("fluid", "FLUID")
    m.fluid_type = "FLOW"
    f = m.flow_settings
    f.flow_type = "BOTH" if K["fuel"] else "SMOKE"
    f.flow_behavior = "INFLOW"
    f.density, f.temperature = K["density"] * random.uniform(0.7, 1.2), K["temp"]
    if K["fuel"]:
        f.fuel_amount = K["fuel"] * random.uniform(0.6, 1.2)
    f.use_initial_velocity = True
    f.velocity_normal = K["blast"] * random.uniform(0.5, 1.3)
    f.velocity_coord = (math.cos(a) * r * K["blast"] * 0.5, math.sin(a) * r * K["blast"] * 0.5, K["up"] * random.uniform(0.4, 1.6))
    f.use_inflow = True
    if K["emit_until"] < job["frames"]:
        f.keyframe_insert("use_inflow", frame=1)
        f.use_inflow = False
        f.keyframe_insert("use_inflow", frame=K["emit_until"] + random.randint(-1, 1))
    ob.hide_render = True

bpy.context.view_layer.objects.active = dom
dom.select_set(True)
bpy.ops.fluid.bake_all()

# ---- look ----
mat = bpy.data.materials.new("smoke")
mat.use_nodes = True
nt = mat.node_tree
nt.nodes.clear()
vol = nt.nodes.new("ShaderNodeVolumePrincipled")
outn = nt.nodes.new("ShaderNodeOutputMaterial")
nt.links.new(vol.outputs[0], outn.inputs["Volume"])
vol.inputs["Color"].default_value = (0.9, 0.9, 0.9, 1)
vol.inputs["Anisotropy"].default_value = 0.2
dens = nt.nodes.new("ShaderNodeAttribute")
dens.attribute_name = "density"
mul = nt.nodes.new("ShaderNodeMath")
mul.operation = "MULTIPLY"
mul.inputs[1].default_value = K["thick"]
nt.links.new(dens.outputs["Fac"], mul.inputs[0])
nt.links.new(mul.outputs[0], vol.inputs["Density"])
vol.inputs["Density Attribute"].default_value = ""
flame = nt.nodes.new("ShaderNodeAttribute")
flame.attribute_name = "flame"
# the flame field is flat inside; sharpen it and break it up, so that fire shows through cracks in the soot
ramp = nt.nodes.new("ShaderNodeMath")
ramp.operation = "POWER"
ramp.inputs[1].default_value = 2.5
nt.links.new(flame.outputs["Fac"], ramp.inputs[0])
noise = nt.nodes.new("ShaderNodeTexNoise")
noise.inputs["Scale"].default_value = 5.0 / K["box"][0] * 2
noise.inputs["Detail"].default_value = 5.0
noise.noise_dimensions = "4D"
for at in (1, job["frames"]):
    noise.inputs["W"].default_value = at * 0.04
    noise.inputs["W"].keyframe_insert("default_value", frame=at)
crack = nt.nodes.new("ShaderNodeMapRange")
crack.inputs["From Min"].default_value, crack.inputs["From Max"].default_value = 0.36, 0.66
nt.links.new(noise.outputs["Fac" if "Fac" in noise.outputs else 0], crack.inputs["Value"])
mix = nt.nodes.new("ShaderNodeMath")
mix.operation = "MULTIPLY"
nt.links.new(ramp.outputs[0], mix.inputs[0])
nt.links.new(crack.outputs[0], mix.inputs[1])
glow = nt.nodes.new("ShaderNodeMath")
glow.operation = "MULTIPLY"
nt.links.new(mix.outputs[0], glow.inputs[0])
nt.links.new(glow.outputs[0], vol.inputs["Emission Strength"])
vol.inputs["Emission Color"].default_value = (1, 1, 1, 1)
dom.data.materials.clear()
dom.data.materials.append(mat)

sc.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "OPTIX"
prefs.get_devices()
for dev in prefs.devices:
    dev.use = dev.type == "OPTIX"
sc.cycles.device = "GPU"
sc.cycles.samples = job["samples"]
sc.cycles.use_denoising = True
sc.cycles.volume_bounces = 2
sc.cycles.volume_max_steps = 256
sc.render.film_transparent = True
sc.render.resolution_x = sc.render.resolution_y = job["size"]
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGBA"
sc.render.image_settings.color_depth = "8"
sc.view_settings.view_transform = "Standard"

# the game looks down at 54 degrees; from 40 the puffs also work when the camera is lower
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam
tilt = math.radians(40)
mid = K["look"]
far = 30
cam.location = (0, -far * math.cos(tilt), mid + far * math.sin(tilt))
cam.rotation_euler = (math.pi / 2 - tilt, 0, 0)
cam.data.type = "ORTHO"
cam.data.ortho_scale = K["box"][0] * 1.06

sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 4.0
sun.data.angle = 0.1
sun.rotation_euler = (math.radians(42), 0, math.radians(-50))
sc.collection.objects.link(sun)
world = bpy.data.worlds.new("w")
sc.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs["Color"].default_value = (1, 1, 1, 1)

first = job.get("first", 1)
for i in range(first, job["frames"] + 1, job.get("step", 1)):
    sc.frame_set(i)
    for name, s, w, g in (("sun", 4.0, 0.0, 0.0), ("sky", 0.0, 1.0, 0.0), ("fire", 0.0, 0.0, K["glow"])):
        if name == "fire" and not K["fuel"]:
            continue
        sun.data.energy, bg.inputs["Strength"].default_value, glow.inputs[1].default_value = s, w, g
        vol.inputs["Color"].default_value = (0.02, 0.02, 0.02, 1) if name == "fire" else (0.9, 0.9, 0.9, 1)  # soot swallows the glow
        sc.render.filepath = "%s/%s_%03d.png" % (out, name, i)
        bpy.ops.render.render(write_still=True)
print("FLIPBOOK_OK")
