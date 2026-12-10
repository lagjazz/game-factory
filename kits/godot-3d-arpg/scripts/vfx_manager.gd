class_name VfxManager
extends Node3D

## AAA Multi-Layer Data-Driven VFX Manager (WF-09).
## Upgrades over basic quads:
##   1. Dual-layer curved 3D Ribbon Slash with progressive UV-sweep shader (inner white-hot core + outer frost-cyan arc)
##   2. Expanding 3D Shockwave Ring + Cross-Star Impact Flash Flare at exact blade contact point
##   3. GPU-instanced directional Frost-Shard & Hot-Ember Spark Burst with gravity bounce
##   4. Ground Scorch / Frost-Impact Decal + Brazier Fire
## Uses ResourceLoader.load() first so WebGL2 HTML5 .pck and Desktop both work 100% cleanly.

const VFX_TEX_DIR := "res://assets/vfx"

var _tex_cache: Dictionary = {}
var _active_effects: Array[Dictionary] = []
var _sparks: Array[Dictionary] = []
var _spark_mm: MultiMeshInstance3D = null
var _slash_shader: Shader = null
var _ring_shader: Shader = null
var _blade_trails: Array[Dictionary] = []
const MAX_SPARKS := 320

func _ready() -> void:
	_build_shaders()
	_setup_spark_pool()
	_prewarm_shaders()

func _prewarm_shaders() -> void:
	## R24 Zero-Stutter Prewarm: compile shockwave & slash shaders off-screen on frame 1 so first skill never hitches!
	spawn_impact_shockwave(Vector3(0.0, -50.0, 0.0), 0.1, 0.05)

func _build_shaders() -> void:
	# Progressive UV-sweeping additive slash ribbon shader
	_slash_shader = Shader.new()
	_slash_shader.code = """
shader_type spatial;
render_mode unshaded, blend_add, cull_disabled, depth_draw_opaque;
uniform sampler2D slash_tex : source_color;
uniform vec4 core_color : source_color = vec4(0.95, 0.99, 1.0, 1.0);
uniform vec4 edge_color : source_color = vec4(0.18, 0.78, 1.0, 1.0);
uniform float progress : hint_range(0.0, 1.5) = 0.5;
uniform float alpha_mul : hint_range(0.0, 2.0) = 1.0;

void fragment() {
	vec2 uv = UV;
	float head = smoothstep(progress + 0.08, progress - 0.14, uv.x);
	float tail = smoothstep(progress - 0.85, progress - 0.18, uv.x);
	float end_taper = smoothstep(0.0, 0.18, uv.x) * smoothstep(1.0, 0.82, uv.x);
	float sweep = clamp(head * tail * end_taper, 0.0, 1.0);
	float radial = sin(uv.y * 3.14159265);
	float tex_v = texture(slash_tex, vec2(uv.x, uv.y)).a;
	float mask = sweep * pow(radial, 0.65) * (0.45 + 0.55 * tex_v);
	float core = pow(radial, 2.6) * sweep;
	vec3 col = mix(edge_color.rgb * 1.8, core_color.rgb * 2.6, clamp(core * 1.4, 0.0, 1.0));
	ALBEDO = col;
	ALPHA = clamp(mask * alpha_mul, 0.0, 1.0);
}
"""
	# Expanding shockwave ring shader
	_ring_shader = Shader.new()
	_ring_shader.code = """
shader_type spatial;
render_mode unshaded, blend_add, cull_disabled, depth_draw_opaque;
uniform vec4 ring_color : source_color = vec4(0.35, 0.88, 1.0, 1.0);
uniform float alpha_mul : hint_range(0.0, 1.0) = 1.0;

void fragment() {
	vec2 p = UV * 2.0 - vec2(1.0);
	float r = length(p);
	float ring = smoothstep(0.58, 0.78, r) * (1.0 - smoothstep(0.84, 0.98, r));
	float inner = smoothstep(0.30, 0.52, r) * (1.0 - smoothstep(0.54, 0.72, r)) * 0.45;
	float a = (ring + inner) * alpha_mul;
	ALBEDO = ring_color.rgb * 2.2;
	ALPHA = clamp(a, 0.0, 1.0);
}
"""

