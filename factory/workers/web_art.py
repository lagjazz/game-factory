"""2D scenery: painted parallax layers and props (Qwen Image), tiled scanned ground (Poly Haven)."""
from __future__ import annotations

import hashlib
import json
import random
import shutil
from pathlib import Path
from typing import Any

from PIL import Image, ImageStat

from factory.workers.image2d_worker import generate_2d_asset
from factory.workers.polyhaven_worker import download_texture_set

LAYER_SIZE = (1664, 928)


def _key(*parts: Any) -> str:
    return hashlib.sha256(json.dumps(parts, sort_keys=True).encode()).hexdigest()[:12]


def mirror_tile(img: Image.Image) -> Image.Image:
    """Picture + its mirror image: repeats sideways without a seam whatever is in it."""
    out = Image.new(img.mode, (img.width * 2, img.height))
    out.paste(img, (0, 0))
    out.paste(img.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (img.width, 0))
    return out


def ragged_edge(tex: Image.Image, height: int = 128, seed: int = 1) -> Image.Image:
    """Strip of ground cover with a torn lower edge, to lay over the top of a block."""
    tex = tex.convert("RGB").resize((1024, 1024))
    strip = tex.crop((0, 0, 1024, height)).convert("RGBA")
    rng = random.Random(seed)
    knots = [rng.uniform(0.45, 0.75) for _ in range(32)]
    mask = Image.new("L", strip.size, 0)
    px = mask.load()
    for x in range(strip.width):
        t = x / strip.width * len(knots)
        k, f = int(t), t - int(t)
        f = f * f * (3 - 2 * f)
        edge = (knots[k] * (1 - f) + knots[(k + 1) % len(knots)] * f) * height + rng.uniform(-2, 2)
        for y in range(height):
            px[x, y] = max(0, min(255, int((edge - y) * 40)))
    strip.putalpha(mask)
    return strip


def no_brighter(img: Image.Image, limit: int) -> Image.Image:
    """Dim a picture whose average is above `limit`: pale ground outshines the fighters standing on it."""
    img = img.convert("RGB")
    mean = ImageStat.Stat(img.convert("L")).mean[0]
    return img if mean <= limit else img.point(lambda v: int(v * limit / mean))


def is_cutout(img: Image.Image) -> bool:
    """Does the picture really have empty space around its subject?"""
    if img.mode != "RGBA":
        return False
    h = img.getchannel("A").histogram()
    return sum(h[:16]) > 0.08 * img.width * img.height


def trim(img: Image.Image) -> Image.Image:
    box = img.getchannel("A").point(lambda a: 255 * (a > 12)).getbbox()
    return img.crop(box) if box else img


def _painted(prompt: str, cutout: bool, size: tuple[int, int], cache: Path, seed: int) -> Path:
    dst = cache / (_key("v2", prompt, cutout, size, seed) + ".png")
    if dst.exists():
        return dst
    for attempt in range(3):
        generate_2d_asset(prompt, dst, mode="painted_cutout" if cutout else "scene_concept", width=size[0], height=size[1], seed=seed + attempt, rgba=cutout)
        if not cutout or is_cutout(Image.open(dst)):
            return dst
    dst.unlink()
    raise RuntimeError(f"three tries gave no transparent background for {prompt!r}; describe one single object or silhouette")


def build_art(art: dict[str, Any], cache: Path, out: Path) -> dict[str, Any]:
    """Fill in `file` for every prompt. Pictures are cached in the project, so editing the level repaints nothing."""
    cache.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    done = {**art, "layers": [], "props": []}
    # first what can fail in a second, then what takes the GPU minutes
    if "ground" in art:
        wall, top = (download_texture_set(art["ground"][k], "1k") for k in ("block", "top"))
        no_brighter(Image.open(wall["maps"]["diff"]), 70).resize((1024, 1024)).save(out / "ground.webp", quality=86)
        ragged_edge(no_brighter(Image.open(top["maps"]["diff"]), 150)).save(out / "edge.webp", quality=88)
        done["ground"] = {"file": "art/ground.webp", "edge": "art/edge.webp", "size_m": wall["size_m"]}
    for n, layer in enumerate(art.get("layers", [])):
        src = _painted(layer["prompt"], n > 0, LAYER_SIZE, cache, layer.get("seed", 11 + n))
        name = f"layer{n}.webp"
        mirror_tile(Image.open(src).convert("RGBA" if n else "RGB")).save(out / name, quality=86)
        done["layers"].append({"file": f"art/{name}", **{k: layer[k] for k in ("depth", "scale", "drop") if k in layer}})
    pictures = {}
    for key, p in art.get("pictures", {}).items():
        src = _painted(p["prompt"], True, (1024, 1024), cache, p.get("seed", 5))
        img = trim(Image.open(src))
        img.thumbnail((768, 768))
        img.save(out / f"{key}.webp", quality=88)
        pictures[key] = {"file": f"art/{key}.webp", "height": p["height"]}
    done.pop("pictures", None)
    for p in art.get("props", []):
        done["props"].append({**pictures[p["picture"]], **{k: v for k, v in p.items() if k != "picture"}})
    return done
