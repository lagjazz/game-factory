"""Checks and packs the game.json of a first-person 3D shooter ("kind": "fps"). Runtime: kits/web/fps/."""
from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

from factory.asset_lib import resolve as resolve_ref

SOUNDS: dict[str, str] = {
    "rifle": "war_rifle",
    "shotgun": "war_shotgun",
    "rocket": "missile_launch",
    "boom": "war_boom",
    "mg": "war_mg",
    "enemy": "war_carbine",
    "reload_out": "war_mag_out",
    "reload_in": "war_mag_in",
    "cock": "war_cock",
    "dry": "war_dry",
    "shell": "shell_clink",
    "slide": "slide_whoosh",
    "footstep": "footstep_stone",
    "melee": "punch",
    "hit": "war_flesh",
    "crit": "war_metal",
    "concrete": "war_concrete",
    "whiz": "war_whiz",
    "hurt": "gore_hit",
    "pain": "war_pain",
    "death": "war_death",
    "shout": "war_shout",
    "armor_break": "armor_break",
    "armor_charge": "armor_recharge",
    "pickup": "war_pickup",
    "style": "style_up",
    "overdrive": "overdrive_on",
    "boss": "boss_braam",
    "alarm": "alarm_horn",
    "rain": "rain_harbor",
    "click": "ui_click",
    "deny": "ui_deny",
    "win": "perfect_sting",
    "lose": "leak_downer",
}

REQUIRED_WEAPONS = ("rifle", "shotgun", "rocket")
WEAPON_STATS = ("damage", "rpm", "mag")
PLAYER_KEYS = ("hp", "armorMax", "armorRegen", "armorDelay", "damageMult")  # what kits/web/fps/main.js reads
ENEMY_TYPES = ("wolf_merc", "boar_merc", "white_robot", "robot_dog", "exo_boss")  # ENEMY_DEFS in kits/web/fps/entities.js


class FpsSpecError(ValueError):
    """game.json for an FPS game is missing a required field or has an invalid value."""


def _positive(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0


def _validate_weapons(weapons: Any) -> None:
    if not isinstance(weapons, dict):
        raise FpsSpecError("weapons must be an object")
    for wk in REQUIRED_WEAPONS:
        if not isinstance(weapons.get(wk), dict):
            raise FpsSpecError(f"weapons missing required key: {wk}")
        for stat in WEAPON_STATS:
            if not _positive(weapons[wk].get(stat)):
                raise FpsSpecError(f"weapons.{wk}.{stat} must be a number > 0")


def _validate_waves(waves: Any) -> None:
    if not isinstance(waves, list) or len(waves) < 1:
        raise FpsSpecError("waves must be a non-empty list")
    for i, wave in enumerate(waves, 1):
        for group in wave.get("enemies") or []:
            if group.get("type") not in ENEMY_TYPES:
                raise FpsSpecError(f"waves[{i}]: unknown enemy type {group.get('type')!r}; use one of {', '.join(ENEMY_TYPES)}")
            if not isinstance(group.get("count"), int) or group["count"] < 1:
                raise FpsSpecError(f"waves[{i}].{group['type']}: count must be a whole number >= 1")


def _validate_player(player: Any) -> None:
    if not isinstance(player, dict):
        raise FpsSpecError("player must be an object")
    unknown = sorted(set(player) - set(PLAYER_KEYS))
    if unknown:
        raise FpsSpecError(f"player: unknown key(s) {', '.join(unknown)}; the game reads {', '.join(PLAYER_KEYS)}")
    for key in ("hp", "armorMax", "damageMult"):
        if key in player and not _positive(player[key]):
            raise FpsSpecError(f"player.{key} must be > 0")


def validate(game: dict[str, Any]) -> None:
    if game.get("kind") != "fps":
        raise FpsSpecError("kind must be 'fps'")
    if not isinstance(game.get("title"), str) or not game["title"].strip():
        raise FpsSpecError("title must be a non-empty string")
    _validate_weapons(game.get("weapons"))
    _validate_waves(game.get("waves"))
    _validate_player(game.get("player", {}))


def _source(ref: str, project: Path) -> Path:
    if str(ref).startswith("lib:"):
        return resolve_ref(ref)
    return Path(ref) if Path(ref).is_absolute() else project / ref


def _copy_stamped(src: Path, dst: Path) -> None:
    """Copy unless dst already came from this exact file (path + mtime + size), so swapping a slot to an older file still copies."""
    stamp = dst.with_name(f".{dst.stem}.src")
    st = src.stat()
    want = f"{src.resolve()}:{st.st_mtime_ns}:{st.st_size}"
    if dst.exists() and stamp.exists() and stamp.read_text(encoding="utf-8") == want:
        return
    shutil.copy2(src, dst)
    stamp.write_text(want, encoding="utf-8")


def _pack_files(table: dict[str, Any], project: Path, out: Path, label: str) -> dict[str, str]:
    out.mkdir(parents=True, exist_ok=True)
    packed: dict[str, str] = {}
    for key, ref in table.items():
        if not ref:
            continue
        src = _source(ref, project)
        if not src.is_file():
            raise FpsSpecError(f"{label}.{key}: missing file {ref} ({src})")
        dst = out / f"{key}{src.suffix.lower()}"
        _copy_stamped(src, dst)
        packed[key] = f"./assets/{out.name}/{dst.name}"
    return packed


def pack_fps_assets(game: dict[str, Any], project: Path, assets_dir: Path) -> dict[str, Any]:
    """Copy lib: GLBs, UI art (loadingBg, favicon), BGM tracks and texture sets into project/public/assets."""
    ui = {k: v for k, v in (game.get("ui") or {}).items() if k in ("loadingBg", "favicon")}
    packed_models = _pack_files(game.get("models") or {}, project, assets_dir / "models", "models")
    packed_ui = _pack_files(ui, project, assets_dir / "ui", "ui")
    packed_music = _pack_files(game.get("music") or {}, project, assets_dir / "music", "music")

    packed_textures: dict[str, dict[str, str]] = {}
    tex_out = assets_dir / "textures"
    for key, ref in (game.get("textures") or {}).items():
        if not ref:
            continue
        src_dir = _source(ref, project)
        if not src_dir.is_dir():
            raise FpsSpecError(f"textures.{key}: missing folder {ref} ({src_dir})")
        dst_dir = tex_out / key
        dst_dir.mkdir(parents=True, exist_ok=True)
        maps: dict[str, str] = {}
        for f in sorted(src_dir.iterdir()):
            if f.is_file() and f.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"):
                dst = dst_dir / f.name
                _copy_stamped(f, dst)
                maps[f.stem] = f"./assets/textures/{key}/{f.name}"
        if maps:
            packed_textures[key] = maps

    return {"models": packed_models, "ui": packed_ui, "music": packed_music, "textures": packed_textures}
