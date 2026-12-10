class_name CombatJuiceController
extends Node

## 6-Channel AAA Combat Juice Controller (data-driven presets for modest local LLMs).
## Channels:
##   1. Asymmetric Local Hitstop (freezes attacker/target, leaves sparks & camera alive)
##   2. Hit-Jitter micro-vibration on frozen target
##   3. Fresnel + Emissive Hit Flash (non-flat, exponential decay)
##   4. Directional Trauma Camera Shake + Spring FOV Punch (with reduced_motion support)
##   5. Deferred Knockback Impulse (fires cleanly when hitstop releases)
##   6. 3-Layer Combat Impact Audio with +-8% pitch randomization

const TIERS := {
	"light": {
		"hitstop_s": 0.085,
		"jitter_m": 0.055,
		"flash_s": 0.110,
		"shake_trauma": 0.36,
		"fov_punch": -1.5,
		"recoil_deg": 15.0,
		"squash": 0.11,
		"light_energy": 4.5,
		"screen_flash": 0.08,
		"sfx": "sfx_hit_light.wav"
	},
	"medium": {
		"hitstop_s": 0.115,
		"jitter_m": 0.075,
		"flash_s": 0.140,
		"shake_trauma": 0.56,
		"fov_punch": -2.6,
		"recoil_deg": 22.0,
		"squash": 0.15,
		"light_energy": 7.5,
		"screen_flash": 0.14,
		"sfx": "sfx_hit_medium.wav"
	},
	"heavy": {
		"hitstop_s": 0.155,
		"jitter_m": 0.095,
		"flash_s": 0.180,
		"shake_trauma": 0.85,
		"fov_punch": -4.2,
		"recoil_deg": 28.0,
		"squash": 0.19,
		"light_energy": 12.0,
		"screen_flash": 0.22,
		"sfx": "sfx_hit_heavy.wav"
	},
	"crit_finisher": {
		"hitstop_s": 0.190,
		"jitter_m": 0.110,
		"flash_s": 0.220,
		"shake_trauma": 0.96,
		"fov_punch": -5.5,
		"recoil_deg": 32.0,
		"squash": 0.22,
		"light_energy": 15.0,
		"screen_flash": 0.28,
		"sfx": "sfx_hit_crit.wav"
	}
}

var reduced_motion: bool = false
var camera: Camera3D = null
var base_cam_pos: Vector3 = Vector3.ZERO
var base_fov: float = 45.0

var trauma: float = 0.0
var shake_dir: Vector3 = Vector3.RIGHT
var fov_offset: float = 0.0
var fov_vel: float = 0.0
var _time_acc: float = 0.0

# Active hitstop / flash / physical recoil / knockback slide / damage popup records
var active_hitstops: Array[Dictionary] = []
var active_flashes: Array[Dictionary] = []
var active_lights: Array[Dictionary] = []
var active_recoils: Array[Dictionary] = []
var active_knockbacks: Array[Dictionary] = []
var active_popups: Array[Dictionary] = []
var _screen_flash_rect: ColorRect = null
var _screen_flash_alpha: float = 0.0
var _dir_edges: Dictionary = {}  # "left"|"right"|"top"|"bottom" -> ColorRect
var _dir_edge_alpha: Dictionary = {"left": 0.0, "right": 0.0, "top": 0.0, "bottom": 0.0}
var _bgm_player: AudioStreamPlayer = null
var _bgm_base_db: float = -8.0
var _bgm_duck_t: float = 0.0
var _lowpass_fx: AudioEffectLowPassFilter = null
var _lowpass_idx: int = -1
var _lowpass_t: float = 0.0
const PENTATONIC_PITCH := [1.0, 1.122, 1.260, 1.498, 1.682, 1.888, 2.0]

# Event telemetry for Gate 4-Juice deterministic QA assertions
var event_log: Array[Dictionary] = []

var _hit_flash_shader: Shader = null
var _audio_players: Array[AudioStreamPlayer] = []
var _sfx_cache: Dictionary = {}
var _sfx_dir: String = "res://assets/sfx"

