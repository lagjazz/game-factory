"""Local VFX Texture & Preset Library Worker (WF-09).

Generates 100% self-authored, commercial-safe (CC0) procedural VFX master textures
(tileable noise, slash crescent, radial hot-core spark, soft smoke puff, ground scorch/crater)
into `$GF_DATA_ROOT/vfx-library/textures/` and provides ComfyUI painted VFX hooks.
"""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image

from factory.config import PATHS


def _value_noise_2d(size: int, grid: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    coarse = rng.random((grid, grid), dtype=np.float32)
    # Periodic tiling for seamless UV scrolling
    y = np.linspace(0, grid, size, endpoint=False, dtype=np.float32)
    x = np.linspace(0, grid, size, endpoint=False, dtype=np.float32)
    yi = np.floor(y).astype(int) % grid
    xi = np.floor(x).astype(int) % grid
    yf = y - np.floor(y)
    xf = x - np.floor(x)
    # Smoothstep
    u = xf * xf * (3.0 - 2.0 * xf)
    v = yf * yf * (3.0 - 2.0 * yf)
    x1 = (xi + 1) % grid
    y1 = (yi + 1) % grid

    c00 = coarse[np.ix_(yi, xi)]
    c10 = coarse[np.ix_(yi, x1)]
    c01 = coarse[np.ix_(y1, xi)]
    c11 = coarse[np.ix_(y1, x1)]
    top = c00 * (1.0 - u[None, :]) + c10 * u[None, :]
    bot = c01 * (1.0 - u[None, :]) + c11 * u[None, :]
    return top * (1.0 - v[:, None]) + bot * v[:, None]


def _fbm_tileable(size: int = 512, seed: int = 42) -> np.ndarray:
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 0.5
    for i, g in enumerate([8, 16, 32, 64]):
        acc += amp * _value_noise_2d(size, g, seed + i * 17)
        amp *= 0.5
    acc = (acc - acc.min()) / max(float(acc.max() - acc.min()), 1e-6)
    return acc


def build_base_vfx_library(out_dir: Path | None = None, size: int = 512) -> dict:
    """Create the foundational 100% local CC0 VFX texture kit (5 master maps)."""
    target = out_dir or (PATHS.data_root / "vfx-library/textures")
    target.mkdir(parents=True, exist_ok=True)
    generated: dict[str, str] = {}

    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    nx = (xx / (size - 1)) * 2.0 - 1.0
    ny = (yy / (size - 1)) * 2.0 - 1.0
    r = np.sqrt(nx * nx + ny * ny)
    noise = _fbm_tileable(size, seed=42)

    # 1. Seamless FBM Noise (drives fire, water ripples, energy shields, dissolve)
    p_noise = target / "vfx_noise_fbm_tileable.png"
    Image.fromarray((noise * 255).astype(np.uint8), mode="L").save(p_noise)
    generated["noise_fbm"] = str(p_noise)

    # 2. Soft Radial Hot-Core Spark (additive particle, crisp center + exponential falloff)
    spark = np.clip(np.exp(-r * r * 6.5) + 0.35 * np.exp(-r * r * 22.0), 0.0, 1.0)
    spark *= np.clip(1.0 - np.clip((r - 0.75) / 0.25, 0.0, 1.0), 0.0, 1.0)
    rgba_spark = np.stack([spark, spark, spark, spark], axis=-1)
    p_spark = target / "vfx_spark_core.png"
    Image.fromarray((rgba_spark * 255).astype(np.uint8), mode="RGBA").save(p_spark)
    generated["spark_core"] = str(p_spark)

    # 3. Soft Smoke / Ember Puff (noise-modulated soft disc for fire, dust, smoke)
    disc = np.clip(1.0 - r, 0.0, 1.0) ** 1.6
    puff = np.clip(disc * (0.45 + 0.85 * noise), 0.0, 1.0)
    rgba_puff = np.stack([puff, puff, puff, puff], axis=-1)
    p_puff = target / "vfx_smoke_puff.png"
    Image.fromarray((rgba_puff * 255).astype(np.uint8), mode="RGBA").save(p_puff)
    generated["smoke_puff"] = str(p_puff)

    # 4. Slash Arc Crescent (for melee weapon swing trails & impact arcs)
    ang = np.arctan2(ny, nx)  # -pi..pi
    # Crescent centered along upper-right arc with tapered ends + noisy trailing edge
    ring = np.exp(-((r - 0.72) ** 2) / (2.0 * 0.11 * 0.11))
    arc_mask = np.clip(np.cos(ang * 0.85), 0.0, 1.0) ** 1.8
    streak = np.clip(ring * arc_mask * (0.55 + 0.75 * noise), 0.0, 1.0)
    # Hot leading edge
    edge = np.exp(-((r - 0.80) ** 2) / (2.0 * 0.03 * 0.03)) * arc_mask
    slash = np.clip(streak + 0.8 * edge, 0.0, 1.0)
    rgba_slash = np.stack([slash, slash, slash, slash], axis=-1)
    p_slash = target / "vfx_slash_crescent.png"
    Image.fromarray((rgba_slash * 255).astype(np.uint8), mode="RGBA").save(p_slash)
    generated["slash_crescent"] = str(p_slash)

    # 5. Ground Scorch / Impact Crater Decal (dark charred center + radial crack noise)
    radial_rays = 0.5 + 0.5 * np.sin(ang * 14.0 + noise * 6.0)
    crater = np.clip(
        np.clip(1.0 - r, 0.0, 1.0) ** 1.4 * (0.55 + 0.55 * noise)
        + 0.25 * radial_rays * np.clip(1.0 - r * 1.1, 0.0, 1.0),
        0.0,
        1.0,
    )
    crater *= np.clip(1.0 - np.clip((r - 0.82) / 0.18, 0.0, 1.0), 0.0, 1.0)
    # Dark soot RGB with crater alpha
    soot_r = np.clip(0.12 + 0.25 * np.exp(-r * r * 12.0), 0.0, 1.0)
    soot_g = np.clip(0.09 + 0.10 * np.exp(-r * r * 14.0), 0.0, 1.0)
    soot_b = np.full_like(soot_r, 0.07)
    rgba_scorch = np.stack([soot_r, soot_g, soot_b, crater], axis=-1)
    p_scorch = target / "vfx_ground_scorch.png"
    Image.fromarray((rgba_scorch * 255).astype(np.uint8), mode="RGBA").save(p_scorch)
    generated["ground_scorch"] = str(p_scorch)

    return {"library_dir": str(target), "size": size, "textures": generated}
