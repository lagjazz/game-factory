class_name AINpcClient
extends Node

## Hybrid Deterministic + Local GPU1 Strata LLM NPC Dialogue Client.
## - Async non-blocking HTTPRequest to http://127.0.0.1:8000/v1/chat/completions
## - Strict JSON schema validation + deterministic allowed_intents gate
## - Automatic 2.5s timeout fallback to pre-authored lines (never freezes gameplay!)

signal dialogue_ready(npc_id: String, result: Dictionary)

const STRATA_URL := "http://127.0.0.1:8000/v1/chat/completions"
const STRATA_MODEL := "qwen3.8-flash-next-iq3_s"

var _http: HTTPRequest = null
var _npc_defs: Dictionary = {}
var _pending_npc_id: String = ""

func _ready() -> void:
	_http = HTTPRequest.new()
	_http.timeout = 2.5
	add_child(_http)
	_http.request_completed.connect(_on_request_completed)
	_load_npcs()

func _load_npcs() -> void:
	var path := "res://data/npcs.json"
	if FileAccess.file_exists(path):
		var parsed = JSON.parse_string(FileAccess.get_file_as_string(path))
		if typeof(parsed) == TYPE_DICTIONARY:
			_npc_defs = parsed.get("npcs", {})

func ask_npc(npc_id: String, player_text: String, world_state: Dictionary) -> void:
	if not _npc_defs.has(npc_id):
		dialogue_ready.emit(npc_id, {"intent": "answer", "dialogue_text": "...", "emotion": "neutral", "source": "missing_def"})
		return
	_pending_npc_id = npc_id
	var npc: Dictionary = _npc_defs[npc_id]
	var prompt := (
		"You are NPC %s. Persona: %s\nWorld facts: %s\nAllowed intents: %s\n"
		+ "Player says: %s\nReply ONLY with valid JSON: "
		+ "{\"intent\":\"...\",\"dialogue_text\":\"<=120 chars\",\"emotion\":\"neutral|cautious|urgent\",\"suggested_action\":\"none\"}"
	) % [
		str(npc.get("name", npc_id)),
		str(npc.get("persona", "")),
		JSON.stringify(world_state),
		JSON.stringify(npc.get("allowed_intents", ["answer"])),
		player_text
	]

	var body := JSON.stringify({
		"model": STRATA_MODEL,
		"temperature": 0.3,
		"max_tokens": 256,
		"response_format": {"type": "json_object"},
		"messages": [{"role": "user", "content": prompt}]
	})
	var err := _http.request(STRATA_URL, ["Content-Type: application/json"], HTTPClient.METHOD_POST, body)
	if err != OK:
		_emit_fallback(npc_id, "http_request_error")

func _on_request_completed(result: int, response_code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
	var npc_id := _pending_npc_id
	if result != HTTPRequest.RESULT_SUCCESS or response_code != 200:
		_emit_fallback(npc_id, "timeout_or_offline")
		return
	var resp = JSON.parse_string(body.get_string_from_utf8())
	if typeof(resp) != TYPE_DICTIONARY or not resp.has("choices"):
		_emit_fallback(npc_id, "bad_envelope")
		return
	var raw_text: String = str(resp["choices"][0]["message"]["content"]).strip_edges()
	var parsed = JSON.parse_string(raw_text)
	if typeof(parsed) != TYPE_DICTIONARY:
		_emit_fallback(npc_id, "invalid_json")
		return

	# Deterministic Rule Gate: clamp intent & forbid unauthorized state mutations
	var npc: Dictionary = _npc_defs.get(npc_id, {})
	var allowed: Array = npc.get("allowed_intents", ["answer"])
	var intent: String = str(parsed.get("intent", "answer"))
	if not allowed.has(intent):
		intent = str(allowed[0])
	var text: String = str(parsed.get("dialogue_text", "")).substr(0, 160)
	if text.is_empty():
		_emit_fallback(npc_id, "empty_text")
		return

	dialogue_ready.emit(npc_id, {
		"intent": intent,
		"dialogue_text": text,
		"emotion": str(parsed.get("emotion", "neutral")),
		"suggested_action": "none",
		"source": "local_strata_llm"
	})

func _emit_fallback(npc_id: String, reason: String) -> void:
	var npc: Dictionary = _npc_defs.get(npc_id, {})
	var lines: Array = npc.get("fallback_lines", ["Hold, traveler."])
	var line: String = str(lines[0]) if lines.size() > 0 else "Hold, traveler."
	dialogue_ready.emit(npc_id, {
		"intent": "warn",
		"dialogue_text": line,
		"emotion": "cautious",
		"suggested_action": "none",
		"source": "fallback:" + reason
	})