func _ready() -> void:
	_build_hit_flash_shader()
	for i in range(8):
		var p = AudioStreamPlayer.new()
		add_child(p)
		_audio_players.append(p)
	var cl := CanvasLayer.new()
	cl.layer = 20
	add_child(cl)
	_screen_flash_rect = ColorRect.new()
	_screen_flash_rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	_screen_flash_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_screen_flash_rect.color = Color(0.88, 0.96, 1.0, 0.0)
	cl.add_child(_screen_flash_rect)

	# Directional hit vignette edges (never obscures center vision!)
	var edge_specs := {
		"left": [0.0, 0.0, 0.06, 1.0],
		"right": [0.94, 0.0, 1.0, 1.0],
		"top": [0.0, 0.0, 1.0, 0.08],
		"bottom": [0.0, 0.92, 1.0, 1.0],
	}
	for k in edge_specs:
		var a: Array = edge_specs[k]
		var r := ColorRect.new()
		r.anchor_left = float(a[0]); r.anchor_top = float(a[1])
		r.anchor_right = float(a[2]); r.anchor_bottom = float(a[3])
		r.mouse_filter = Control.MOUSE_FILTER_IGNORE
		r.color = Color(0.95, 0.12, 0.12, 0.0)
		cl.add_child(r)
		_dir_edges[k] = r

	# Install Master-bus LowPass filter (disabled until player takes a hit -> 0.24s ear-ringing muffle)
	_lowpass_fx = AudioEffectLowPassFilter.new()
	_lowpass_fx.cutoff_hz = 620.0
	AudioServer.add_bus_effect(0, _lowpass_fx)
	_lowpass_idx = AudioServer.get_bus_effect_count(0) - 1
	AudioServer.set_bus_effect_enabled(0, _lowpass_idx, false)

func bind_bgm(ap: AudioStreamPlayer, base_db: float = -8.0) -> void:
	_bgm_player = ap
	_bgm_base_db = base_db

func pre_duck_bgm(duration_s: float = 0.20) -> void:
	## R24 Pre-Duck: briefly drop BGM by -14 dB half a beat before a heavy blow lands so impact explodes!
	if _bgm_player != null:
		_bgm_player.volume_db = _bgm_base_db - 14.0
		_bgm_duck_t = duration_s

func trigger_directional_hurt(attacker_pos: Vector3, player_pos: Vector3) -> void:
	## R24 Directional Hit Vignette + 0.24s Low-Pass ear-ringing muffle
	var d := attacker_pos - player_pos
	if absf(d.x) >= absf(d.z):
		var side := "right" if d.x >= 0.0 else "left"
		_dir_edge_alpha[side] = 0.62
	else:
		var side := "bottom" if d.z >= 0.0 else "top"
		_dir_edge_alpha[side] = 0.62
	if _lowpass_idx >= 0:
		AudioServer.set_bus_effect_enabled(0, _lowpass_idx, true)
		_lowpass_t = 0.24

func _build_hit_flash_shader() -> void:
	_hit_flash_shader = Shader.new()
	_hit_flash_shader.code = """
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_opaque;
uniform vec4 flash_color : source_color = vec4(1.0, 0.92, 0.75, 1.0);
uniform float intensity : hint_range(0.0, 1.0) = 0.85;
void fragment() {
	float fresnel = pow(1.0 - clamp(dot(normalize(NORMAL), normalize(VIEW)), 0.0, 1.0), 1.8);
	float k = clamp(intensity * (0.55 + 0.85 * fresnel), 0.0, 1.0);
	ALBEDO = flash_color.rgb * (1.2 + fresnel * 1.4);
	ALPHA = k;
}
"""

func bind_camera(cam: Camera3D) -> void:
	camera = cam
	base_cam_pos = cam.position
	base_fov = cam.fov

func is_actor_frozen(actor: Node3D) -> bool:
	for rec in active_hitstops:
		if rec["actor"] == actor and rec["remaining"] > 0.0:
			return true
	return false

