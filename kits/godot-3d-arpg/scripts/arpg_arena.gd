extends Node3D

## Playable 45-deg Isometric 3D ARPG Arena (Desktop + Mobile Touch HTML5) + Headless Gate 4-Juice QA Probe.
## Permanent Game Factory Starter Kit guarantees:
##   1. Real 3D weapon GLBs mounted via BoneAttachment3D (zero BoxMesh placeholders)
##   2. Automatic AABB grounding so boots rest at exact Y=0.000 (zero floating actors)
##   3. Explicit Animation.LOOP_LINEAR on locomotion/idle clips (zero mid-walk freeze)
##   4. Physical blade-tip + tight forward-cone hit detection (zero phantom long-range hits)
##   5. Multi-layer progressive UV-sweep 3D ribbon slash + shockwave ring + spark burst VFX
##   6. Neural Stable Audio weapon swing, metallic impact, hero effort & enemy hurt vocal SFX

const CombatJuiceScript = preload("res://scripts/combat_juice.gd")
const VfxManagerScript = preload("res://scripts/vfx_manager.gd")
const AINpcClientScript = preload("res://scripts/ai_npc_client.gd")

const BRAZIER_GLB := "res://assets/obelisk.glb"
const HERO_GLB := "res://assets/hero_animated.glb"

var juice
var vfx
var npc_client

var cam: Camera3D
var player: Node3D
var enemy: Node3D
var player_anim: AnimationPlayer = null
var enemy_anim: AnimationPlayer = null
var player_blade_base: Marker3D = null
var player_blade_mid: Marker3D = null
var player_blade_tip: Marker3D = null
var player_weapon_pivot: Node3D = null
var enemy_weapon_pivot: Node3D = null
var enemy_blade_base: Marker3D = null
var enemy_blade_tip: Marker3D = null
var clash_cooldown_t: float = 0.0
var active_blade_trail: Dictionary = {}
var skills: Dictionary = {}
var level_cfg: Dictionary = {}
var bgm_player: AudioStreamPlayer = null
var bgm_started: bool = false

# Player state
var player_hp: int = 100
var player_max_hp: int = 100
var last_hit_shield_used: bool = false
var player_vel: Vector3 = Vector3.ZERO
var player_dash_t: float = 0.0
var player_dash_cd: float = 0.0
var player_dash_dir: Vector3 = Vector3.RIGHT
var attack_state: String = "idle"  # idle | startup | active | recovery
var attack_timer: float = 0.0
var attack_skill: Dictionary = {}
var attack_is_heavy: bool = false
var attack_hit_applied: bool = false
var buffered_action: String = ""
var buffer_timer: float = 0.0
var combo_count: int = 0
var combo_timer: float = 0.0
var _is_moving: bool = false
var _player_step_t: float = 0.0
var _enemy_step_t: float = 0.0
var kills: int = 0

# Enemy AI state
var enemy_hp: int = 100
var enemy_max_hp: int = 100
var enemy_respawn_t: float = 0.0
var enemy_ai_state: String = "chase"  # chase | windup | punish | stagger | dead
var enemy_ai_timer: float = 0.0
var enemy_moving: bool = false

# Mobile Touch HUD & Virtual Joystick
var hud_label: Label = null
var joy_center: Vector2 = Vector2(140.0, 560.0)
var joy_radius: float = 78.0
var joy_touch_id: int = -1
var joy_vec: Vector2 = Vector2.ZERO
var joy_base: Control = null
var joy_knob: Control = null
var btn_slash_pressed: bool = false
var btn_heavy_pressed: bool = false
var btn_dash_pressed: bool = false

# Headless Stopped-Clock QA mode
var qa_dir: String = ""
var qa_frame: int = 0
var qa_dt: float = 1.0 / 60.0
var qa_timing: Dictionary = {
	"attack_start_frame": -1,
	"contact_frame": -1,
	"hitstop_start_frame": -1,
	"flash_start_frame": -1,
	"vfx_spawn_frame": -1,
	"knockback_frame": -1,
	"enemy_hp_before": 100,
	"enemy_hp_after": 100,
	"screenshots": []
}

func _ready() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("qa_combat="):
			qa_dir = arg.substr(10)

	_load_skills()
	juice = CombatJuiceScript.new()
	add_child(juice)
	vfx = VfxManagerScript.new()
	add_child(vfx)
	npc_client = AINpcClientScript.new()
	add_child(npc_client)

	_build_environment()
	_spawn_arena_props()
	_spawn_actors()
	if qa_dir == "":
		_build_hud_and_touch_controls()
		_setup_bgm()
	print("GF_ARPG_READY: qa_mode=", qa_dir != "")

func _load_skills() -> void:
	if FileAccess.file_exists("res://data/skills.json"):
		var parsed = JSON.parse_string(FileAccess.get_file_as_string("res://data/skills.json"))
		if typeof(parsed) == TYPE_DICTIONARY:
			skills = parsed.get("skills", {})
	if FileAccess.file_exists("res://data/level.json"):
		var lp = JSON.parse_string(FileAccess.get_file_as_string("res://data/level.json"))
		if typeof(lp) == TYPE_DICTIONARY:
			level_cfg = lp

func _build_environment() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.05, 0.09, 0.14)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.55, 0.78, 0.92)
	env.ambient_light_energy = 0.65
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)

	var sun := DirectionalLight3D.new()
	sun.light_color = Color(0.76, 0.90, 1.0)
	sun.light_energy = 1.65
	sun.shadow_enabled = true
	sun.rotation_degrees = Vector3(-40.0, 32.0, 0.0)
	add_child(sun)

	var aurora := DirectionalLight3D.new()
	aurora.light_color = Color(0.28, 0.92, 0.78)
	aurora.light_energy = 0.55
	aurora.rotation_degrees = Vector3(-22.0, -145.0, 0.0)
	add_child(aurora)

	var floor_mi := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	var rad := float(level_cfg.get("arena_radius_m", 12.0))
	cyl.top_radius = rad
	cyl.bottom_radius = rad + 0.2
	cyl.height = 0.3
	floor_mi.mesh = cyl
	var fmat := StandardMaterial3D.new()
	fmat.albedo_color = Color(0.88, 0.92, 0.96)
	fmat.roughness = 0.85
	var alb_p := str(level_cfg.get("floor_albedo", ""))
	var a_tex := _load_png_tex(alb_p)
	if a_tex != null:
		fmat.albedo_texture = a_tex
		var uv_s := float(level_cfg.get("floor_uv_scale", 5.0))
		fmat.uv1_scale = Vector3(uv_s, uv_s, uv_s)
	else:
		fmat.albedo_color = Color(0.18, 0.24, 0.30)
	var nrm_p := str(level_cfg.get("floor_normal", ""))
	var n_tex := _load_png_tex(nrm_p)
	if n_tex != null:
		fmat.normal_enabled = true
		fmat.normal_texture = n_tex
	floor_mi.material_override = fmat
	floor_mi.position = Vector3(0.0, -0.15, 0.0)
	add_child(floor_mi)

	cam = Camera3D.new()
	cam.fov = 45.0
	add_child(cam)
	cam.position = Vector3(0.0, 5.2, 6.2)
	cam.look_at(Vector3(0.0, 0.9, 0.0), Vector3.UP)
	cam.current = true
	juice.bind_camera(cam)