func _load_tex(filename: String) -> Texture2D:
	if _tex_cache.has(filename):
		return _tex_cache[filename]
	var path := VFX_TEX_DIR.path_join(filename)
	if path.begins_with("res://") and ResourceLoader.exists(path):
		var res := ResourceLoader.load(path)
		if res is Texture2D:
			_tex_cache[filename] = res
			return res
	if FileAccess.file_exists(path):
		var buf := FileAccess.get_file_as_bytes(path)
		if not buf.is_empty():
			var img := Image.new()
			if img.load_png_from_buffer(buf) == OK:
				var tex := ImageTexture.create_from_image(img)
				_tex_cache[filename] = tex
				return tex
	return null

func _setup_spark_pool() -> void:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.instance_count = MAX_SPARKS
	var q := QuadMesh.new()
	q.size = Vector2(0.09, 0.34)
	mm.mesh = q
	for i in range(MAX_SPARKS):
		mm.set_instance_transform(i, Transform3D(Basis.IDENTITY.scaled(Vector3.ZERO), Vector3(0, -100, 0)))
		mm.set_instance_color(i, Color(1, 1, 1, 0))

	_spark_mm = MultiMeshInstance3D.new()
	_spark_mm.multimesh = mm
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	mat.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED
	mat.vertex_color_use_as_albedo = true
	mat.albedo_texture = _load_tex("vfx_spark_core.png")
	_spark_mm.material_override = mat
	add_child(_spark_mm)

func _build_curved_arc_mesh(radius_inner: float, radius_outer: float, arc_deg: float, segs: int = 24) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var half_rad := deg_to_rad(arc_deg * 0.5)
	for i in range(segs):
		var t0 := float(i) / float(segs)
		var t1 := float(i + 1) / float(segs)
		var a0 := lerpf(-half_rad, half_rad, t0)
		var a1 := lerpf(-half_rad, half_rad, t1)
		var v00 := Vector3(sin(a0) * radius_inner, 0.0, cos(a0) * radius_inner)
		var v01 := Vector3(sin(a0) * radius_outer, 0.0, cos(a0) * radius_outer)
		var v10 := Vector3(sin(a1) * radius_inner, 0.0, cos(a1) * radius_inner)
		var v11 := Vector3(sin(a1) * radius_outer, 0.0, cos(a1) * radius_outer)

		st.set_uv(Vector2(t0, 0.0)); st.add_vertex(v00)
		st.set_uv(Vector2(t0, 1.0)); st.add_vertex(v01)
		st.set_uv(Vector2(t1, 1.0)); st.add_vertex(v11)

		st.set_uv(Vector2(t0, 0.0)); st.add_vertex(v00)
		st.set_uv(Vector2(t1, 1.0)); st.add_vertex(v11)
		st.set_uv(Vector2(t1, 0.0)); st.add_vertex(v10)
	return st.commit()

