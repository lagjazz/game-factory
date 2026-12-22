"""Scene spec (the same JSON as `gf ue5-scene`) -> assets/env for the 2.5D and 3D browser views."""
from __future__ import annotations

import hashlib
import json
import math
import random
import shutil
import subprocess
from pathlib import Path
from typing import Any

import numpy as np
import pygltflib
from PIL import Image

from factory.config import PATHS
from factory.pipelines import scene_spec
from factory.workers import polyhaven_worker as poly
from factory.workers.blender_worker import _run_blender_script

# Poly Haven skies (no ground in the picture), so any scene can stand in front of them
SKIES = {
    "noon": "kloofendal_48d_partly_cloudy_puresky",
    "golden": "belfast_sunset_puresky",
    "sunset": "belfast_sunset_puresky",  # late sun low along a street (brawler)
    "mist": "belfast_sunset_puresky",  # just after sunrise on the water (brawler)
    "overcast": "kloofendal_overcast_puresky",
    "moonlit": "kloppenheim_02_puresky",
    "neon": "kloppenheim_02_puresky",  # a rainy night lit by signs: the sky only feeds faint reflections
}
MAX_SOURCE_MB = 130
GRASS_CAP = 5000
_MODEL_SCRIPT = Path(__file__).with_name("web_model_blender.py")


def tri_budget(height_m: float, radius_m: float) -> int:
    size = max(height_m, radius_m)
    if size > 4:
        return 18000
    if size > 1.2:
        return 2500
    return 900 if size > 0.6 else 450


def expand(item: dict[str, Any]) -> list[list[float]]:
    """`repeat` turns one entry into a row, exactly as in Unreal."""
    rep = item.get("repeat", {"count": 1, "step": [0, 0, 0]})
    at = list(item.get("at", [0, 0, 0]))
    at += [0] * (3 - len(at))
    skip = rep.get("skip", [])
    return [[at[k] + rep["step"][k] * i for k in range(3)] for i in range(rep["count"]) if i not in skip]


def piece_obstacles(piece: str, at: list[float], yaw_deg: float, scale: float, size: list[float]) -> dict[str, list]:
    """Collision of one building piece. Only what stands on the floor blocks; a gate leaves its arch open."""
    none: dict[str, list] = {"boxes": [], "circles": []}
    if piece in ("floor", "ground", "battlement") or piece.endswith("roof") or at[2] > 1.5 or size[2] * scale < 0.4:
        return none
    if piece in ("tower", "pillar"):
        return {**none, "circles": [[round(at[0], 2), round(at[1], 2), round(size[0] * scale * 0.45, 2)]]}
    half_x, half_y = size[0] * scale / 2, min(size[1], 1.3) * scale / 2
    quarter = round(yaw_deg / 90) % 2
    spans = [(-half_x, -1.25 * scale), (1.25 * scale, half_x)] if piece in ("wall_gate", "wall_door", "arch") else [(-half_x, half_x)]
    boxes = []
    for a, b in spans:
        x0, x1, y0, y1 = (a, b, -half_y, half_y) if not quarter else (-half_y, half_y, a, b)
        boxes.append([round(v, 2) for v in (at[0] + x0, at[1] + y0, at[0] + x1, at[1] + y1)])
    return {**none, "boxes": boxes}


def scatter(item: dict[str, Any], n_models: int, height_at, count: int, clear: list[list[float]]) -> list[tuple[int, list[float]]]:
    """Seeded: [(model index, [x, y, z, yaw, scale])]. Stays out of keep_out and `clear` boxes."""
    rng = random.Random(item.get("seed", 1))
    x0, y0, x1, y1 = item["area"]
    lo, hi = item.get("scale", [0.85, 1.2])
    out: list[tuple[int, list[float]]] = []
    for _ in range(count * 6):
        if len(out) >= count:
            break
        x, y = rng.uniform(x0, x1), rng.uniform(y0, y1)
        if any(a <= x <= c and b <= y <= d for a, b, c, d in [*item.get("keep_out", []), *clear]):
            continue
        z = height_at(x, y) - item.get("sink", 0.02)
        out.append((rng.randrange(n_models), [round(v, 3) for v in (x, y, z, rng.uniform(0, math.tau), rng.uniform(lo, hi))]))
    return out