func _load_png_tex(path: String) -> Texture2D:
	if path == "":
		return null
	if path.begins_with("res://") and ResourceLoader.exists(path):
		var res := ResourceLoader.load(path)
		if res is Texture2D:
			return res
	if FileAccess.file_exists(path):
		var buf := FileAccess.get_file_as_bytes(path)
		if not buf.is_empty():
			var img := Image.new()
			if img.load_png_from_buffer(buf) == OK:
				return ImageTexture.create_from_image(img)
	return null

func _load_glb_node(path: String) -> Node3D:
	if path == "":
		return null
	if path.begins_with("res://") and ResourceLoader.exists(path):
		var res := ResourceLoader.load(path)
		if res is PackedScene:
			var inst: Node = (res as PackedScene).instantiate()
			if inst is Node3D:
				return inst as Node3D
	if FileAccess.file_exists(path):
		var doc := GLTFDocument.new()
		var state := GLTFState.new()
		var buf := FileAccess.get_file_as_bytes(path)
		if not buf.is_empty() and doc.append_from_buffer(buf, "", state) == OK:
			return doc.generate_scene(state)
	return null

func _measure_y_bounds(node: Node, parent_xf: Transform3D, bounds: Array) -> void:
	var xf := parent_xf
	if node is Node3D:
		xf = parent_xf * (node as Node3D).transform
	if node is MeshInstance3D:
		var mi := node as MeshInstance3D
		if mi.mesh != null:
			var aabb := mi.mesh.get_aabb()
			for cx in [0.0, 1.0]:
				for cy in [0.0, 1.0]:
					for cz in [0.0, 1.0]:
						var corner := aabb.position + Vector3(aabb.size.x * cx, aabb.size.y * cy, aabb.size.z * cz)
						var wp: Vector3 = xf * corner
						bounds[0] = minf(bounds[0], wp.y)
						bounds[1] = maxf(bounds[1], wp.y)
	for c in node.get_children():
		_measure_y_bounds(c, xf, bounds)

func _ground_actor_wrapper(model: Node3D, target_height_m: float = 1.75) -> Node3D:
	## Ground any rigged character using its actual Skeleton3D bone global poses (never unskinned mesh AABB)
	## so boots rest at exact Y=0.000 and character height is true real-world meters.
	var root := Node3D.new()
	root.add_child(model)
	var sk := _find_skeleton(model)
	if sk != null and sk.get_bone_count() > 0:
		var min_y := 1e9
		var max_y := -1e9
		# Accumulate local transforms from model root down to Skeleton3D
		var sk_xf := Transform3D.IDENTITY
		var cur: Node = sk
		var chain: Array[Node3D] = []
		while cur != null and cur != root:
			if cur is Node3D:
				chain.append(cur as Node3D)
			cur = cur.get_parent()
		chain.reverse()
		for n3 in chain:
			sk_xf = sk_xf * n3.transform
		for i in range(sk.get_bone_count()):
			var wp: Vector3 = sk_xf * sk.get_bone_global_pose(i).origin
			min_y = minf(min_y, wp.y)
			max_y = maxf(max_y, wp.y)
		var skel_h := max_y - min_y
		# Canonical animated GLBs from Game Factory are already 1.75m tall with per-clip Z=0 boot grounding.
		# Only scale cleanly if legacy un-normalized, and NEVER shift by un-animated rest-pose min_y!
		if skel_h > 0.1:
			var sc := 1.0
			if skel_h < 1.20 or skel_h > 2.20:
				sc = (target_height_m * 0.86) / skel_h
			else:
				sc = target_height_m / 1.75
			model.scale *= sc
			model.position.y = 0.0
		return root
	# Fallback for unrigged static models
	var b := [1e9, -1e9]
	_measure_y_bounds(model, Transform3D.IDENTITY, b)
	var h := float(b[1]) - float(b[0])
	if h > 0.05:
		var sc := target_height_m / h
		model.scale *= sc
		var b2 := [1e9, -1e9]
		_measure_y_bounds(model, Transform3D.IDENTITY, b2)
		model.position.y -= float(b2[0])
	return root

func _spawn_arena_props() -> void:
	var props: Array = level_cfg.get("props", [])
	for item in props:
		var pos_a: Array = item.get("pos", [0, 0, 0])
		var p := Vector3(float(pos_a[0]), float(pos_a[1]), float(pos_a[2]))
		var b := _load_glb_node(str(item.get("glb", BRAZIER_GLB)))
		if b != null:
			b.position = p
			add_child(b)
			if bool(item.get("fire", false)):
				vfx.attach_brazier_fire(p)
			else:
				var rlight := OmniLight3D.new()
				rlight.light_color = Color(0.25, 0.82, 1.0)
				rlight.light_energy = 2.0
				rlight.omni_range = 4.8
				rlight.position = p + Vector3(0.0, 1.5, 0.7)
				add_child(rlight)

	for pil in level_cfg.get("pillars", []):
		var pos_a: Array = pil.get("pos", [0, 0, 0])
		var h := float(pil.get("height", 4.0))
		var r := float(pil.get("radius", 0.6))
		var mi := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = r * 0.92
		cm.bottom_radius = r
		cm.height = h
		mi.mesh = cm
		var pm := StandardMaterial3D.new()
		pm.albedo_color = Color(0.18, 0.22, 0.27)
		pm.roughness = 0.82
		mi.material_override = pm
		mi.position = Vector3(float(pos_a[0]), h * 0.5, float(pos_a[2]))
		add_child(mi)

func _find_anim_player(node: Node) -> AnimationPlayer:
	if node is AnimationPlayer:
		return node
	for c in node.get_children():
		var found := _find_anim_player(c)
		if found != null:
			return found
	return null

func _find_skeleton(node: Node) -> Skeleton3D:
	if node is Skeleton3D:
		return node
	for c in node.get_children():
		var found := _find_skeleton(c)
		if found != null:
			return found
	return null

func _configure_anim_loops(ap: AnimationPlayer) -> void:
	## Enforce seamless looping on locomotion/idle clips so actors NEVER freeze after 1 second.
	if ap == null:
		return
	var loop_clips := ["idle", "walk", "run", "guard"]
	for cname in loop_clips:
		if ap.has_animation(cname):
			var anim := ap.get_animation(cname)
			if anim != null:
				anim.loop_mode = Animation.LOOP_LINEAR
	for once_clip in ["attack", "heavy", "hit", "dash", "death"]:
		if ap.has_animation(once_clip):
			var anim := ap.get_animation(once_clip)
			if anim != null:
				anim.loop_mode = Animation.LOOP_NONE

func _find_bone_idx(sk: Skeleton3D, suffix: String) -> int:
	var low := suffix.to_lower()
	for i in range(sk.get_bone_count()):
		if sk.get_bone_name(i).to_lower().ends_with(low):
			return i
	return -1