func spawn_slash_arc(
	origin: Vector3,
	yaw_rad: float,
	scale_m: float = 2.0,
	duration_s: float = 0.24,
	is_heavy: bool = false,
) -> void:
	# Dual-layer 3D curved ribbon slash (progressive UV sweep!)
	var root := Node3D.new()
	root.position = origin + Vector3(0.0, 1.08, 0.0)
	root.rotation = Vector3(deg_to_rad(-16.0 if is_heavy else 12.0), yaw_rad, deg_to_rad(18.0 if is_heavy else -22.0))
	add_child(root)

	var r_in := 0.52 * (scale_m / 2.0)
	var r_out := (1.85 if is_heavy else 1.48) * (scale_m / 2.0)
	var arc_deg := 215.0 if is_heavy else 145.0

	var mi := MeshInstance3D.new()
	mi.mesh = _build_curved_arc_mesh(r_in, r_out, arc_deg, 28)
	var smat := ShaderMaterial.new()
	smat.shader = _slash_shader
	var tex := _load_tex("vfx_slash_crescent.png")
	if tex != null:
		smat.set_shader_parameter("slash_tex", tex)
	if is_heavy:
		smat.set_shader_parameter("core_color", Color(1.0, 0.98, 0.88, 1.0))
		smat.set_shader_parameter("edge_color", Color(0.22, 0.82, 1.0, 1.0))
	else:
		smat.set_shader_parameter("core_color", Color(0.95, 0.99, 1.0, 1.0))
		smat.set_shader_parameter("edge_color", Color(0.45, 0.88, 1.0, 1.0))
	smat.set_shader_parameter("progress", 0.15)
	smat.set_shader_parameter("alpha_mul", 1.25)
	mi.material_override = smat
	root.add_child(mi)

	# Secondary tilted echo ribbon for volumetric depth
	var mi2 := MeshInstance3D.new()
	mi2.mesh = _build_curved_arc_mesh(r_in * 1.15, r_out * 1.12, arc_deg * 0.9, 20)
	mi2.rotation_degrees = Vector3(14.0, 0.0, -10.0)
	mi2.material_override = smat
	root.add_child(mi2)

	_active_effects.append({
		"node": root,
		"smat": smat,
		"kind": "slash_ribbon",
		"elapsed": 0.0,
		"duration": duration_s,
	})

func spawn_impact_shockwave(pos: Vector3, max_scale: float = 2.6, duration_s: float = 0.28, color: Color = Color(0.32, 0.88, 1.0, 1.0)) -> void:
	# 1. Expanding floor shockwave ring
	var ring := MeshInstance3D.new()
	var q := QuadMesh.new()
	q.size = Vector2(1.0, 1.0)
	ring.mesh = q
	var rmat := ShaderMaterial.new()
	rmat.shader = _ring_shader
	rmat.set_shader_parameter("ring_color", color)
	rmat.set_shader_parameter("alpha_mul", 1.0)
	ring.material_override = rmat
	ring.position = Vector3(pos.x, 0.06, pos.z)
	ring.rotation_degrees = Vector3(-90.0, 0.0, 0.0)
	ring.scale = Vector3.ONE * 0.35
	add_child(ring)
	_active_effects.append({
		"node": ring,
		"smat": rmat,
		"kind": "shockwave",
		"elapsed": 0.0,
		"duration": duration_s,
		"max_scale": max_scale,
	})

	# 2. Cross-star impact flash flare at blade contact point
	var flare := MeshInstance3D.new()
	var fq := QuadMesh.new()
	fq.size = Vector2(1.35, 0.24)
	flare.mesh = fq
	var fmat := StandardMaterial3D.new()
	fmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	fmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	fmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	fmat.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED
	fmat.albedo_color = Color(0.92, 0.98, 1.0, 1.0)
	fmat.albedo_texture = _load_tex("vfx_spark_core.png")
	flare.material_override = fmat
	flare.position = pos
	add_child(flare)
	_active_effects.append({
		"node": flare,
		"mat": fmat,
		"kind": "flare",
		"elapsed": 0.0,
		"duration": 0.14,
	})

func spawn_hit_sparks(hit_pos: Vector3, hit_dir: Vector3, count: int = 36, speed: float = 7.5) -> void:
	for i in range(count):
		if _sparks.size() >= MAX_SPARKS:
			break
		var spread := Vector3(
			randf_range(-0.95, 0.95),
			randf_range(0.15, 1.25),
			randf_range(-0.95, 0.95)
		)
		var vel := (hit_dir.normalized() * 0.85 + spread).normalized() * randf_range(speed * 0.45, speed * 1.45)
		var is_frost := (i % 2 == 0)
		_sparks.append({
			"pos": hit_pos + Vector3(randf_range(-0.12, 0.12), randf_range(-0.12, 0.12), randf_range(-0.12, 0.12)),
			"vel": vel,
			"life": 0.0,
			"max_life": randf_range(0.24, 0.56),
			"frost": is_frost,
		})

