extends Node2D

## Godot 4.7 2D Action Starter Kit + Stopped-Clock Gate 4-2D Combat Juice Probe.
## Data-driven via res://data/stage2d.json so modest local LLMs never write boilerplate.

var cfg: Dictionary = {}
var cam: Camera2D
var player_pos: Vector2 = Vector2(460, 480)
var enemy_pos: Vector2 = Vector2(640, 480)
var enemy_hp: int = 100

var hitstop_rem: float = 0.0
var flash_rem: float = 0.0
var slash_rem: float = 0.0
var trauma: float = 0.0
var pending_kb: float = 0.0
var sparks: Array[Dictionary] = []

var qa_dir: String = ""
var qa_frame: int = 0
var qa_timing: Dictionary = {
	"contact_frame": -1,
	"hitstop_start_frame": -1,
	"flash_start_frame": -1,
	"knockback_frame": -1,
	"enemy_hp_after": 100,
	"gate4_2d_passed": false
}

func _ready() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("qa_2d="):
			qa_dir = arg.substr(6)
	if FileAccess.file_exists("res://data/stage2d.json"):
		var p = JSON.parse_string(FileAccess.get_file_as_string("res://data/stage2d.json"))
		if typeof(p) == TYPE_DICTIONARY:
			cfg = p
	var ps: Array = cfg.get("player_spawn", [460, 480])
	var es: Array = cfg.get("enemy_spawn", [640, 480])
	player_pos = Vector2(float(ps[0]), float(ps[1]))
	enemy_pos = Vector2(float(es[0]), float(es[1]))

	cam = Camera2D.new()
	cam.position = Vector2(640, 360)
	add_child(cam)
	cam.make_current()

func _trigger_hit(frame_idx: int) -> void:
	enemy_hp = max(0, enemy_hp - int(cfg.get("attack_damage", 35)))
	hitstop_rem = float(cfg.get("hitstop_s", 0.09))
	flash_rem = 0.09
	slash_rem = 0.18
	trauma = 0.65
	pending_kb = float(cfg.get("knockback_px", 95.0))
	qa_timing["contact_frame"] = frame_idx
	qa_timing["hitstop_start_frame"] = frame_idx
	qa_timing["flash_start_frame"] = frame_idx
	qa_timing["enemy_hp_after"] = enemy_hp
	for i in range(26):
		sparks.append({
			"pos": enemy_pos + Vector2(randf_range(-12, 12), randf_range(-36, -8)),
			"vel": Vector2(randf_range(120, 460), randf_range(-320, -40)),
			"age": 0.0,
			"life": randf_range(0.22, 0.45)
		})

func _step_sim(dt: float, frame_idx: int) -> void:
	if hitstop_rem > 0.0:
		hitstop_rem -= dt
		if hitstop_rem <= 0.0 and pending_kb > 0.0:
			enemy_pos.x += pending_kb
			pending_kb = 0.0
			qa_timing["knockback_frame"] = frame_idx
	flash_rem = maxf(0.0, flash_rem - dt)
	slash_rem = maxf(0.0, slash_rem - dt)
	trauma = maxf(0.0, trauma - dt * 3.0)
	cam.offset = Vector2(sin(frame_idx * 1.9) * 14.0 * trauma * trauma, cos(frame_idx * 2.3) * 8.0 * trauma * trauma)

	for i in range(sparks.size() - 1, -1, -1):
		var s := sparks[i]
		s["age"] += dt
		if s["age"] >= s["life"]:
			sparks.remove_at(i)
		else:
			s["vel"].y += 980.0 * dt
			s["pos"] += s["vel"] * dt
	queue_redraw()

func _process(delta: float) -> void:
	if qa_dir != "":
		qa_frame += 1
		if qa_frame == 10:
			_trigger_hit(qa_frame)
		_step_sim(1.0 / 60.0, qa_frame)
		if qa_frame == 11:
			_save_shot("01_2d_contact_flash.png")
		elif qa_frame == 22:
			_save_shot("02_2d_after_knockback.png")
			var cf := int(qa_timing["contact_frame"])
			qa_timing["gate4_2d_passed"] = (
				cf == 10
				and cf == int(qa_timing["hitstop_start_frame"])
				and cf == int(qa_timing["flash_start_frame"])
				and int(qa_timing["knockback_frame"]) > cf
				and int(qa_timing["enemy_hp_after"]) < 100
			)
			var f := FileAccess.open(qa_dir.path_join("combat_2d_timing.json"), FileAccess.WRITE)
			if f != null:
				f.store_string(JSON.stringify(qa_timing, "  "))
				f.close()
			print("GF_2D_QA_DONE: passed=", qa_timing["gate4_2d_passed"])
			get_tree().quit(0 if qa_timing["gate4_2d_passed"] else 5)
		return

	if Input.is_key_pressed(KEY_A): player_pos.x -= 280.0 * delta
	if Input.is_key_pressed(KEY_D): player_pos.x += 280.0 * delta
	if Input.is_key_pressed(KEY_SPACE) and slash_rem <= 0.0:
		_trigger_hit(Engine.get_process_frames())
	_step_sim(delta, Engine.get_process_frames())

func _save_shot(name: String) -> void:
	var p := qa_dir.path_join(name)
	get_viewport().get_texture().get_image().save_png(p)
	print("GF_2D_SHOT_OK: ", p)

func _draw() -> void:
	draw_rect(Rect2(0, 0, 1280, 720), Color(str(cfg.get("bg_color", "#161822"))))
	draw_rect(Rect2(0, 520, 1280, 200), Color(str(cfg.get("floor_color", "#3d332a"))))
	# Player silhouette
	draw_rect(Rect2(player_pos.x - 24, player_pos.y - 72, 48, 112), Color(0.28, 0.62, 0.42))
	draw_circle(Vector2(player_pos.x, player_pos.y - 88), 18, Color(0.85, 0.22, 0.18))
	# Enemy silhouette (with hit-flash & hit-jitter)
	var jitter := sin(qa_frame * 2.5) * 6.0 if hitstop_rem > 0.0 else 0.0
	var ec := Color(1.0, 0.94, 0.78) if flash_rem > 0.0 else Color(0.58, 0.24, 0.26)
	draw_rect(Rect2(enemy_pos.x - 26 + jitter, enemy_pos.y - 76, 52, 116), ec)
	# Additive-style golden slash crescent
	if slash_rem > 0.0:
		draw_arc(player_pos + Vector2(60, -35), 115.0, -1.1, 0.9, 24, Color(1.0, 0.82, 0.32, 0.92), 18.0)
	# Blackbody cooling sparks
	for s in sparks:
		var u := clampf(s["age"] / s["life"], 0.0, 1.0)
		var sc := Color(1.0, 0.95, 0.7).lerp(Color(1.0, 0.32, 0.08, 0.0), u)
		draw_circle(s["pos"], 5.0 * (1.0 - u * 0.6), sc)