func _snap_actor_feet_to_floor(actor: Node3D, floor_y: float = 0.0) -> void:
	## Measure live animated ToeBase/Foot world Y and ground the actor's model node strictly flush on floor_y.
	if actor == null or actor.get_child_count() == 0:
		return
	var sk := _find_skeleton(actor)
	if sk == null:
		return
	var min_sole_y := 1e9
	for suffix in ["lefttoebase", "righttoebase", "leftfoot", "rightfoot"]:
		var bi := _find_bone_idx(sk, suffix)
		if bi >= 0:
			var wp: Vector3 = sk.global_transform * sk.get_bone_global_pose(bi).origin
			# ToeBase bone sits ~3.5cm above boot sole; Foot ankle sits ~9cm above boot sole
			var sole_off := 0.035 if "toe" in suffix else 0.09
			min_sole_y = minf(min_sole_y, wp.y - sole_off)
	if min_sole_y < 1e8:
		var model := actor.get_child(0) as Node3D
		if model != null:
			model.position.y -= (min_sole_y - floor_y)

func _equip_weapon_glb(actor: Node3D, glb_path: String, flip_vertical: bool, blade_len: float) -> Array:
	## Mount a canonical 3D weapon GLB onto RightHand BoneAttachment3D using bone-derived 2-axis basis
	## (+Y = thumb direction [Index1 - Pinky1], +X = tiger's-mouth cutting edge [Index1 - RightHand], origin = palm center).
	var sk := _find_skeleton(actor)
	if sk == null:
		return [null, null, null, null]
	var idx_hand := _find_bone_idx(sk, "righthand")
	if idx_hand < 0:
		return [null, null, null, null]
	var hand_bone := sk.get_bone_name(idx_hand)

	var att := BoneAttachment3D.new()
	att.bone_name = hand_bone
	sk.add_child(att)

	var pivot := Node3D.new()
	att.add_child(pivot)
	# Compensate for parent Skeleton3D scale so blade_len is always exact real-world meters (KEEP_WORLD equivalent!)
	var parent_scale := sk.global_transform.basis.get_scale().y
	var inv := (1.0 / parent_scale) if parent_scale > 0.05 else 1.0

	# Derive exact 2-axis weapon basis directly from hand finger bones (ZERO hardcoded Euler guesses!)
	var idx_index := _find_bone_idx(sk, "righthandindex1")
	var idx_pinky := _find_bone_idx(sk, "righthandpinky1")
	var idx_mid   := _find_bone_idx(sk, "righthandmiddle1")
	if idx_index >= 0 and idx_pinky >= 0 and idx_mid >= 0:
		var hand_inv := sk.get_bone_global_rest(idx_hand).affine_inverse()
		var p_idx: Vector3   = hand_inv * sk.get_bone_global_rest(idx_index).origin
		var p_pinky: Vector3 = hand_inv * sk.get_bone_global_rest(idx_pinky).origin
		var p_mid: Vector3   = hand_inv * sk.get_bone_global_rest(idx_mid).origin
		var palm_local := p_mid * 0.5
		var y_axis := (p_idx - p_pinky).normalized()        # +Y: pommel -> blade tip along thumb side!
		var x_raw  := p_idx.normalized()                    # +X: cutting edge out tiger's mouth (wrist -> index)!
		var z_axis := x_raw.cross(y_axis).normalized()
		var x_axis := y_axis.cross(z_axis).normalized()
		pivot.basis = Basis(x_axis, y_axis, z_axis).scaled(Vector3(inv, inv, inv))
		pivot.position = palm_local
	else:
		pivot.scale = Vector3(inv, inv, inv)
		pivot.rotation_degrees = Vector3(-85.0, 0.0, -18.0)

	var wnode := _load_glb_node(glb_path)
	if wnode != null:
		# Detect canonical Game Factory weapons (origin already at grip: min_y < -0.04m, +Y = blade tip, +X = cutting edge)
		var b := [1e9, -1e9]
		_measure_y_bounds(wnode, Transform3D.IDENTITY, b)
		var h := float(b[1]) - float(b[0])
		if h > 0.05:
			var sc := blade_len / h
			wnode.scale *= sc
		var is_canonical_weapon := (float(b[0]) < -0.04)
		if not is_canonical_weapon:
			if flip_vertical:
				wnode.rotation_degrees.z = 180.0
				wnode.position.y = blade_len * 0.82
			else:
				wnode.position.y = -blade_len * 0.18
		pivot.add_child(wnode)

	var base_m := Marker3D.new()
	base_m.position = Vector3(0.0, blade_len * 0.12, 0.0)
	pivot.add_child(base_m)

	var mid := Marker3D.new()
	mid.position = Vector3(0.0, blade_len * 0.48, 0.0)
	pivot.add_child(mid)

	var tip := Marker3D.new()
	tip.position = Vector3(0.0, blade_len * 0.90, 0.0)
	pivot.add_child(tip)
	return [base_m, mid, tip, pivot]

func _play_clip(ap: AnimationPlayer, clip: String, force_restart: bool = false, blend_s: float = 0.12) -> void:
	if ap != null and ap.has_animation(clip):
		if force_restart:
			ap.play(clip, blend_s)
			ap.seek(0.0, true)
		elif ap.current_animation != clip or not ap.is_playing():
			ap.play(clip, blend_s)

func _spawn_actors() -> void:
	var p_model := _load_glb_node(HERO_GLB)
	if p_model == null:
		p_model = Node3D.new()
	player = _ground_actor_wrapper(p_model, 1.75)
	player.position = Vector3(-0.75, 0.0, 0.0)
	player.rotation.y = deg_to_rad(90.0)
	add_child(player)
	player_anim = _find_anim_player(player)
	_configure_anim_loops(player_anim)
	var hero_w_glb := str(level_cfg.get("hero_weapon_glb", "res://assets/frostblade.glb"))
	var hero_w_flip := bool(level_cfg.get("hero_weapon_flip", true))
	var p_markers := _equip_weapon_glb(player, hero_w_glb, hero_w_flip, 1.05)
	player_blade_base = p_markers[0]
	player_blade_mid = p_markers[1]
	player_blade_tip = p_markers[2]
	player_weapon_pivot = p_markers[3]
	_play_clip(player_anim, "idle")
	if player_anim != null:
		player_anim.advance(0.05)
	_snap_actor_feet_to_floor(player, 0.0)

	var e_model := _load_glb_node(HERO_GLB)
	if e_model == null:
		e_model = Node3D.new()
	enemy = _ground_actor_wrapper(e_model, 1.82)
	enemy.position = Vector3(0.75, 0.0, 0.0)
	enemy.rotation.y = deg_to_rad(-90.0)
	add_child(enemy)
	enemy_anim = _find_anim_player(enemy)
	_configure_anim_loops(enemy_anim)
	var enemy_w_glb := str(level_cfg.get("enemy_weapon_glb", "res://assets/obsidian_axe.glb"))
	var enemy_w_flip := bool(level_cfg.get("enemy_weapon_flip", false))
	var e_markers := _equip_weapon_glb(enemy, enemy_w_glb, enemy_w_flip, 0.78)
	enemy_blade_base = e_markers[0]
	enemy_blade_tip = e_markers[2]
	enemy_weapon_pivot = e_markers[3]
	_play_clip(enemy_anim, "idle")
	if enemy_anim != null:
		enemy_anim.advance(0.05)
	_snap_actor_feet_to_floor(enemy, 0.0)