func spawn_charge_ring(pos: Vector3, radius_m: float = 1.25, duration_s: float = 0.45) -> void:
	## Glowing cyan-gold contracting charge-up aura under the hero during Heavy Cleave anticipation!
	var ring := MeshInstance3D.new()
	var q := QuadMesh.new()
	q.size = Vector2(radius_m * 2.0, radius_m * 2.0)
	ring.mesh = q
	var rmat := ShaderMaterial.new()
	rmat.shader = _ring_shader
	rmat.set_shader_parameter("ring_color", Color(0.28, 0.90, 1.0, 1.0))
	rmat.set_shader_parameter("alpha_mul", 0.9)
	ring.material_override = rmat
	ring.position = Vector3(pos.x, 0.06, pos.z)
	ring.rotation_degrees = Vector3(-90.0, 0.0, 0.0)
	ring.scale = Vector3(1.35, 1.35, 1.35)
	add_child(ring)
	_active_effects.append({
		"node": ring,
		"smat": rmat,
		"kind": "charge_ring",
		"elapsed": 0.0,
		"duration": duration_s,
	})

func spawn_telegraph_ring(pos: Vector3, radius_m: float = 1.75, duration_s: float = 0.55) -> void:
	## R24 Clear Telegraph: red danger ring on the floor before enemy strike so player knows exactly when to DASH!
	var ring := MeshInstance3D.new()
	var q := QuadMesh.new()
	q.size = Vector2(radius_m * 2.0, radius_m * 2.0)
	ring.mesh = q
	var rmat := ShaderMaterial.new()
	rmat.shader = _ring_shader
	rmat.set_shader_parameter("ring_color", Color(1.0, 0.16, 0.10, 1.0))
	rmat.set_shader_parameter("alpha_mul", 0.85)
	ring.material_override = rmat
	ring.position = Vector3(pos.x, 0.05, pos.z)
	ring.rotation_degrees = Vector3(-90.0, 0.0, 0.0)
	add_child(ring)
	_active_effects.append({
		"node": ring,
		"smat": rmat,
		"kind": "telegraph",
		"elapsed": 0.0,
		"duration": duration_s,
	})

func spawn_ground_scorch(pos: Vector3, radius: float = 1.35, duration_s: float = 3.5) -> void:
	var mi := MeshInstance3D.new()
	var q := QuadMesh.new()
	q.size = Vector2(radius * 2.0, radius * 2.0)
	mi.mesh = q
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(0.45, 0.85, 1.0, 0.65)
	mat.albedo_texture = _load_tex("vfx_ground_scorch.png")
	mi.material_override = mat
	mi.position = Vector3(pos.x, 0.03, pos.z)
	mi.rotation_degrees = Vector3(-90.0, randf_range(0.0, 360.0), 0.0)
	add_child(mi)
	_active_effects.append({
		"node": mi,
		"mat": mat,
		"kind": "decal",
		"elapsed": 0.0,
		"duration": duration_s,
	})

func attach_brazier_fire(brazier_pos: Vector3) -> void:
	var fire_pos := brazier_pos + Vector3(0.0, 1.15, 0.0)
	var light := OmniLight3D.new()
	light.light_color = Color(1.0, 0.55, 0.18)
	light.light_energy = 2.6
	light.omni_range = 7.5
	light.position = fire_pos + Vector3(0.0, 0.35, 0.0)
	add_child(light)