def ground_heights(glb: Path):
    """Height of the ground mesh at (x, y) in our z-up space, by nearest grid vertex."""
    g = pygltflib.GLTF2().load(str(glb))
    acc = g.accessors[g.meshes[0].primitives[0].attributes.POSITION]
    view = g.bufferViews[acc.bufferView]
    raw = g.binary_blob()[(view.byteOffset or 0) + (acc.byteOffset or 0) :]
    v = np.frombuffer(raw, np.float32, acc.count * 3).reshape(-1, 3)
    grid = {(round(float(x) * 2), round(float(-z) * 2)): float(y) for x, y, z in v}
    return lambda x, y: grid.get((round(x * 2), round(y * 2)), 0.0)


def _optimize(src: Path, dst: Path, tex: int, keep_objects: bool = False) -> None:
    """keep_objects: several models in one file stay apart, instead of joined by material."""
    cmd = [str(PATHS.gltf_transform_bin), "optimize", str(src), str(dst), "--compress", "meshopt", "--texture-compress", "webp", "--texture-size", str(tex), "--simplify", "false", "--prune-attributes", "false"]  # the kit has UVs but no textures of its own yet
    if keep_objects:
        cmd += ["--join", "false", "--flatten", "false", "--instance", "false"]
    run = subprocess.run(cmd, env=PATHS.tool_env(), capture_output=True, text=True, timeout=300, check=False)
    if run.returncode != 0 or not dst.exists():
        raise RuntimeError(f"gltf-transform failed on {src.name}:\n{(run.stdout + run.stderr)[-1200:]}")


def web_model(src: Path) -> dict[str, Any]:
    """Browser-sized copy of one model, cached beside the source."""
    out = src.parent.parent / "web" if src.parent.name == "prepared" else src.parent / "web"
    dst, info = out / src.name, out / f"{src.name}.json"
    if not (dst.exists() and info.exists()):
        out.mkdir(exist_ok=True)
        g = pygltflib.GLTF2().load(str(src))
        masked = [m.name for m in g.materials if m.alphaMode in ("MASK", "BLEND")]
        sizes = [a for a in g.accessors if a.type == "VEC3" and a.max and a.min]
        height = max(a.max[1] for a in sizes)
        radius = max(max(abs(a.max[0]), abs(a.max[2])) for a in sizes)
        tmp = out / f"tmp_{src.name}"
        _run_blender_script(_MODEL_SCRIPT.read_text(encoding="utf-8"), [str(src), str(tmp), str(tri_budget(height, radius)), json.dumps(masked)], timeout=1200)
        _optimize(tmp, dst, 1024 if max(height, radius) > 1.2 else 512)
        (out / f"tmp_{src.name}.json").replace(info)
        tmp.unlink()
    return {"file": str(dst), **json.loads(info.read_text(encoding="utf-8"))}


def _texture(src: str, out: Path, size: int) -> str:
    dst = out / (Path(src).stem + ".webp")
    if not dst.exists():
        Image.open(src).convert("RGB").resize((size, size), Image.Resampling.LANCZOS).save(dst, quality=86)
    return dst.name


def _sky(lighting: str, out: Path) -> dict[str, str]:
    asset = SKIES[lighting]
    hdr = Path(poly.download(asset, "1k")["file"])
    shutil.copy2(hdr, out / "sky.hdr")
    jpg = poly.library_dir() / f"{asset}_bg.jpg"
    if not jpg.exists():
        poly._fetch(poly._get(f"/files/{asset}")["tonemapped"]["url"], jpg, None)
    Image.MAX_IMAGE_PIXELS = 300_000_000
    Image.open(jpg).convert("RGB").resize((4096, 2048), Image.Resampling.LANCZOS).save(out / "sky.webp", quality=84)
    return {"hdr": "sky.hdr", "background": "sky.webp"}


def _load_models(full: dict[str, Any], out: Path) -> dict[str, list[dict[str, Any]]]:
    library: dict[str, list[dict[str, Any]]] = {}
    for name, files in full.get("models", {}).items():
        small = [f for f in files if Path(f).stat().st_size < MAX_SOURCE_MB << 20] or sorted(files, key=lambda f: Path(f).stat().st_size)[:1]
        library[name] = []
        for f in small[:4]:
            m = web_model(Path(f))
            shutil.copy2(m["file"], out / Path(m["file"]).name)
            library[name].append({**m, "glb": Path(m["file"]).name})
    return library