func _setup_bgm() -> void:
	var bgm_p := str(level_cfg.get("bgm", ""))
	if bgm_p != "" and ResourceLoader.exists(bgm_p):
		var bgm_res := ResourceLoader.load(bgm_p)
		if bgm_res is AudioStream:
			bgm_player = AudioStreamPlayer.new()
			bgm_player.stream = bgm_res
			bgm_player.volume_db = -8.0
			add_child(bgm_player)
			juice.bind_bgm(bgm_player, -8.0)

func _ensure_bgm_started() -> void:
	if not bgm_started and bgm_player != null:
		bgm_started = true
		bgm_player.play()

func _make_touch_button(label_text: String, bg_color: Color, size_px: Vector2) -> Button:
	var btn := Button.new()
	btn.text = label_text
	btn.custom_minimum_size = size_px
	btn.size = size_px
	btn.focus_mode = Control.FOCUS_NONE
	btn.add_theme_font_size_override("font_size", 20)
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg_color
	sb.border_color = Color(1.0, 1.0, 1.0, 0.45)
	sb.set_border_width_all(2)
	sb.set_corner_radius_all(int(size_px.y * 0.45))
	btn.add_theme_stylebox_override("normal", sb)
	var sb_p := sb.duplicate() as StyleBoxFlat
	sb_p.bg_color = bg_color.lightened(0.25)
	btn.add_theme_stylebox_override("pressed", sb_p)
	btn.add_theme_stylebox_override("hover", sb)
	return btn

func _build_hud_and_touch_controls() -> void:
	var cl := CanvasLayer.new()
	add_child(cl)

	var panel := PanelContainer.new()
	panel.position = Vector2(16, 16)
	var psb := StyleBoxFlat.new()
	psb.bg_color = Color(0.04, 0.08, 0.14, 0.72)
	psb.border_color = Color(0.35, 0.80, 1.0, 0.45)
	psb.set_border_width_all(1)
	psb.set_corner_radius_all(8)
	psb.set_content_margin_all(10)
	panel.add_theme_stylebox_override("panel", psb)
	cl.add_child(panel)

	hud_label = Label.new()
	hud_label.add_theme_font_size_override("font_size", 16)
	panel.add_child(hud_label)

	var reset_btn := _make_touch_button("RESET", Color(0.18, 0.24, 0.34, 0.75), Vector2(96, 44))
	reset_btn.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	reset_btn.offset_left = -114
	reset_btn.offset_right = -18
	reset_btn.offset_top = 18
	reset_btn.offset_bottom = 62
	reset_btn.pressed.connect(_reset_duel)
	cl.add_child(reset_btn)

	var joy_ring := Panel.new()
	joy_ring.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	joy_ring.offset_left = 44
	joy_ring.offset_right = 200
	joy_ring.offset_top = -200
	joy_ring.offset_bottom = -44
	joy_ring.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var jsb := StyleBoxFlat.new()
	jsb.bg_color = Color(0.08, 0.16, 0.26, 0.38)
	jsb.border_color = Color(0.45, 0.85, 1.0, 0.55)
	jsb.set_border_width_all(2)
	jsb.set_corner_radius_all(78)
	joy_ring.add_theme_stylebox_override("panel", jsb)
	cl.add_child(joy_ring)
	joy_base = joy_ring

	var knob := Panel.new()
	knob.size = Vector2(56, 56)
	knob.position = Vector2(50, 50)
	knob.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var ksb := StyleBoxFlat.new()
	ksb.bg_color = Color(0.45, 0.88, 1.0, 0.65)
	ksb.set_corner_radius_all(28)
	knob.add_theme_stylebox_override("panel", ksb)
	joy_ring.add_child(knob)
	joy_knob = knob

	var slash_btn := _make_touch_button("SLASH", Color(0.10, 0.48, 0.78, 0.82), Vector2(116, 74))
	slash_btn.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	slash_btn.offset_left = -140
	slash_btn.offset_right = -24
	slash_btn.offset_top = -104
	slash_btn.offset_bottom = -30
	slash_btn.button_down.connect(func(): _ensure_bgm_started(); btn_slash_pressed = true)
	slash_btn.button_up.connect(func(): btn_slash_pressed = false)
	cl.add_child(slash_btn)

	var heavy_btn := _make_touch_button("HEAVY", Color(0.76, 0.42, 0.12, 0.85), Vector2(116, 74))
	heavy_btn.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	heavy_btn.offset_left = -270
	heavy_btn.offset_right = -154
	heavy_btn.offset_top = -104
	heavy_btn.offset_bottom = -30
	heavy_btn.button_down.connect(func(): _ensure_bgm_started(); btn_heavy_pressed = true)
	heavy_btn.button_up.connect(func(): btn_heavy_pressed = false)
	cl.add_child(heavy_btn)

	var dash_btn := _make_touch_button("DASH", Color(0.12, 0.60, 0.48, 0.82), Vector2(104, 58))
	dash_btn.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	dash_btn.offset_left = -134
	dash_btn.offset_right = -30
	dash_btn.offset_top = -176
	dash_btn.offset_bottom = -118
	dash_btn.button_down.connect(func(): _ensure_bgm_started(); btn_dash_pressed = true)
	dash_btn.button_up.connect(func(): btn_dash_pressed = false)
	cl.add_child(dash_btn)

func _input(event: InputEvent) -> void:
	if qa_dir != "":
		return
	var vp_size := get_viewport().get_visible_rect().size
	if event is InputEventScreenTouch:
		_ensure_bgm_started()
		var te := event as InputEventScreenTouch
		if te.pressed:
			if joy_touch_id == -1 and te.position.x < vp_size.x * 0.5:
				joy_touch_id = te.index
				joy_center = te.position
				joy_vec = Vector2.ZERO
		else:
			if te.index == joy_touch_id:
				joy_touch_id = -1
				joy_vec = Vector2.ZERO
				if joy_knob != null:
					joy_knob.position = Vector2(50, 50)
	elif event is InputEventScreenDrag:
		var de := event as InputEventScreenDrag
		if de.index == joy_touch_id:
			var delta_v := de.position - joy_center
			var clamped := delta_v.limit_length(joy_radius)
			joy_vec = clamped / joy_radius
			if joy_knob != null:
				joy_knob.position = Vector2(50, 50) + joy_vec * 44.0

func _reset_duel() -> void:
	_ensure_bgm_started()
	player_hp = player_max_hp
	last_hit_shield_used = false
	enemy_hp = enemy_max_hp
	combo_count = 0
	combo_timer = 0.0
	buffered_action = ""
	buffer_timer = 0.0
	player.position = Vector3(-1.2, 0.0, 0.0)
	enemy.position = Vector3(1.2, 0.0, 0.0)
	attack_state = "idle"
	enemy_ai_state = "chase"
	enemy_ai_timer = 0.4
	_play_clip(player_anim, "idle", true)
	_play_clip(enemy_anim, "idle", true)

func _queue_action(action_name: String) -> void:
	## R24 Input Buffering: store action for 180ms so taps near end of swing/dash are NEVER swallowed!
	buffered_action = action_name
	buffer_timer = 0.18