func trigger_hit(
	attacker: Node3D,
	target: Node3D,
	hit_pos: Vector3,
	hit_dir: Vector3,
	tier_name: String,
	knockback_impulse: float,
	frame_index: int,
	combo_idx: int = 0
) -> Dictionary:
	var cfg: Dictionary = TIERS.get(tier_name, TIERS["medium"])
	var dir_n := hit_dir.normalized() if hit_dir.length() > 0.001 else Vector3.FORWARD

	# 1. Asymmetric Local Hitstop + Sword-Bite Jitter + Deferred Knockback Slide
	active_hitstops.append({
		"actor": attacker,
		"remaining": float(cfg["hitstop_s"]),
		"jitter": float(cfg["jitter_m"]) * 0.25,
		"origin": attacker.position,
		"dir": dir_n,
		"knockback": 0.0
	})
	active_hitstops.append({
		"actor": target,
		"remaining": float(cfg["hitstop_s"]),
		"jitter": float(cfg["jitter_m"]),
		"origin": target.position,
		"dir": dir_n,
		"knockback": knockback_impulse
	})

	# 1b. Physical Impact Recoil (backward whip-tilt + elastic squash-and-stretch!)
	active_recoils.append({
		"actor": target,
		"elapsed": 0.0,
		"duration": 0.28,
		"tilt_rad": deg_to_rad(float(cfg.get("recoil_deg", 20.0))),
		"squash": float(cfg.get("squash", 0.14)),
		"dir": dir_n,
	})

	# 1c. Brief impact screen flash (crisp arcade crunch)
	if not reduced_motion:
		_screen_flash_alpha = maxf(_screen_flash_alpha, float(cfg.get("screen_flash", 0.12)))

	# 2. Fresnel Hit Flash overlay on target meshes
	var flash_mat := ShaderMaterial.new()
	flash_mat.shader = _hit_flash_shader
	flash_mat.set_shader_parameter("intensity", 0.92)
	var target_meshes: Array[MeshInstance3D] = []
	_collect_meshes(target, target_meshes)
	for m in target_meshes:
		m.material_overlay = flash_mat
	active_flashes.append({
		"meshes": target_meshes,
		"mat": flash_mat,
		"remaining": float(cfg["flash_s"]),
		"duration": float(cfg["flash_s"])
	})

	# 3. Directional Trauma Camera Shake + Spring FOV Punch
	if not reduced_motion:
		trauma = min(1.0, trauma + float(cfg["shake_trauma"]))
		shake_dir = dir_n
		fov_offset += float(cfg["fov_punch"])

	# 4. Short-lived Impact Point Light placed 0.85m OUTSIDE hit body toward camera
	var light := OmniLight3D.new()
	light.light_color = Color(1.0, 0.78, 0.42)
	light.light_energy = float(cfg["light_energy"])
	light.omni_range = 4.5
	var offset_to_cam := (camera.global_position - hit_pos).normalized() * 0.85 if camera else Vector3(0, 0.4, 0.85)
	get_parent().add_child(light)
	light.global_position = hit_pos + offset_to_cam
	active_lights.append({"node": light, "remaining": 0.095, "duration": 0.095, "max_energy": float(cfg["light_energy"])})

	# 5. 3-Layer Audio with R24 Pentatonic Pitch Escalation on combo streaks (+2dB punchy impact mix)
	var pitch_mul := float(PENTATONIC_PITCH[clampi(combo_idx, 0, PENTATONIC_PITCH.size() - 1)])
	_play_sfx(str(cfg["sfx"]), pitch_mul * randf_range(0.97, 1.03), 2.0)

	var evt := {
		"event": "hit_contact",
		"frame": frame_index,
		"tier": tier_name,
		"hitstop_ms": int(round(float(cfg["hitstop_s"]) * 1000.0)),
		"flash_ms": int(round(float(cfg["flash_s"]) * 1000.0)),
		"hit_pos": [hit_pos.x, hit_pos.y, hit_pos.z]
	}
	event_log.append(evt)
	return evt

