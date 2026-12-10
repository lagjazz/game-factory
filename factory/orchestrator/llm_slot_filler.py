"""Schema-locked local LLM slot-filler with deterministic validation & 2-retry circuit breaker.

The weak local LLM (GPU1 Strata qwen3.8-flash-next) NEVER gets raw shell or free code-edit access.
It is invoked ONLY as a stateless JSON slot-filler constrained by response_format + jsonschema.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

import httpx
import jsonschema

STRATA_URL = os.environ.get("GF_LLM_URL", "http://127.0.0.1:8000/v1/chat/completions")
STRATA_MODEL = os.environ.get("GF_LLM_MODEL", "qwen3.8-flash-next-iq3_s")


class CircuitBreakerTripped(RuntimeError):
    """Raised when a local LLM fails schema validation across all allowed retries."""


def _extract_json(raw: str) -> dict:
    cleaned = re.sub(r"<think>.*?</think>", "", raw, flags=re.S).strip()
    m = re.search(r"\{.*\}", cleaned, flags=re.S)
    if not m:
        raise ValueError(f"No JSON object found in LLM output: {cleaned[:300]}")
    return json.loads(m.group(0))


def fill_schema_with_local_llm(
    task_prompt: str,
    schema: dict,
    max_retries: int = 2,
    temperature: float = 0.2,
    timeout: float = 120.0,
) -> tuple[dict, list[dict]]:
    """Ask local GPU1 LLM to fill a strict JSON Schema; auto-retry with exact error feedback."""
    attempts_log: list[dict] = []
    messages = [
        {
            "role": "system",
            "content": (
                "You are a constrained Game Factory slot-filler. "
                "Output ONLY a single valid JSON object strictly conforming to the provided JSON Schema. "
                "Never invent enum values, never exceed numeric bounds, never output prose outside JSON."
            ),
        },
        {
            "role": "user",
            "content": (
                f"Task:\n{task_prompt}\n\n"
                f"Strict JSON Schema:\n{json.dumps(schema, ensure_ascii=False)}\n\n"
                "Respond with ONLY the valid JSON object."
            ),
        },
    ]

    for attempt in range(1, max_retries + 2):
        payload = {
            "model": STRATA_MODEL,
            "temperature": temperature,
            "max_tokens": 2048,
            "response_format": {"type": "json_object"},
            "messages": messages,
        }
        try:
            r = httpx.post(STRATA_URL, json=payload, timeout=timeout)
            r.raise_for_status()
            raw = r.json()["choices"][0]["message"]["content"]
            parsed = _extract_json(raw)
            jsonschema.validate(instance=parsed, schema=schema)
            attempts_log.append({"attempt": attempt, "status": "VALID"})
            return parsed, attempts_log
        except Exception as exc:
            err_msg = f"{type(exc).__name__}: {exc}"
            attempts_log.append({"attempt": attempt, "status": "REJECTED", "error": err_msg[:400]})
            if attempt > max_retries:
                raise CircuitBreakerTripped(
                    f"Local LLM failed schema validation after {attempt} attempts. Last error: {err_msg}"
                ) from exc
            messages.append({"role": "assistant", "content": raw if "raw" in locals() else "{}"})
            messages.append(
                {
                    "role": "user",
                    "content": (
                        f"VALIDATION REJECTED: {err_msg}\n"
                        "Fix ONLY the violating fields and output a strictly valid JSON object."
                    ),
                }
            )

    raise CircuitBreakerTripped("Unreachable circuit breaker state")