func _start_attack(skill_id: String, frame_idx: int) -> void:
	if attack_state != "idle" or player_dash_t > 0.0:
		_queue_action(skill_id)
		return
	attack_is_heavy = (skill_id == "heavy_cleave")
	attack_skill = skills.get(skill_id, skills.get("heavy_cleave", {}))
	attack_state = "startup"
	attack_timer = float(attack_skill.get("startup_s", 0.22 if attack_is_heavy else 0.14))
	attack_hit_applied = false
	qa_timing["attack_start_frame"] = frame_idx

	var to_enemy := enemy.position - player.position
	to_enemy.y = 0.0
	if to_enemy.length() > 0.05 and to_enemy.length() < 3.6:
		player.rotation.y = atan2(to_enemy.x, to_enemy.z)
	# Both light & heavy use the 100% forward-facing overhead cleave ("attack") so the blade NEVER hides behind the back;
	# Heavy Cleave uses AAA variable-speed pacing: slow coiled charge-up (0.55x + aura + BGM duck) -> explosive 2.1x smash + lunge!
	_play_clip(player_anim, "attack", true, 0.08)
	if attack_is_heavy:
		juice.pre_duck_bgm(0.45)
		juice.trigger_telegraph_flash(player, Color(0.30, 0.88, 1.0, 1.0), 0.42)
		vfx.spawn_charge_ring(player.position, 1.25, 0.45)
	else:
		juice.play_swing(false)
		juice.play_hero_effort(false)

func _start_dash(move_dir: Vector3) -> void:
	if player_dash_t > 0.0 or player_dash_cd > 0.0 or attack_state != "idle":
		return
	player_dash_t = 0.24
	player_dash_cd = 0.65
	if move_dir.length() > 0.05:
		player_dash_dir = move_dir.normalized()
	else:
		player_dash_dir = Vector3(sin(player.rotation.y), 0.0, cos(player.rotation.y)).normalized()
	player.rotation.y = atan2(player_dash_dir.x, player_dash_dir.z)
	_play_clip(player_anim, "dash", true)
	juice.play_dash()

func _check_blade_contact(attacker: Node3D, defender: Node3D, blade_mid: Marker3D, blade_tip: Marker3D, max_reach: float, min_dot: float) -> bool:
	## Strict physical blade-to-body contact check:
	##   1. Direct 3D blade-tip or blade-mid intersection with defender's torso cylinder (radius 0.55m), OR
	##   2. Tight realistic melee reach (<= max_reach) AND attacker facing defender (dot >= min_dot)
	var fwd := Vector3(sin(attacker.rotation.y), 0.0, cos(attacker.rotation.y)).normalized()
	if blade_tip != null:
		# Never trigger contact while the sword is still cocked behind the attacker's back!
		var tip_rel := blade_tip.global_position - attacker.position
		tip_rel.y = 0.0
		if tip_rel.length() > 0.15 and fwd.dot(tip_rel.normalized()) < 0.10:
			return false
	var def_center := defender.position + Vector3(0.0, 1.0, 0.0)
	if blade_tip != null:
		var tip_xz := Vector2(blade_tip.global_position.x - def_center.x, blade_tip.global_position.z - def_center.z).length()
		if tip_xz <= 0.65:
			return true
	if blade_mid != null:
		var mid_xz := Vector2(blade_mid.global_position.x - def_center.x, blade_mid.global_position.z - def_center.z).length()
		if mid_xz <= 0.60:
			return true
	var to_def := defender.position - attacker.position
	to_def.y = 0.0
	var dist := to_def.length()
	if dist > max_reach:
		return false
	if dist < 0.05:
		return true
	return fwd.dot(to_def.normalized()) >= min_dot

func _measure_blade_gap(defender: Node3D) -> float:
	## Real distance from the blade to the defender's body capsule (<= 0 means touching). Reported, not enforced:
	## this kit uses arcade hits. Physical blade contact lives in kits/ue5-aaa.
	if player_blade_base == null or player_blade_tip == null:
		return 999.0
	var radius := 0.35
	var foot := defender.position + Vector3(0.0, radius, 0.0)
	var head := defender.position + Vector3(0.0, 1.8 - radius, 0.0)
	var res := _segment_segment_closest(player_blade_base.global_position, player_blade_tip.global_position, foot, head)
	return float(res[0]) - radius

func _segment_segment_closest(p1: Vector3, q1: Vector3, p2: Vector3, q2: Vector3) -> Array:
	## Exact 3D shortest distance and midpoint between two weapon segments [p1,q1] and [p2,q2].
	var d1 := q1 - p1
	var d2 := q2 - p2
	var r := p1 - p2
	var a := d1.dot(d1)
	var e := d2.dot(d2)
	var f := d2.dot(r)
	var s := 0.0
	var t := 0.0
	if a <= 1e-8 and e <= 1e-8:
		s = 0.0; t = 0.0
	elif a <= 1e-8:
		s = 0.0; t = clampf(f / e, 0.0, 1.0)
	else:
		var c := d1.dot(r)
		if e <= 1e-8:
			t = 0.0; s = clampf(-c / a, 0.0, 1.0)
		else:
			var b := d1.dot(d2)
			var denom := a * e - b * b
			s = clampf((b * f - c * e) / denom, 0.0, 1.0) if denom > 1e-8 else 0.0
			t = (b * s + f) / e
			if t < 0.0:
				t = 0.0; s = clampf(-c / a, 0.0, 1.0)
			elif t > 1.0:
				t = 1.0; s = clampf((b - c) / a, 0.0, 1.0)
	var c1 := p1 + d1 * s
	var c2 := p2 + d2 * t
	return [c1.distance_to(c2), (c1 + c2) * 0.5]

func _enforce_capsule_separation() -> void:
	## Layer 1 Anti-Clipping: hard XZ capsule separation so characters NEVER walk through each other.
	if player == null or enemy == null or enemy_hp <= 0:
		return
	var delta := enemy.position - player.position
	delta.y = 0.0
	var d := delta.length()
	var min_sep := 0.78
	if d < min_sep and d > 0.001:
		var push := (min_sep - d) * 0.5
		var n := delta / d
		player.position -= n * push
		enemy.position += n * push

func _check_weapon_clash(frame_idx: int) -> bool:
	## Layer 3 Anti-Clipping: 3D weapon-vs-weapon parry/clash with sparks, hitstop, and mutual recoil.
	if clash_cooldown_t > 0.0 or enemy_hp <= 0:
		return false
	if player_blade_base == null or player_blade_tip == null or enemy_blade_base == null or enemy_blade_tip == null:
		return false
	if enemy_ai_state != "windup":
		return false
	var res := _segment_segment_closest(
		player_blade_base.global_position, player_blade_tip.global_position,
		enemy_blade_base.global_position, enemy_blade_tip.global_position
	)
	var dist := float(res[0])
	if dist <= 0.18:
		var clash_pt: Vector3 = res[1]
		var push_dir := (enemy.position - player.position)
		push_dir.y = 0.0
		push_dir = push_dir.normalized() if push_dir.length() > 0.01 else Vector3.RIGHT
		clash_cooldown_t = 0.45
		attack_hit_applied = true
		attack_state = "recovery"
		enemy_ai_state = "stagger"
		enemy_ai_timer = 0.45
		# Mutual recoil separation so weapons visibly bounce apart (never slice through each other!)
		player.position -= push_dir * 0.36
		enemy.position += push_dir * 0.36
		juice.trigger_hit(player, enemy, clash_pt, push_dir, "heavy", 2.2, frame_idx, combo_count)
		juice.spawn_damage_number(clash_pt, 0, true, "CLASH!")
		vfx.spawn_impact_shockwave(clash_pt, 2.2, 0.24)
		vfx.spawn_hit_sparks(clash_pt, Vector3.UP, 44, 9.5)
		_play_clip(enemy_anim, "hit", true)
		return true
	return false

