extends Node3D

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
