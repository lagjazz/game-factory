"""One character spec -> everything a browser game needs: sprite sheets (2D, 2.5D), a GLB (3D), and blade tracks (all).

Sprites are renders of the 3D model, not generated pictures: every frame is the same person, and the sword in the
picture is exactly where the hit test says it is.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path
from typing import Any

from PIL import Image

from factory import asset_lib
from factory.config import PATHS
from factory.workers import timing
from factory.workers.blender_worker import _run_blender_script
from factory.workers import strikes

_BLENDER = Path(__file__).with_name("char_blender.py")
MAX_SHEET = 4096
NEEDED = ("idle", "run", "hurt", "death", "dodge")
NEEDED_GUN = ("idle", "run", "hurt", "death")  # a soldier: no dodge or sword swing is asked for
NEEDED_FIST = ("idle", "run", "hurt", "death")  # a bare-handed fighter: its own kind asks for its moves
HOLDS = ("blade", "gun", "fist")
STRIKING = tuple(strikes.LIMBS)
SPRITE_PRESETS: dict[str, dict[str, Any]] = {
    "2d": {"directions": 1, "elevation": 4, "cell": 608, "span": 4.6, "fps": 20, "normals": False},
    "2.5d": {"directions": 8, "elevation": 32, "cell": 288, "span": 4.6, "fps": 14, "normals": True},
}


class CharSpecError(ValueError):
    """The spec is wrong; the message says which key to change."""


def _find_fbx(name: str) -> str:
    p = Path(name)
    if not p.is_absolute():
        hits = sorted(PATHS.mixamo_raw_dir.rglob(p.name))
        if not hits:
            raise CharSpecError(f"no motion called {name!r} under {PATHS.mixamo_raw_dir}")
        p = hits[0]
    if not p.exists():
        raise CharSpecError(f"no such file: {p}")
    return str(p)


def build_job(spec: dict[str, Any], out: Path) -> dict[str, Any]:
    """Check the spec and fill in defaults. Raises CharSpecError. Files may be lib: references (gf assets)."""
    try:
        spec = asset_lib.expand(spec)
    except asset_lib.AssetLibError as exc:
        raise CharSpecError(str(exc)) from exc
    name = str(spec.get("name", ""))
    if not name.isidentifier():
        raise CharSpecError("name must be letters, digits and _")
    if not Path(spec.get("model", "")).is_file():
        raise CharSpecError(f"model: no such file: {spec.get('model')!r}")
    weapon = spec.get("weapon")
    if weapon and not Path(weapon.get("model", "")).is_file():
        raise CharSpecError(f"weapon.model: no such file: {weapon.get('model')!r}")
    clips = []
    for clip_name, value in spec.get("clips", {}).items():
        c = {"fbx": value} if isinstance(value, str) else dict(value)
        if "fbx" not in c:
            raise CharSpecError(f"clips.{clip_name} has no fbx")
        loop = c.get("loop", clip_name in ("idle", "walk", "run"))
        if "hits" in c and (not isinstance(c["hits"], int) or c["hits"] < 1 or "split" in c):
            raise CharSpecError(f"clips.{clip_name}.hits must be a whole number from 1, and not with split (one clip, several hits)")
        limb = c.get("limb")
        if limb is not None and not all(k in STRIKING for k in ([limb] if isinstance(limb, str) else limb)):
            raise CharSpecError(f"clips.{clip_name}.limb must be one or a list of: {', '.join(STRIKING)}")
        armed = c.get("armed")
        if armed is not None and not (isinstance(armed, list) and len(armed) == 2 and all(isinstance(v, (int, float)) and abs(v) <= 180 for v in armed)):
            raise CharSpecError(f"clips.{clip_name}.armed: [right, left], the degrees each hand rolls onto the stick it holds")
        if "point" in c and (c["point"] is not True or not armed):
            raise CharSpecError(f"clips.{clip_name}.point: true, for an armed clip: what is held points ahead, as in a thrust")
        if "timing" in c:
            if "hits" in c or "split" in c:
                raise CharSpecError(f"clips.{clip_name}.timing is for one blow: not with hits or split")
            try:
                timing.frames(c["timing"])
            except ValueError as e:
                raise CharSpecError(f"clips.{clip_name}.{e}") from None
        if c.get("elbows", "down") != "down":
            raise CharSpecError(f"clips.{clip_name}.elbows can only be down (a punch's elbows turned under the arm)")
        if "torso" in c:
            _check_torso(clip_name, c)
        if "level" in c and not (c["level"] is True and c.get("flying")):
            raise CharSpecError(f"clips.{clip_name}.level: true, on a flying clip, holds its hips at one height (the game jumps)")
        if "lift" in c and not (isinstance(c["lift"], (int, float)) and 0 < c["lift"] <= 1.5 and c.get("flying")):
            raise CharSpecError(f"clips.{clip_name}.lift: metres (0 to 1.5) to raise a flying clip (\"flying\": true)")
        if "turn" in c and (isinstance(c["turn"], bool) or not isinstance(c["turn"], (int, float))):
            raise CharSpecError(f"clips.{clip_name}.turn: degrees to turn a clip that was captured facing elsewhere")
        if "slam" in c:
            two = c["slam"]
            if c.get("attack") or not (isinstance(two, list) and len(two) == 2 and all(isinstance(v, (int, float)) for v in two) and 0 < two[0] < two[1]):
                raise CharSpecError(f"clips.{clip_name}.slam: [from, to] seconds of the cut clip at which the thrown man lands, on a clip that is no attack")
        flurry = isinstance(c.get("blows"), int) and not isinstance(c["blows"], bool) and 2 <= c["blows"] <= 12
        if "blows" in c and not flurry and (c["blows"] != "front" or not isinstance(c.get("limb"), str)):
            raise CharSpecError(f'clips.{clip_name}.blows: "front" (each pass of a circling limb in front), with one "limb"; '
                                "or 2 to 12, a flurry's quick punches counted apart")
        if c.get("hands", "fist") not in ("fist", "open"):
            raise CharSpecError(f"clips.{clip_name}.hands must be fist or open")
        clips.append({**c, "name": clip_name, "fbx": _find_fbx(c["fbx"]), "loop": loop})
    hold = spec.get("hold", "blade")
    if hold not in HOLDS:
        raise CharSpecError(f"hold must be one of {', '.join(HOLDS)}")
    if hold == "fist" and weapon:
        raise CharSpecError('hold "fist" fights bare-handed: leave out weapon')
    made = {n for c in clips for n in c.get("split", [c["name"]])}
    needed = {"gun": NEEDED_GUN, "fist": NEEDED_FIST}.get(hold, NEEDED)
    missing = [n for n in needed if n not in made]
    if missing:
        raise CharSpecError(f"clips needs: {', '.join(missing)}")
    if hold in ("blade", "fist") and not any(c.get("attack") for c in clips):
        raise CharSpecError('at least one clip needs "attack": true')
    sprites = spec.get("sprites")
    if sprites is not None:
        kind = sprites if isinstance(sprites, str) else sprites.get("preset", "2d")
        if kind not in SPRITE_PRESETS:
            raise CharSpecError(f"sprites must be one of {', '.join(SPRITE_PRESETS)}")
        sprites = {**SPRITE_PRESETS[kind], **(sprites if isinstance(sprites, dict) else {})}
    texture = spec.get("texture", 1024)
    if texture not in TEXTURES:
        raise CharSpecError(f"texture (largest picture, pixels a side) must be one of {', '.join(map(str, TEXTURES))}")
    grip = _find_fbx(spec.get("grip_from", "greatsword_idle_great_sword_idle.fbx"))
    fps = spec.get("fps", 60 if hold == "fist" else 30)
    if fps not in (30, 60):
        raise CharSpecError("fps (poses a second baked) is 30 or 60: 60 for a fighter, whose quick blows last a few frames")
    return {
        "name": name,
        "model": str(spec["model"]),
        "height": float(spec.get("height", 1.8)),
        "faces": int(spec.get("faces", 20000)),
        "texture": texture,
        "weapon": weapon,
        "hold": hold,
        "fps": fps,
        "in_place": bool(spec.get("in_place", hold in ("gun", "fist"))),
        "grip_fbx": grip,
        "clips": clips,
        "sprites": sprites,
        "out": str(out),
        "workers": str(Path(__file__).resolve().parent),  # char_blender.py imports strikes.py from here
    }


def pack_sheet(frames: list[Path], dst: Path, feet_px: tuple[float, float], box: tuple[int, int, int, int]) -> dict[str, Any]:
    """Cropped frames on one sheet, left to right then down."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    cols = max(1, min(len(frames), MAX_SHEET // w))
    rows = -(-len(frames) // cols)
    if rows * h > MAX_SHEET:
        raise CharSpecError(f"{dst.name} would be {rows * h}px tall: lower sprites.cell or sprites.fps")
    sheet = Image.new("RGBA", (cols * w, rows * h))
    for i, f in enumerate(frames):
        sheet.paste(Image.open(f).convert("RGBA").crop(box), ((i % cols) * w, (i // cols) * h))
    sheet.save(dst, quality=88, method=4, exact=True)
    return {"sheet": dst.name, "w": w, "h": h, "cols": cols, "origin": [round(feet_px[0] - x0, 1), round(feet_px[1] - y0, 1)]}


def union_box(frames: list[Path], size: int, pad: int = 2) -> tuple[int, int, int, int]:
    boxes = [b for b in (Image.open(f).convert("RGBA").getchannel("A").point(lambda a: 255 * (a > 8)).getbbox() for f in frames) if b]
    if not boxes:
        raise RuntimeError("every sprite frame is empty")
    lo = [max(0, min(b[k] for b in boxes) - pad) for k in (0, 1)]
    hi = [min(size, max(b[k] for b in boxes) + pad) for k in (2, 3)]
    return lo[0], lo[1], hi[0], hi[1]


def _pack_sprites(job: dict[str, Any], report: dict[str, Any], out: Path) -> dict[str, Any]:
    sp, name = job["sprites"], job["name"]
    feet = (report["feet"][0] * sp["cell"], report["feet"][1] * sp["cell"])
    touching = []
    for clip, row in report["clips"].items():
        n = row.pop("sprite_frames")

        def files(tag: str) -> list[Path]:
            return [out / "frames" / f"{clip}_{d}_{i:02d}_{tag}.png" for d in range(sp["directions"]) for i in range(n)]

        box = union_box(files("c"), sp["cell"])
        if box[0] == 0 or box[1] == 0 or box[2] == sp["cell"]:
            touching.append(clip)
        row["sprite"] = {"frames": n, **pack_sheet(files("c"), out / f"{name}_{clip}.webp", feet, box)}
        if sp["normals"]:
            row["sprite"]["normals"] = pack_sheet(files("n"), out / f"{name}_{clip}_n.webp", feet, box)["sheet"]
    meta = {"directions": sp["directions"], "elevation": sp["elevation"], "px_per_m": round(sp["cell"] / sp["span"], 2)}
    if touching:
        meta["warning"] = f"cut off at the edge, raise sprites.span: {', '.join(touching)}"
    return meta


TEXTURES = (512, 1024, 2048)  # pixels a side a character may keep; 1024 unless its spec says "texture"


def clip_seconds(glb: Path) -> dict[str, float]:
    """How long each animation in a GLB runs."""
    raw = glb.read_bytes()
    if raw[:4] != b"glTF":
        return {}  # not a binary glTF: nothing to measure
    head = json.loads(raw[20 : 20 + int.from_bytes(raw[12:16], "little")])
    return {a["name"]: max(head["accessors"][s["input"]]["max"][0] for s in a["samplers"]) for a in head.get("animations", [])}


def off_speed(glb: Path, clips: dict[str, dict]) -> list[str]:
    """Clips whose poses in the model do not last as long as the game thinks they do (its data's seconds x rate)."""
    real = clip_seconds(glb)
    bad = [f"{k} {real[k]:.2f} s for {c['duration'] * c.get('rate', 1):.2f}" for k, c in clips.items()
           if k in real and c["duration"] > 0.1 and abs(real[k] / (c["duration"] * c.get("rate", 1)) - 1) > 0.05]
    return [f"clips play at the wrong speed (their poses against the game's seconds): {', '.join(bad[:6])}"] if bad else []


def _web_glb(src: Path, dst: Path, texture: int = 1024) -> None:
    cmd = [str(PATHS.gltf_transform_bin), "optimize", str(src), str(dst), "--compress", "meshopt", "--texture-compress", "webp"]
    cmd += ["--texture-size", str(texture), "--simplify", "false", "--join", "false", "--flatten", "false", "--palette", "false", "--instance", "false"]
    run = subprocess.run(cmd, env=PATHS.tool_env(), capture_output=True, text=True, timeout=300)
    if run.returncode != 0 or not dst.exists():
        raise RuntimeError(f"gltf-transform failed:\n{(run.stdout + run.stderr)[-1500:]}")


ARMED_LIMIT = 140  # the same with a stick in the fists: the hand is rolled onto it at the wrist (char_blender grasp)
ELBOW_LIMIT = 90  # degrees an elbow may turn about its own axis; past this the forearm skin wrings like a towel


TORSO_LIMITS = {"twist": 60, "lean": 30}  # degrees: more than this is a different move, not a correction


def _check_torso(clip_name: str, c: dict) -> None:
    """"torso": {"twist": deg about the vertical, "lean": deg toward the fighter's left}, on an attack only."""
    t, where = c["torso"], f"clips.{clip_name}.torso"
    if not c.get("attack"):
        raise CharSpecError(f"{where} is for attacks: it eases in to the blow and back out")
    if not isinstance(t, dict) or not t or set(t) - set(TORSO_LIMITS):
        raise CharSpecError(f"{where} takes twist and/or lean (degrees)")
    for k, v in t.items():
        if not isinstance(v, (int, float)) or isinstance(v, bool) or abs(v) > TORSO_LIMITS[k]:
            raise CharSpecError(f"{where}.{k} must be a number of degrees within ±{TORSO_LIMITS[k]}")


def twisted(elbows: dict[str, float], armed: frozenset[str] = frozenset()) -> str | None:
    """The problem to report for clips whose elbow turns too far about its own axis, or None."""
    bad = {k: v for k, v in elbows.items() if v > (ARMED_LIMIT if k in armed else ELBOW_LIMIT)}
    if not bad:
        return None
    worst = ", ".join(f"{k} {round(v)}°" for k, v in sorted(bad.items(), key=lambda kv: -kv[1]))
    return f"the forearm turns about its own axis past {ELBOW_LIMIT}° (the skin wrings like a towel): {worst}"


def bake_character(spec: dict[str, Any], out_dir: Path) -> dict[str, Any]:
    """Write <name>.json, <name>.glb and, if asked, the sheets. Returns the JSON plus a list of problems."""
    out = out_dir.resolve()
    job = build_job(spec, out)
    out.mkdir(parents=True, exist_ok=True)
    frames = out / "frames"
    shutil.rmtree(frames, ignore_errors=True)
    frames.mkdir()
    job_file = out / "job.json"
    job_file.write_text(json.dumps(job), encoding="utf-8")
    _run_blender_script(_BLENDER.read_text(encoding="utf-8"), [str(job_file)], timeout=5400)
    report = json.loads((out / "bake.json").read_text(encoding="utf-8"))
    name = job["name"]
    elbows = {k: v.pop("elbow") for k, v in report["clips"].items() if "elbow" in v}
    data: dict[str, Any] = {"name": name, "height": job["height"], "glb": f"{name}.glb", "clips": report["clips"]}
    if job["sprites"]:
        data["sprites"] = _pack_sprites(job, report, out)
    _web_glb(out / f"{name}_raw.glb", out / data["glb"], job["texture"])
    (out / f"{name}.json").write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    for junk in (frames, job_file, out / "bake.json", out / f"{name}_raw.glb"):
        shutil.rmtree(junk) if junk.is_dir() else junk.unlink(missing_ok=True)
    problems = off_speed(out / data["glb"], data["clips"])
    if job["weapon"] and job["hold"] == "blade" and report["grip_agreement"] < 0.75:
        problems.append("grip_from: the hands do not hold one handle; use a two-handed idle clip")
    armed = frozenset(c["name"] for c in job["clips"] if c.get("armed"))
    if twisted(elbows, armed):
        problems.append(twisted(elbows, armed))
    if data.get("sprites", {}).get("warning"):
        problems.append(data["sprites"]["warning"])
    attacks = {k: {"window": v["window"], "seconds": v["duration"], "reach_m": v["reach"]} for k, v in data["clips"].items() if "window" in v}
    return {"json": str(out / f"{name}.json"), "clips": sorted(data["clips"]), "attacks": attacks, "problems": problems}