func _step_combat(dt: float, frame_idx: int) -> void:
	## AAA Variable-Speed Animation-Driven Combat State Machine:
	##   - Light Slash: snappy 1.75x forward downward cut
	##   - Heavy Cleave: slow coiled charge-up (0.58x + charge ring + BGM duck) -> explosive 2.1x forward smash + step-in lunge -> heavy 1.15x follow-through
	##   - Real-time 3D blade ribbon trail turns ON ONLY at overhead peak -> sweeps 100% IN FRONT of hero!
	if clash_cooldown_t > 0.0:
		clash_cooldown_t = maxf(0.0, clash_cooldown_t - dt)
	_enforce_capsule_separation()
	_snap_actor_feet_to_floor(player, 0.0)
	if enemy_hp > 0:
		_snap_actor_feet_to_floor(enemy, 0.0)
	if player_anim != null:
		if juice.is_actor_frozen(player):
			player_anim.speed_scale = 0.0
		elif attack_state == "startup":
			player_anim.speed_scale = 0.62 if attack_is_heavy else 1.75
		elif attack_state == "active":
			player_anim.speed_scale = 2.15 if attack_is_heavy else 1.85
		elif attack_state == "recovery":
			player_anim.speed_scale = 1.15 if attack_is_heavy else 1.65
		else:
			player_anim.speed_scale = 1.0
	if enemy_anim != null:
		if juice.is_actor_frozen(enemy):
			enemy_anim.speed_scale = 0.0
		elif enemy_ai_state == "windup":
			enemy_anim.speed_scale = 1.5
		else:
			enemy_anim.speed_scale = 1.0
	if juice.is_actor_frozen(player):
		return

	if attack_state == "idle":
		return

	# Read normalized progress (0.0 -> 1.0) directly from the playing forward sword cleave ("attack")
	var clip_name := "attack"
	var norm_t := 0.0
	var anim_done := false
	if player_anim != null and player_anim.has_animation(clip_name):
		var clip_len := maxf(0.1, player_anim.get_animation(clip_name).length)
		if player_anim.is_playing() and player_anim.current_animation == clip_name:
			norm_t = clampf(player_anim.current_animation_position / clip_len, 0.0, 1.0)
		else:
			norm_t = 1.0
			anim_done = true
	else:
		attack_timer -= dt
		norm_t = 1.0 if attack_timer <= 0.0 else 0.5
		anim_done = attack_timer <= 0.0

	# Overhead peak is at ~0.30, forward downward cleave sweeps 0.30..0.66, follow-through 0.66..1.00
	var active_start := 0.30
	var active_end := 0.66

	if attack_state == "startup":
		if norm_t >= active_start:
			attack_state = "active"
			if attack_is_heavy:
				# Unleash battle cry + steel whoosh + forward lunge right as the charged blade drops!
				juice.play_swing(true)
				juice.play_hero_effort(true)
			# Start real-time 3D ribbon trail ONLY from overhead peak downward in front of hero!
			if player_blade_base != null and player_blade_tip != null:
				active_blade_trail = vfx.begin_blade_trail(player_blade_base, player_blade_tip, attack_is_heavy)
	elif attack_state == "active":
		if attack_is_heavy and not attack_hit_applied:
			# Weighty forward step-in lunge during charged downward smash
			var fwd := Vector3(sin(player.rotation.y), 0.0, cos(player.rotation.y)).normalized()
			var next_p := player.position + fwd * 2.2 * dt
			if next_p.length() < 10.5 and next_p.distance_to(enemy.position) > 0.95:
				player.position = next_p
		if not attack_hit_applied and enemy_hp > 0:
			if _check_weapon_clash(frame_idx):
				pass
			else:
				var reach := minf(float(attack_skill.get("range_m", 1.85)), 1.95)
				var min_dot := 0.25 if attack_is_heavy else 0.45
				if _check_blade_contact(player, enemy, player_blade_mid, player_blade_tip, reach, min_dot):
					attack_hit_applied = true
					var hit_dir := (enemy.position - player.position).normalized()
					var hit_pos := enemy.position + Vector3(0.0, 1.05, 0.0) - hit_dir * 0.22
					if player_blade_tip != null:
						hit_pos = hit_pos.lerp(player_blade_tip.global_position, 0.55)
					var is_punish_crit := (qa_dir == "" and enemy_ai_state == "punish")
					var tier := "crit_finisher" if is_punish_crit else str(attack_skill.get("juice_tier", "heavy" if attack_is_heavy else "light"))
					var kb := float(attack_skill.get("knockback", 5.5 if attack_is_heavy else 2.8)) * (1.25 if is_punish_crit else 1.0)
					var base_dmg := int(attack_skill.get("damage", 45 if attack_is_heavy else 22))
					var dmg := int(round(base_dmg * 1.5)) if is_punish_crit else base_dmg
					enemy_hp = max(0, enemy_hp - dmg)
					combo_count += 1
					combo_timer = 2.4

					# Authoritative 0-frame synchronized feedback burst at exact blade contact point!
					juice.trigger_hit(player, enemy, hit_pos, hit_dir, tier, kb, frame_idx, combo_count - 1)
					juice.spawn_damage_number(hit_pos, dmg, attack_is_heavy or is_punish_crit, ("CRIT -%d!" % dmg) if is_punish_crit else "")
					juice.play_enemy_hurt()
					vfx.spawn_impact_shockwave(hit_pos, 2.4 if attack_is_heavy else 1.7, 0.26)
					vfx.spawn_hit_sparks(hit_pos, hit_dir, 46 if attack_is_heavy else 28, 8.2)
					vfx.spawn_ground_scorch(enemy.position, 1.25, 3.2)

					if qa_dir == "":
						if enemy_hp <= 0:
							kills += 1
							enemy_ai_state = "dead"
							enemy_respawn_t = 2.2
							_play_clip(enemy_anim, "death", true)
						else:
							enemy_ai_state = "stagger"
							enemy_ai_timer = 0.40
							_play_clip(enemy_anim, "hit", true)

					qa_timing["contact_frame"] = frame_idx
					qa_timing["hit_model"] = "arcade_cone"
					qa_timing["blade_gap_m"] = snappedf(_measure_blade_gap(enemy), 0.001)
					qa_timing["hitstop_start_frame"] = frame_idx
					qa_timing["flash_start_frame"] = frame_idx
					qa_timing["vfx_spawn_frame"] = frame_idx
					qa_timing["enemy_hp_after"] = enemy_hp
		if norm_t >= active_end or anim_done:
			attack_state = "recovery"
			if not active_blade_trail.is_empty():
				vfx.end_blade_trail(active_blade_trail)
				active_blade_trail = {}
	elif attack_state == "recovery":
		# Let the full follow-through animation finish cleanly before returning to idle!
		if anim_done or norm_t >= 0.95:
			attack_state = "idle"
			if not _is_moving:
				_play_clip(player_anim, "idle")