func step_juice(dt: float, frame_index: int) -> void:
	_time_acc += dt

	# Update Hitstops & Hit-Jitter -> release deferred knockback on end
	for i in range(active_hitstops.size() - 1, -1, -1):
		var rec := active_hitstops[i]
		rec["remaining"] -= dt
		var actor: Node3D = rec["actor"]
		if not is_instance_valid(actor):
			active_hitstops.remove_at(i)
			continue
		if rec["remaining"] > 0.0:
			var j := float(rec["jitter"])
			if j > 0.0:
				var osc := sin(_time_acc * 190.0) * j
				actor.position = rec["origin"] + rec["dir"] * osc
		else:
			actor.position = rec["origin"]
			var kb := float(rec["knockback"])
			if kb > 0.0:
				# Launch smooth decaying knockback skid across the stone floor!
				active_knockbacks.append({
					"actor": actor,
					"vel": (rec["dir"] as Vector3) * (kb * 1.35),
					"remaining": 0.28,
				})
				event_log.append({"event": "knockback_released", "frame": frame_index, "impulse": kb})
			active_hitstops.remove_at(i)

	# Update Physical Knockback Skid (exponential friction deceleration)
	for i in range(active_knockbacks.size() - 1, -1, -1):
		var kb_rec := active_knockbacks[i]
		var actor: Node3D = kb_rec["actor"]
		kb_rec["remaining"] -= dt
		if is_instance_valid(actor) and kb_rec["remaining"] > 0.0:
			var vel: Vector3 = kb_rec["vel"]
			var next_p := actor.position + vel * dt
			next_p.y = 0.0
			if next_p.length() < 10.5:
				actor.position = next_p
			kb_rec["vel"] = vel * exp(-9.5 * dt)
		else:
			active_knockbacks.remove_at(i)

	# Update Physical Squash-and-Stretch + Backward Whip-Tilt Recoil
	for i in range(active_recoils.size() - 1, -1, -1):
		var rc := active_recoils[i]
		var actor: Node3D = rc["actor"]
		rc["elapsed"] += dt
		var t := clampf(float(rc["elapsed"]) / float(rc["duration"]), 0.0, 1.0)
		if is_instance_valid(actor):
			if t >= 1.0:
				actor.scale = Vector3.ONE
				actor.rotation.x = 0.0
				actor.rotation.z = 0.0
				active_recoils.remove_at(i)
			else:
				# Sharp snap into recoil, damped spring recovery
				var env := sin(minf(t * 4.5, 1.0) * PI * 0.5) * pow(1.0 - t, 1.6)
				var sq := float(rc["squash"]) * env
				actor.scale = Vector3(1.0 + sq, 1.0 - sq * 0.9, 1.0 + sq)
				var d: Vector3 = rc["dir"]
				var tilt := float(rc["tilt_rad"]) * env
				actor.rotation.x = d.z * tilt
				actor.rotation.z = -d.x * tilt
		else:
			active_recoils.remove_at(i)

	# Update Impact Screen Flash fade + Directional Hurt Edges + BGM Pre-Duck & Low-Pass recovery
	if _screen_flash_rect != null:
		if _screen_flash_alpha > 0.005:
			_screen_flash_alpha = maxf(0.0, _screen_flash_alpha - dt * 3.8)
			_screen_flash_rect.color.a = _screen_flash_alpha
		else:
			_screen_flash_rect.color.a = 0.0

	for k in _dir_edges:
		var a := float(_dir_edge_alpha[k])
		if a > 0.005:
			a = maxf(0.0, a - dt * 2.4)
			_dir_edge_alpha[k] = a
			(_dir_edges[k] as ColorRect).color.a = a
		else:
			(_dir_edges[k] as ColorRect).color.a = 0.0

	if _bgm_player != null:
		if _bgm_duck_t > 0.0:
			_bgm_duck_t -= dt
		else:
			_bgm_player.volume_db = lerpf(_bgm_player.volume_db, _bgm_base_db, minf(1.0, dt * 10.0))

	if _lowpass_t > 0.0:
		_lowpass_t -= dt
		if _lowpass_t <= 0.0 and _lowpass_idx >= 0:
			AudioServer.set_bus_effect_enabled(0, _lowpass_idx, false)

	# Update Floating 3D Damage Popups
	for i in range(active_popups.size() - 1, -1, -1):
		var pop := active_popups[i]
		var lbl: Label3D = pop["node"]
		pop["elapsed"] += dt
		var t := clampf(float(pop["elapsed"]) / float(pop["duration"]), 0.0, 1.0)
		if not is_instance_valid(lbl) or t >= 1.0:
			if is_instance_valid(lbl):
				lbl.queue_free()
			active_popups.remove_at(i)
		else:
			lbl.position.y += dt * (1.8 * (1.0 - t * 0.6))
			var sc := lerpf(1.55, 0.95, minf(t * 3.5, 1.0))
			lbl.scale = Vector3(sc, sc, sc)
			lbl.modulate.a = 1.0 - pow(t, 2.2)

	# Update Hit Flash decay
	for i in range(active_flashes.size() - 1, -1, -1):
		var fl := active_flashes[i]
		fl["remaining"] -= dt
		if fl["remaining"] <= 0.0:
			for m in fl["meshes"]:
				if is_instance_valid(m):
					m.material_overlay = null
			active_flashes.remove_at(i)
		else:
			var ratio := clampf(fl["remaining"] / maxf(fl["duration"], 0.001), 0.0, 1.0)
			fl["mat"].set_shader_parameter("intensity", ratio * ratio * 0.92)

	# Update short-lived Impact Lights
	for i in range(active_lights.size() - 1, -1, -1):
		var lg := active_lights[i]
		lg["remaining"] -= dt
		if lg["remaining"] <= 0.0:
			if is_instance_valid(lg["node"]):
				lg["node"].queue_free()
			active_lights.remove_at(i)
		else:
			var r := clampf(lg["remaining"] / lg["duration"], 0.0, 1.0)
			lg["node"].light_energy = lg["max_energy"] * r * r

	# Update Directional Camera Shake & Spring-Damped FOV
	if camera != null:
		if trauma > 0.0:
			var shake := trauma * trauma
			var s_offset := (
				shake_dir * (sin(_time_acc * 95.0) * 0.16 * shake)
				+ Vector3(0.0, cos(_time_acc * 120.0) * 0.08 * shake, 0.0)
			)
			camera.position = base_cam_pos + s_offset
			trauma = maxf(0.0, trauma - dt * 2.8)
		else:
			camera.position = base_cam_pos

		# Critically damped spring back to base_fov
		var k_spring := 180.0
		var c_damp := 22.0
		var acc := -k_spring * fov_offset - c_damp * fov_vel
		fov_vel += acc * dt
		fov_offset += fov_vel * dt
		camera.fov = clampf(base_fov + fov_offset, 35.0, 65.0)