func begin_blade_trail(base_marker: Marker3D, tip_marker: Marker3D, is_heavy: bool = false) -> Dictionary:
	## Create a real-time 3D ribbon trail anchored directly to the sword's physical Base & Tip markers.
	## Guarantees 100% spatial & temporal lock between the 3D weapon mesh and its slash VFX.
	var mi := MeshInstance3D.new()
	var im := ImmediateMesh.new()
	mi.mesh = im
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mat.vertex_color_use_as_albedo = true
	mat.albedo_color = Color(1.0, 1.0, 1.0, 1.0)
	mi.material_override = mat
	add_child(mi)
	var rec := {
		"mi": mi,
		"im": im,
		"base_m": base_marker,
		"tip_m": tip_marker,
		"active": true,
		"is_heavy": is_heavy,
		"points": [],  # Array of {"base": Vector3, "tip": Vector3, "age": float}
		"max_age": 0.24 if is_heavy else 0.18,
	}
	_blade_trails.append(rec)
	return rec

func end_blade_trail(rec: Dictionary) -> void:
	if rec != null and rec.has("active"):
		rec["active"] = false

func _step_blade_trails(dt: float) -> void:
	for i in range(_blade_trails.size() - 1, -1, -1):
		var tr := _blade_trails[i]
		var pts: Array = tr["points"]
		var max_age: float = float(tr["max_age"])
		if bool(tr["active"]):
			var bm: Marker3D = tr["base_m"]
			var tm: Marker3D = tr["tip_m"]
			if is_instance_valid(bm) and is_instance_valid(tm):
				pts.append({"base": bm.global_position, "tip": tm.global_position, "age": 0.0})
		for j in range(pts.size() - 1, -1, -1):
			pts[j]["age"] += dt
			if pts[j]["age"] >= max_age:
				pts.remove_at(j)

		var im: ImmediateMesh = tr["im"]
		im.clear_surfaces()
		if pts.size() >= 2:
			var is_heavy: bool = bool(tr["is_heavy"])
			var edge_col := Color(0.20, 0.84, 1.0, 1.0) if is_heavy else Color(0.45, 0.90, 1.0, 1.0)
			var core_col := Color(1.0, 0.99, 0.94, 1.0)
			# Catmull-Rom spline subdivision between frame samples for silky-smooth curved slash ribbon
			var sub_steps := 4
			im.surface_begin(Mesh.PRIMITIVE_TRIANGLE_STRIP)
			for k in range(pts.size() - 1):
				var p0: Dictionary = pts[maxi(0, k - 1)]
				var p1: Dictionary = pts[k]
				var p2: Dictionary = pts[k + 1]
				var p3: Dictionary = pts[mini(pts.size() - 1, k + 2)]
				var n_seg := sub_steps if k < pts.size() - 2 else sub_steps + 1
				for s in range(n_seg):
					var u := float(s) / float(sub_steps)
					var b_pos: Vector3 = (p1["base"] as Vector3).cubic_interpolate(p2["base"], p0["base"], p3["base"], u)
					var t_raw: Vector3 = (p1["tip"] as Vector3).cubic_interpolate(p2["tip"], p0["tip"], p3["tip"], u)
					# Preserve true blade length along curved swings so the trail sweeps a round arc, not flat chords
					var blade_len := lerpf((p1["tip"] as Vector3).distance_to(p1["base"]), (p2["tip"] as Vector3).distance_to(p2["base"]), u)
					var dir_bt := t_raw - b_pos
					var t_pos := b_pos + (dir_bt.normalized() * blade_len if dir_bt.length() > 0.01 else dir_bt)
					var age_v := lerpf(float(p1["age"]), float(p2["age"]), u)
					var life_t := 1.0 - clampf(age_v / max_age, 0.0, 1.0)
					var alpha := life_t * life_t * (0.90 if is_heavy else 0.78)
					var c_tip := Color(core_col.r, core_col.g, core_col.b, alpha)
					var c_base := Color(edge_col.r, edge_col.g, edge_col.b, alpha * 0.12)
					im.surface_set_color(c_base)
					im.surface_add_vertex(b_pos)
					im.surface_set_color(c_tip)
					im.surface_add_vertex(t_pos)
			im.surface_end()
		elif not bool(tr["active"]):
			if is_instance_valid(tr["mi"]):
				tr["mi"].queue_free()
			_blade_trails.remove_at(i)