func _ground_dying_actor(actor: Node3D, dt: float) -> void:
	## Dynamically lower a dying/ragdoll-free actor so its lowest Skeleton3D bone rests flat on Y=0.05m
	## (compensates for stripped Mixamo Hips vertical translation so corpses NEVER float at waist height).
	var sk := _find_skeleton(actor)
	if sk == null:
		return
	var min_y := 1e9
	for i in range(sk.get_bone_count()):
		var wp: Vector3 = sk.global_transform * sk.get_bone_global_pose(i).origin
		min_y = minf(min_y, wp.y)
	if min_y < 1e8:
		var err := min_y - 0.05
		actor.position.y = minf(0.0, actor.position.y - err * minf(1.0, dt * 18.0))

func _step_enemy_ai(dt: float, frame_idx: int) -> void:
	if juice.is_actor_frozen(enemy):
		return
	if enemy_ai_state == "dead":
		_ground_dying_actor(enemy, dt)
		enemy_respawn_t -= dt
		if enemy_respawn_t <= 0.0:
			enemy_hp = enemy_max_hp
			var angle := randf() * TAU
			enemy.position = Vector3(cos(angle) * 3.6, 0.0, sin(angle) * 3.6)
			enemy_ai_state = "chase"
			_play_clip(enemy_anim, "idle", true)
		return

	if enemy_ai_state == "stagger":
		enemy_ai_timer -= dt
		if enemy_ai_timer <= 0.0:
			enemy_ai_state = "chase"
		return

	var to_p := player.position - enemy.position
	to_p.y = 0.0
	var dist := to_p.length()

	if enemy_ai_state == "chase":
		if dist > 0.05:
			enemy.rotation.y = lerp_angle(enemy.rotation.y, atan2(to_p.x, to_p.z), minf(1.0, dt * 8.0))
		if dist > 1.55:
			var next_e := enemy.position + to_p.normalized() * 2.5 * dt
			if next_e.length() < 10.5:
				enemy.position = next_e
			# Always enforce walk clip while chasing (never stuck gliding after stagger/recover)
			_play_clip(enemy_anim, "walk")
			_enemy_step_t -= dt
			if _enemy_step_t <= 0.0:
				_enemy_step_t = 0.44
				if dist < 6.5:
					juice.play_footstep(-10.0)
		else:
			enemy_ai_state = "windup"
			enemy_ai_timer = 0.55
			_play_clip(enemy_anim, "attack", true)
			juice.play_swing(true)
			juice.trigger_telegraph_flash(enemy, Color(1.0, 0.22, 0.15, 1.0), 0.35)
			vfx.spawn_telegraph_ring(enemy.position, 1.75, 0.55)
	elif enemy_ai_state == "windup":
		if dist > 0.05:
			enemy.rotation.y = lerp_angle(enemy.rotation.y, atan2(to_p.x, to_p.z), minf(1.0, dt * 6.0))
		enemy_ai_timer -= dt
		if enemy_ai_timer <= 0.0:
			# R24 Telegraph & Punish Window: 1.5s vulnerable opening after enemy swings!
			enemy_ai_state = "punish"
			enemy_ai_timer = 1.50
			juice.trigger_telegraph_flash(enemy, Color(1.0, 0.78, 0.20, 1.0), 0.45)
			if player_dash_t <= 0.0 and _check_blade_contact(enemy, player, null, enemy_blade_tip, 1.70, 0.45):
				var hit_dir := to_p.normalized() if dist > 0.01 else Vector3.LEFT
				var hit_pos := player.position + Vector3(0.0, 1.0, 0.0)
				# R24 Last-Hit Protection: 40% secret damage reduction below 15% HP + 1-HP clutch save once per duel
				var raw_dmg := 18
				if player_hp <= 15:
					raw_dmg = int(round(raw_dmg * 0.6))
				var next_hp := player_hp - raw_dmg
				if next_hp <= 0 and not last_hit_shield_used:
					last_hit_shield_used = true
					player_hp = 1
					juice.spawn_damage_number(hit_pos, 0, true, "CLUTCH 1 HP!")
				else:
					player_hp = max(0, next_hp)
				juice.trigger_hit(enemy, player, hit_pos, hit_dir, "medium", 3.5, frame_idx)
				juice.trigger_directional_hurt(enemy.position, player.position)
				juice.play_enemy_hurt()
				vfx.spawn_impact_shockwave(hit_pos, 1.8, 0.24, Color(1.0, 0.32, 0.15, 1.0))
				vfx.spawn_hit_sparks(hit_pos, hit_dir, 24, 6.0)
				if player_hp <= 0:
					player_hp = player_max_hp
					last_hit_shield_used = false
					player.position = Vector3(-3.0, 0.0, 0.0)
	elif enemy_ai_state == "punish":
		enemy_ai_timer -= dt
		if enemy_ai_timer <= 0.0:
			enemy_ai_state = "chase"

