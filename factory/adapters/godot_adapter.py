"""Godot 4.7 Headless Adapter — Gate 3 (Engine Load) & Gate 4 (In-Engine Visual QC).

Scaffolds a minimal Godot 4.7 3D showcase project and loads any Game Factory runtime GLB
(including Draco + KTX2 compressed assets) via GLTFDocument at runtime under xvfb-run,
capturing deterministic camera screenshots and checking for zero engine errors.
"""
from __future__ import annotations

import os
import subprocess
import time
from pathlib import Path

from factory.config import PATHS

_PROJECT_GODOT = """config_version=5

[application]
config/name="GameFactoryShowcase"
run/main_scene="res://scenes/showcase.tscn"
config/features=PackedStringArray("4.7", "GL Compatibility")

[rendering]
renderer/rendering_method="gl_compatibility"
renderer/rendering_method.mobile="gl_compatibility"
"""

_SHOWCASE_TSCN = """[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://scripts/showcase.gd" id="1"]

[node name="Showcase" type="Node3D"]
script = ExtResource("1")
"""

_SHOWCASE_GD = """extends Node3D

var shot_path: String = ""
var shot_frame: int = 8
var frame_count: int = 0
var glb_path: String = ""
var cam_params: PackedFloat32Array = PackedFloat32Array([2.6, 1.8, 2.6, 0.0, 0.7, 0.0])

func _ready() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("glb="):
			glb_path = arg.substr(4)
		elif arg.begins_with("shot="):
			var parts = arg.substr(5).split("@")
			shot_path = parts[0]
			if parts.size() > 1:
				shot_frame = int(parts[1])
		elif arg.begins_with("cam="):
			var vals = arg.substr(4).split(",")
			if vals.size() == 6:
				cam_params = PackedFloat32Array([
					float(vals[0]), float(vals[1]), float(vals[2]),
					float(vals[3]), float(vals[4]), float(vals[5])
				])

	_setup_studio()
	if glb_path != "":
		_load_glb(glb_path)

func _setup_studio() -> void:
	# Environment
	var env = Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.14, 0.16, 0.20)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.85, 0.88, 0.95)
	env.ambient_light_energy = 0.55
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	var we = WorldEnvironment.new()
	we.environment = env
	add_child(we)

	# Key Directional Light
	var sun = DirectionalLight3D.new()
	sun.light_energy = 1.6
	sun.shadow_enabled = true
	sun.rotation_degrees = Vector3(-42, 35, 0)
	add_child(sun)

	# Fill Light
	var fill = DirectionalLight3D.new()
	fill.light_energy = 0.55
	fill.rotation_degrees = Vector3(-25, -135, 0)
	add_child(fill)

	# Ground plane
	var ground = MeshInstance3D.new()
	var pm = PlaneMesh.new()
	pm.size = Vector2(20, 20)
	ground.mesh = pm
	var mat = StandardMaterial3D.new()
	mat.albedo_color = Color(0.22, 0.24, 0.28)
	mat.roughness = 0.85
	ground.material_override = mat
	add_child(ground)

	# Camera
	var cam = Camera3D.new()
	cam.fov = 45.0
	add_child(cam)
	cam.position = Vector3(cam_params[0], cam_params[1], cam_params[2])
	cam.look_at(Vector3(cam_params[3], cam_params[4], cam_params[5]), Vector3.UP)
	cam.current = true

func _load_glb(path: String) -> void:
	var doc = GLTFDocument.new()
	var state = GLTFState.new()
	var err = doc.append_from_file(path, state)
	if err != OK:
		printerr("GF_GODOT_LOAD_ERROR: code=", err, " path=", path)
		get_tree().quit(2)
		return
	var root = doc.generate_scene(state)
	if root == null:
		printerr("GF_GODOT_SCENE_NULL: path=", path)
		get_tree().quit(3)
		return
	add_child(root)
	print("GF_GODOT_LOAD_OK: path=", path, " children=", root.get_child_count())

func _process(_delta: float) -> void:
	frame_count += 1
	if shot_path != "" and frame_count == shot_frame:
		var img = get_viewport().get_texture().get_image()
		var err = img.save_png(shot_path)
		if err != OK:
			printerr("GF_GODOT_SHOT_ERROR: code=", err)
			get_tree().quit(4)
		else:
			print("GF_GODOT_SHOT_OK: ", shot_path)
			get_tree().quit(0)
"""


def ensure_showcase_kit(kit_dir: Path | None = None) -> Path:
    """Create or refresh the reusable Godot 4.7 headless showcase project."""
    root = kit_dir or (PATHS.repo_root / "kits/godot-3d-showcase")
    (root / "scenes").mkdir(parents=True, exist_ok=True)
    (root / "scripts").mkdir(parents=True, exist_ok=True)
    (root / "project.godot").write_text(_PROJECT_GODOT, encoding="utf-8")
    (root / "scenes/showcase.tscn").write_text(_SHOWCASE_TSCN, encoding="utf-8")
    (root / "scripts/showcase.gd").write_text(_SHOWCASE_GD, encoding="utf-8")
    return root


def verify_glb_in_godot(
    glb_path: Path,
    shot_png: Path,
    cam: tuple[float, float, float, float, float, float] = (2.4, 1.5, 2.4, 0.0, 0.65, 0.0),
    kit_dir: Path | None = None,
    timeout: int = 90,
) -> dict:
    """Boot Godot 4.7 headlessly under xvfb-run, load GLB at runtime, capture PNG, and check for zero errors."""
    t0 = time.time()
    project_dir = ensure_showcase_kit(kit_dir)
    shot_png.parent.mkdir(parents=True, exist_ok=True)
    cam_str = ",".join(f"{v:.3f}" for v in cam)

    env = os.environ.copy()
    env["__NV_PRIME_RENDER_OFFLOAD"] = "1"
    env["__GLX_VENDOR_LIBRARY_NAME"] = "nvidia"

    cmd = [
        "xvfb-run",
        "-a",
        "-s",
        "-screen 0 1280x720x24",
        str(PATHS.godot_bin),
        "--audio-driver",
        "Dummy",
        "--path",
        str(project_dir),
        "res://scenes/showcase.tscn",
        "--",
        f"glb={glb_path.resolve()}",
        f"shot={shot_png.resolve()}@10",
        f"cam={cam_str}",
    ]
    proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=timeout)
    combined = (proc.stdout or "") + "\n" + (proc.stderr or "")
    load_ok = "GF_GODOT_LOAD_OK" in combined
    shot_ok = "GF_GODOT_SHOT_OK" in combined and shot_png.exists()
    script_errors = [
        line.strip()
        for line in combined.splitlines()
        if "SCRIPT ERROR:" in line or "GF_GODOT_LOAD_ERROR" in line or "ERROR: Condition" in line
    ]

    return {
        "engine": "godot-4.7",
        "glb": str(glb_path),
        "shot_png": str(shot_png),
        "returncode": proc.returncode,
        "load_ok": load_ok,
        "shot_ok": shot_ok,
        "passed": proc.returncode == 0 and load_ok and shot_ok and len(script_errors) == 0,
        "errors": script_errors[:10],
        "elapsed_s": round(time.time() - t0, 2),
    }