func step_vfx(dt: float) -> void:
	_step_blade_trails(dt)
	for i in range(_active_effects.size() - 1, -1, -1):
		var fx := _active_effects[i]
		fx["elapsed"] += dt
		var t := clampf(fx["elapsed"] / fx["duration"], 0.0, 1.0)
		var kind := str(fx.get("kind", ""))
		if kind == "slash_ribbon":
			var smat: ShaderMaterial = fx["smat"]
			smat.set_shader_parameter("progress", lerpf(0.10, 1.38, t))
			smat.set_shader_parameter("alpha_mul", (1.0 - t * t) * 1.35)
		elif kind == "shockwave":
			var node: Node3D = fx["node"]
			var smat: ShaderMaterial = fx["smat"]
			var s := lerpf(0.35, float(fx["max_scale"]), 1.0 - pow(1.0 - t, 3.0))
			node.scale = Vector3(s, s, s)
			smat.set_shader_parameter("alpha_mul", (1.0 - t) * (1.0 - t))
		elif kind == "flare":
			var node: Node3D = fx["node"]
			var mat: StandardMaterial3D = fx["mat"]
			var s := lerpf(0.5, 1.9, t)
			node.scale = Vector3(s, 1.0 - t * 0.5, 1.0)
			mat.albedo_color.a = 1.0 - t
		elif kind == "charge_ring":
			var node: Node3D = fx["node"]
			var smat: ShaderMaterial = fx["smat"]
			# Contracts inward as energy gathers into the blade!
			var s := lerpf(1.35, 0.42, t)
			node.scale = Vector3(s, s, s)
			smat.set_shader_parameter("alpha_mul", sin(t * PI) * 1.15)
		elif kind == "telegraph":
			var smat: ShaderMaterial = fx["smat"]
			var pulse := 0.55 + 0.45 * sin(t * PI * 6.0)
			smat.set_shader_parameter("alpha_mul", pulse * (1.0 - t * 0.25))
		elif kind == "decal":
			var mat: StandardMaterial3D = fx["mat"]
			if t > 0.65:
				mat.albedo_color.a = 0.65 * (1.0 - (t - 0.65) / 0.35)
		if t >= 1.0:
			if is_instance_valid(fx["node"]):
				fx["node"].queue_free()
			_active_effects.remove_at(i)

	var mm := _spark_mm.multimesh
	for i in range(_sparks.size() - 1, -1, -1):
		var sp := _sparks[i]
		sp["life"] += dt
		if sp["life"] >= sp["max_life"]:
			_sparks.remove_at(i)
			continue
		sp["vel"].y -= 16.0 * dt
		sp["pos"] += sp["vel"] * dt
		if sp["pos"].y < 0.04:
			sp["pos"].y = 0.04
			sp["vel"].y = absf(sp["vel"].y) * 0.35
			sp["vel"].x *= 0.72
			sp["vel"].z *= 0.72

	for idx in range(MAX_SPARKS):
		if idx < _sparks.size():
			var sp := _sparks[idx]
			var u := clampf(sp["life"] / sp["max_life"], 0.0, 1.0)
			var col: Color
			if bool(sp["frost"]):
				col = Color(0.95, 1.0, 1.0, 1.0).lerp(Color(0.18, 0.72, 1.0, 0.0), u)
			else:
				col = Color(1.0, 0.96, 0.75, 1.0).lerp(Color(1.0, 0.35, 0.08, 0.0), u)
			var sc := lerpf(1.25, 0.2, u)
			mm.set_instance_transform(idx, Transform3D(Basis.IDENTITY.scaled(Vector3(sc, sc, sc)), sp["pos"]))
			mm.set_instance_color(idx, col)
		else:
			mm.set_instance_transform(idx, Transform3D(Basis.IDENTITY.scaled(Vector3.ZERO), Vector3(0, -100, 0)))
			mm.set_instance_color(idx, Color(0, 0, 0, 0))