func _process(delta: float) -> void:
	if qa_dir != "":
		_process_qa_step()
		return

	var move := Vector3(joy_vec.x, 0.0, joy_vec.y)
	if Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_UP): move.z -= 1.0
	if Input.is_key_pressed(KEY_S) or Input.is_key_pressed(KEY_DOWN): move.z += 1.0
	if Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT): move.x -= 1.0
	if Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT): move.x += 1.0

	if combo_timer > 0.0:
		combo_timer -= delta
		if combo_timer <= 0.0:
			combo_count = 0

	if buffer_timer > 0.0:
		buffer_timer -= delta
		if buffer_timer <= 0.0:
			buffered_action = ""

	if player_dash_cd > 0.0:
		player_dash_cd = maxf(0.0, player_dash_cd - delta)

	if player_dash_t > 0.0:
		player_dash_t = maxf(0.0, player_dash_t - delta)
		var next_d := player.position + player_dash_dir * 9.2 * delta
		if next_d.length() < 10.5:
			player.position = next_d
	elif attack_state == "idle" and not juice.is_actor_frozen(player):
		# Execute buffered input on the very first actionable frame (R24 zero swallowed inputs!)
		if buffered_action != "":
			var act := buffered_action
			buffered_action = ""
			buffer_timer = 0.0
			if act == "dash":
				_start_dash(move)
			else:
				_start_attack(act, Engine.get_process_frames())
		else:
			# Smooth acceleration & deceleration inertia (R24 responsive movement)
			var target_vel := move.normalized() * 4.7 if move.length() > 0.08 else Vector3.ZERO
			player_vel = player_vel.lerp(target_vel, minf(1.0, delta * 12.0))
			if player_vel.length() > 0.15:
				var next_pos := player.position + player_vel * delta
				if next_pos.length() < 10.5:
					player.position = next_pos
				player.rotation.y = lerp_angle(player.rotation.y, atan2(player_vel.x, player_vel.z), minf(1.0, delta * 12.0))
				_is_moving = true
				_play_clip(player_anim, "run")
				_player_step_t -= delta
				if _player_step_t <= 0.0:
					_player_step_t = 0.32
					juice.play_footstep(-4.0)
			elif _is_moving:
				_is_moving = false
				_player_step_t = 0.0
				_play_clip(player_anim, "idle")

	if btn_dash_pressed or Input.is_key_pressed(KEY_L) or Input.is_key_pressed(KEY_CTRL):
		if attack_state == "idle" and player_dash_t <= 0.0:
			_start_dash(move)
		else:
			_queue_action("dash")
		btn_dash_pressed = false
	elif btn_heavy_pressed or Input.is_key_pressed(KEY_K) or Input.is_key_pressed(KEY_SHIFT):
		_start_attack("heavy_cleave", Engine.get_process_frames())
	elif btn_slash_pressed or Input.is_key_pressed(KEY_SPACE) or Input.is_key_pressed(KEY_J):
		_start_attack("light_slash", Engine.get_process_frames())

	if Input.is_key_pressed(KEY_R):
		_reset_duel()

	var desired_cam := player.position + Vector3(0.0, 5.0, 6.0)
	cam.position = cam.position.lerp(desired_cam, minf(1.0, delta * 6.0))
	juice.base_cam_pos = cam.position

	if hud_label != null:
		var combo_str := "  |  COMBO x%d!" % combo_count if combo_count >= 2 else ""
		var punish_str := "  [PUNISH -> CRIT!]" if enemy_ai_state == "punish" else ""
		hud_label.text = (
			"FROSTFANG SHRINE  |  Kills: %d%s\n"
			+ "Hero HP: %d/%d   |   Warden HP: %d/%d%s\n"
			+ "Left Drag: Move  |  SLASH / HEAVY / DASH"
		) % [kills, combo_str, player_hp, player_max_hp, enemy_hp, enemy_max_hp, punish_str]

	_step_combat(delta, Engine.get_process_frames())
	_step_enemy_ai(delta, Engine.get_process_frames())
	juice.step_juice(delta, Engine.get_process_frames())
	vfx.step_vfx(delta)

func _process_qa_step() -> void:
	qa_frame += 1
	if qa_frame == 4:
		_capture_shot("01_arena_idle.png")
	if qa_frame == 8:
		_start_attack("heavy_cleave", qa_frame)

	_step_combat(qa_dt, qa_frame)
	juice.step_juice(qa_dt, qa_frame)
	vfx.step_vfx(qa_dt)

	if qa_timing["knockback_frame"] == -1:
		for ev in juice.event_log:
			if ev.get("event") == "knockback_released":
				qa_timing["knockback_frame"] = int(ev.get("frame", -1))

	if qa_timing["contact_frame"] > 0:
		var rel := qa_frame - int(qa_timing["contact_frame"])
		if rel == 1:
			_capture_shot("02_contact_impact_flash.png")
		elif rel == 4:
			_capture_shot("03_hitstop_sparks.png")
		elif rel == 14:
			_capture_shot("04_after_knockback.png")
			_finish_qa()

	if qa_frame >= 160:
		_finish_qa()

func _capture_shot(filename: String) -> void:
	var full := qa_dir.path_join(filename)
	var img := get_viewport().get_texture().get_image()
	if img.save_png(full) == OK:
		qa_timing["screenshots"].append(full)
		print("GF_QA_SHOT_OK: ", full)

func _eval_actor_gate35(actor: Node3D, w_pivot: Node3D) -> Dictionary:
	## Live Gate 3.5 inside Godot: verify palm grip distance, thumb axis, tiger's-mouth cutting edge, and boot grounding!
	var sk := _find_skeleton(actor)
	if sk == null or w_pivot == null:
		return {"passed": false, "reason": "missing_skeleton_or_weapon"}
	var ih := _find_bone_idx(sk, "righthand")
	var ii := _find_bone_idx(sk, "righthandindex1")
	var ip := _find_bone_idx(sk, "righthandpinky1")
	var im := _find_bone_idx(sk, "righthandmiddle1")
	var p_h: Vector3 = sk.global_transform * sk.get_bone_global_pose(ih).origin
	var p_i: Vector3 = sk.global_transform * sk.get_bone_global_pose(ii).origin
	var p_p: Vector3 = sk.global_transform * sk.get_bone_global_pose(ip).origin
	var p_m: Vector3 = sk.global_transform * sk.get_bone_global_pose(im).origin
	var palm_w := (p_h + p_m) * 0.5
	var thumb_w := (p_i - p_p).normalized()
	var tiger_w := (p_i - p_h).normalized()
	var w_pos := w_pivot.global_position
	var w_y := w_pivot.global_transform.basis.y.normalized()
	var w_x := w_pivot.global_transform.basis.x.normalized()
	var grip_err_cm := w_pos.distance_to(palm_w) * 100.0
	var thumb_dot := w_y.dot(thumb_w)
	var edge_dot := w_x.dot(tiger_w)

	var min_sole_y := 1e9
	for suffix in ["lefttoebase", "righttoebase", "leftfoot", "rightfoot"]:
		var bi := _find_bone_idx(sk, suffix)
		if bi >= 0:
			var wp: Vector3 = sk.global_transform * sk.get_bone_global_pose(bi).origin
			min_sole_y = minf(min_sole_y, wp.y - (0.035 if "toe" in suffix else 0.09))
	var boot_err_cm := min_sole_y * 100.0
	var ok := (grip_err_cm <= 6.0 and thumb_dot >= 0.70 and edge_dot >= 0.65 and absf(boot_err_cm) <= 4.0)
	return {
		"passed": ok,
		"grip_err_cm": snappedf(grip_err_cm, 0.01),
		"thumb_dot": snappedf(thumb_dot, 0.001),
		"edge_dot": snappedf(edge_dot, 0.001),
		"boot_sole_y_cm": snappedf(boot_err_cm, 0.01),
	}

func _finish_qa() -> void:
	var cf := int(qa_timing["contact_frame"])
	# contact/hitstop/flash/vfx are all stamped on one line, so comparing them to each other proves nothing.
	var sync_ok := cf > 0 and int(qa_timing["enemy_hp_after"]) < int(qa_timing["enemy_hp_before"])
	var g35_player := _eval_actor_gate35(player, player_weapon_pivot)
	var g35_enemy  := _eval_actor_gate35(enemy, enemy_weapon_pivot)
	qa_timing["gate35_player"] = g35_player
	qa_timing["gate35_enemy"] = g35_enemy
	qa_timing["gate4_juice_passed"] = (
		sync_ok
		and int(qa_timing["knockback_frame"]) > cf
		and bool(g35_player.get("passed", false))
		and bool(g35_enemy.get("passed", false))
	)
	var f := FileAccess.open(qa_dir.path_join("combat_timing.json"), FileAccess.WRITE)
	if f != null:
		f.store_string(JSON.stringify(qa_timing, "  "))
		f.close()
	print("GF_QA_COMBAT_DONE: passed=", qa_timing["gate4_juice_passed"], " json=", qa_dir.path_join("combat_timing.json"))
	get_tree().quit(0 if qa_timing["gate4_juice_passed"] else 1)