func _collect_meshes(node: Node, out: Array[MeshInstance3D]) -> void:
	if node is MeshInstance3D:
		out.append(node)
	for c in node.get_children():
		_collect_meshes(c, out)

func spawn_damage_number(world_pos: Vector3, amount: int, is_heavy: bool = false, custom_text: String = "") -> void:
	var lbl := Label3D.new()
	if custom_text != "":
		lbl.text = custom_text
	else:
		lbl.text = "-%d!" % amount if is_heavy else "-%d" % amount
	lbl.font_size = 72 if custom_text != "" else (64 if is_heavy else 46)
	lbl.outline_size = 14
	lbl.outline_modulate = Color(0.02, 0.04, 0.08, 1.0)
	lbl.modulate = Color(1.0, 0.45, 0.15, 1.0) if custom_text != "" else (Color(1.0, 0.88, 0.25, 1.0) if is_heavy else Color(0.88, 0.97, 1.0, 1.0))
	lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	lbl.no_depth_test = true
	lbl.position = world_pos + Vector3(randf_range(-0.2, 0.2), 0.75, randf_range(-0.15, 0.15))
	get_parent().add_child(lbl)
	active_popups.append({"node": lbl, "elapsed": 0.0, "duration": 0.75})

func trigger_telegraph_flash(actor: Node3D, color: Color = Color(1.0, 0.22, 0.15, 1.0), duration: float = 0.35) -> void:
	if actor == null or _hit_flash_shader == null:
		return
	var meshes: Array[MeshInstance3D] = []
	_collect_meshes(actor, meshes)
	if meshes.is_empty():
		return
	var mat := ShaderMaterial.new()
	mat.shader = _hit_flash_shader
	mat.set_shader_parameter("flash_color", color)
	mat.set_shader_parameter("intensity", 0.85)
	for m in meshes:
		m.material_overlay = mat
	active_flashes.append({"meshes": meshes, "mat": mat, "remaining": duration, "duration": duration})

func play_swing(is_heavy: bool = false) -> void:
	_play_sfx("sfx_swing.wav", 0.84 if is_heavy else 1.08, 0.0)

func play_hero_effort(is_heavy: bool = false) -> void:
	if is_heavy:
		_play_sfx("sfx_hero_heavy_shout.wav", randf_range(0.96, 1.04), 3.5)
	else:
		_play_sfx("sfx_hero_effort.wav", randf_range(0.96, 1.08), 1.5)

func play_enemy_hurt() -> void:
	_play_sfx("sfx_enemy_hurt.wav", randf_range(0.90, 1.12), 1.0)

func play_dash() -> void:
	_play_sfx("sfx_dash.wav", randf_range(0.95, 1.08), 0.0)

func play_footstep(volume_db: float = -5.0) -> void:
	_play_sfx("sfx_footstep.wav", randf_range(0.88, 1.14), volume_db)

func _play_sfx(filename: String, pitch: float, volume_db: float = 0.0) -> void:
	var full := _sfx_dir.path_join(filename)
	var stream: AudioStream = _sfx_cache.get(filename, null)
	if stream == null:
		if full.begins_with("res://") and ResourceLoader.exists(full):
			var res := ResourceLoader.load(full)
			if res is AudioStream:
				stream = res
		elif FileAccess.file_exists(full):
			stream = AudioStreamWAV.load_from_file(full)
		if stream == null:
			return
		_sfx_cache[filename] = stream
	for p in _audio_players:
		if not p.playing:
			p.stream = stream
			p.pitch_scale = pitch
			p.volume_db = volume_db
			p.play()
			return