def _buildings(full: dict[str, Any], out: Path) -> tuple[list[dict], list, list]:
    kit_dir = Path(full["kit_dir"])
    kit = json.loads((kit_dir / "modkit.json").read_text(encoding="utf-8"))
    groups: dict[str, dict[str, Any]] = {}
    boxes: list = []
    circles: list = []
    for item in full["pieces"]:
        piece = item["piece"]
        if piece not in kit:
            raise scene_spec.SceneSpecError(f"no building piece {piece!r}; have: {', '.join(sorted(kit))}")
        slots = {**full["slots"], **item.get("slots", {})}
        if piece == "floor" and "floor" in slots:
            slots["wall"] = slots["floor"]
        key = piece + json.dumps(slots, sort_keys=True)
        src = kit_dir / f"SM_{piece}.glb"
        g = groups.setdefault(key, {"glb": src.name, "slots": slots, "at": []})
        if not (out / src.name).exists():
            _optimize(src, out / src.name, 1024)
        for at in expand(item):
            scale, yaw = item.get("scale", 1.0), item.get("yaw", 0)
            g["at"].append([round(v, 3) for v in (*at, math.radians(yaw), scale)])
            o = piece_obstacles(piece, at, yaw, scale, kit[piece]["size_m"])
            boxes += o["boxes"]
            circles += o["circles"]
    return list(groups.values()), boxes, circles


def build_env(spec: dict[str, Any], out: Path) -> dict[str, Any]:
    """Write every file the browser needs and env.json. Cached by the content of the spec."""
    key = hashlib.sha256((json.dumps(spec, sort_keys=True) + Path(__file__).read_text(encoding="utf-8")).encode()).hexdigest()[:16]
    manifest = out / "env.json"
    if manifest.exists() and json.loads(manifest.read_text(encoding="utf-8")).get("key") == key:
        return json.loads(manifest.read_text(encoding="utf-8"))
    lighting = spec.get("lighting", "golden")
    if lighting not in SKIES:
        raise scene_spec.SceneSpecError(f"lighting must be one of {', '.join(SKIES)}")
    full = scene_spec.resolve(spec)
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    surfaces = {}
    for name, s in full["surfaces"].items():
        surfaces[name] = {k: _texture(s["maps"][k], out, 1024) for k in ("diff", "nor", "arm")} | {"size_m": s["size_m"]}
    ground = Path(full["ground"]["glb"])
    _optimize(ground, out / ground.name, 1024)
    height_at = ground_heights(ground)
    buildings, boxes, circles = _buildings(full, out)
    library = _load_models(full, out)
    placed: dict[str, dict[str, Any]] = {}

    def put(model: dict[str, Any], row: list[float], wind: bool) -> None:
        placed.setdefault(model["glb"], {"glb": model["glb"], "tris": model["tris"], "wind": wind, "at": []})["at"].append(row)

    solid = [b for b in boxes]
    for item in full.get("scatter", []):
        models = library[item["model"]]
        if "pick" in item:
            models = [m for m in models if any(w in m["glb"] for w in item["pick"])] or models
        tall = max(m["height"] for m in models)
        count = min(item["count"], GRASS_CAP if tall < 1.2 else 120)
        wind = tall < 1.2 and "rock" not in item["model"]
        for k, row in scatter(item, len(models), height_at, count, solid):
            put(models[k], row, wind)
            if tall > 2:
                circles.append([row[0], row[1], 0.35])
            elif tall > 0.5 and not wind:
                circles.append([row[0], row[1], round(models[k]["radius"] * row[4] * 0.8, 2)])
    for item in full.get("props", []):
        model = library[item["model"]][item.get("index", 0)]
        for at in expand(item):
            put(model, [round(v, 3) for v in (*at, math.radians(item.get("yaw", 0)), item.get("scale", 1.0))], False)
    lights = [{"at": at, "candela": li.get("candela", 40), "kelvin": li.get("kelvin", 2200)} for li in full.get("lights", []) for at in expand(li)]
    tris = sum(m["tris"] * len(m["at"]) for m in placed.values())
    env = {
        "key": key, "lighting": lighting, "sky": _sky(lighting, out), "surfaces": surfaces,
        "ground": {"glb": ground.name, "surface": full["ground"]["surface"]},
        "buildings": buildings, "models": list(placed.values()), "lights": lights,
        "boxes": boxes, "circles": circles, "model_tris": tris,
    }
    manifest.write_text(json.dumps(env, separators=(",", ":")), encoding="utf-8")
    return env


