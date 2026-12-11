"""GPU1 Local VLM Visual Critic (Strata OpenAI-compatible multimodal endpoint on 127.0.0.1:8000).

Evaluates rendered Cycles 4-view / pose-test contact sheets and headless Godot screenshots
against an objective game-art rubric, returning structured JSON {score, passed, defects, retry_hints}.
"""
from __future__ import annotations

import base64
import json
import os
import re
from pathlib import Path

import httpx

STRATA_URL = os.environ.get("GF_VLM_URL", "http://127.0.0.1:8000/v1/chat/completions")
STRATA_MODEL = os.environ.get("GF_VLM_MODEL", "qwen3.8-flash-next-iq3_s")


def _encode_image_b64(img_path: Path) -> str:
    data = img_path.read_bytes()
    ext = img_path.suffix.lower().lstrip(".")
    mime = "image/jpeg" if ext in {"jpg", "jpeg"} else "image/png"
    return f"data:{mime};base64,{base64.b64encode(data).decode('ascii')}"


def critique_render(
    image_path: Path,
    asset_description: str,
    mode: str = "4view",
    pass_threshold: float = 7.0,
    timeout: float = 120.0,
) -> dict:
    """Ask local GPU1 VLM to score a rendered 3D asset or engine screenshot."""
    rubric = (
        "Score this 3D game asset 4-view render from 1 to 10 on: silhouette accuracy, "
        "surface/carving sharpness, texture coherence (no black blotches or severe UV stretching), "
        "and absence of floating/stray artifacts."
        if mode == "4view"
        else "Score this in-game combat screenshot from 1 to 10 on: does the weapon visibly touch the target, "
        "readable silhouettes against the background, believable poses with feet on the ground, "
        "and lighting with real contact shadows."
        if mode == "gameplay"
        else "Score this 3D rigged character pose-test contact sheet from 1 to 10 on: "
        "clean joint bending (shoulders/hips/knees/wings), no mesh tearing or vertex spikes, "
        "and preserved textures."
    )

    prompt = (
        f"Asset description: {asset_description}\n"
        f"{rubric}\n"
        "Respond ONLY with valid JSON matching:\n"
        '{"score": <number 1-10>, "defects": ["..."], "strengths": ["..."], "retry_hints": ["..."]}'
    )

    payload = {
        "model": STRATA_MODEL,
        "temperature": 0.1,
        "max_tokens": 2048,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": _encode_image_b64(image_path)}},
                ],
            }
        ],
    }

    try:
        r = httpx.post(STRATA_URL, json=payload, timeout=timeout)
        r.raise_for_status()
        content = r.json()["choices"][0]["message"]["content"]
        # Strip optional <think>...</think> or markdown fences
        cleaned = re.sub(r"<think>.*?</think>", "", content, flags=re.S).strip()
        m = re.search(r"\{.*\}", cleaned, flags=re.S)
        parsed = json.loads(m.group(0)) if m else {"score": 0, "defects": ["Non-JSON VLM output"], "raw": cleaned}
        score = float(parsed.get("score", 0))
        return {
            "ok": True,
            "model": STRATA_MODEL,
            "score": score,
            "passed": score >= pass_threshold,
            "threshold": pass_threshold,
            "defects": parsed.get("defects", []),
            "strengths": parsed.get("strengths", []),
            "retry_hints": parsed.get("retry_hints", []),
        }
    except Exception as exc:
        return {
            "ok": False,
            "model": STRATA_MODEL,
            "score": 0.0,
            "passed": False,
            "error": str(exc),
        }
