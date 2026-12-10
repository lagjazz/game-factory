"""Deterministic Game Factory Supervisor State Machine.

State flow:
  NEW -> PLANNING (Local LLM slot-fill) -> ASSEMBLE (Isolated project copy + validated JSON)
      -> GATE4_GODOT (Headless xvfb-run Stopped-Clock Combat QA)
      -> VISUAL_CRITIC (Isolated GPU1 VLM evaluation)
      -> AUDIT (gf audit) -> DONE | BLOCKED | FAILED

The modest local LLM NEVER touches engine code or raw shell; it only fills strict schemas.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import time
from pathlib import Path

from factory.config import PATHS
from factory.orchestrator.auditor import audit_project
from factory.orchestrator.llm_slot_filler import CircuitBreakerTripped, fill_schema_with_local_llm
from factory.qa.visual_critic import critique_render

_NPCS_SCHEMA = {
    "type": "object",
    "required": ["schema_version", "npcs"],
    "properties": {
        "schema_version": {"type": "string", "const": "1.0"},
        "npcs": {
            "type": "object",
            "minProperties": 1,
            "additionalProperties": {
                "type": "object",
                "required": ["name", "persona", "world_facts", "allowed_intents", "forbidden_actions", "fallback_lines"],
                "properties": {
                    "name": {"type": "string", "minLength": 2, "maxLength": 40},
                    "persona": {"type": "string", "minLength": 10, "maxLength": 240},
                    "world_facts": {"type": "object"},
                    "allowed_intents": {
                        "type": "array",
                        "minItems": 1,
                        "items": {"type": "string", "enum": ["answer", "warn", "offer_hint", "taunt"]},
                    },
                    "forbidden_actions": {"type": "array", "items": {"type": "string"}},
                    "fallback_lines": {"type": "array", "minItems": 1, "items": {"type": "string", "minLength": 5}},
                },
            },
        },
    },
}

_AGENTS_MD = """# Game Factory Project Contract (Mandatory)

1. Never hand-edit core engine systems (`combat_juice.gd`, `vfx_manager.gd`, `ai_npc_client.gd`) without passing `gf audit`.
2. All 3D assets must be built via `gf asset-build` and registered in `manifest.json` with `license_tier`.
3. All gameplay tuning belongs in `data/skills.json` and `data/npcs.json` (strict JSON Schema enforced).
4. Before marking any task DONE, run `gf audit .` and verify Gate 4-Juice (`qa/combat_timing.json`) passes with 0 errors.
"""


def run_supervised_vertical_slice(project_id: str, creative_pitch: str) -> dict:
    """Supervise local GPU1 LLM to author, assemble, test, and audit a playable Godot 4.7 Vertical Slice."""
    t0 = time.time()
    proj_dir = PATHS.data_root / "projects" / project_id
    qa_dir = proj_dir / "qa"
    report: dict = {
        "project_id": project_id,
        "pitch": creative_pitch,
        "project_dir": str(proj_dir),
        "state": "NEW",
        "stages": {},
    }

    # Stage 1: PLANNING — Constrained Local LLM Slot-Filling (Skills + NPCs)
    report["state"] = "PLANNING"
    skills_schema = json.loads((PATHS.repo_root / "schemas/skills.schema.json").read_text(encoding="utf-8"))
    try:
        skills_cfg, skills_attempts = fill_schema_with_local_llm(
            task_prompt=(
                f"Design combat skills (must include 'light_slash' and 'heavy_cleave') in English "
                f"matching this game theme: {creative_pitch}\n"
                "Keep heavy_cleave range_m >= 2.5 and damage between 35 and 75, juice_tier='heavy'."
            ),
            schema=skills_schema,
            max_retries=2,
        )
        npcs_cfg, npcs_attempts = fill_schema_with_local_llm(
            task_prompt=(
                f"Design 1 gatekeeper or arena witness NPC in English matching this game theme: {creative_pitch}\n"
                "Include grounded world_facts, allowed_intents, forbidden_actions, and 2 concise fallback_lines."
            ),
            schema=_NPCS_SCHEMA,
            max_retries=2,
        )
        report["stages"]["planning"] = {
            "status": "PASS",
            "skills_attempts": skills_attempts,
            "npcs_attempts": npcs_attempts,
        }
    except CircuitBreakerTripped as exc:
        report["state"] = "BLOCKED"
        report["error"] = str(exc)
        return report

    # Stage 2: ASSEMBLE — Isolated project workspace from immutable Starter Kit
    report["state"] = "ASSEMBLE"
    if proj_dir.exists():
        shutil.rmtree(proj_dir)
    shutil.copytree(PATHS.repo_root / "kits/godot-3d-arpg", proj_dir)
    qa_dir.mkdir(parents=True, exist_ok=True)

    (proj_dir / "data/skills.json").write_text(json.dumps(skills_cfg, indent=2), encoding="utf-8")
    (proj_dir / "data/npcs.json").write_text(json.dumps(npcs_cfg, indent=2), encoding="utf-8")
    (proj_dir / "AGENTS.md").write_text(_AGENTS_MD, encoding="utf-8")
    for alias in ("CLAUDE.md", "GEMINI.md"):
        link = proj_dir / alias
        if not link.exists():
            link.symlink_to("AGENTS.md")
    report["stages"]["assemble"] = {"status": "PASS", "project_dir": str(proj_dir)}

    # Stage 3: GATE4_GODOT — Deterministic Headless Stopped-Clock Combat Probe
    report["state"] = "GATE4_GODOT"
    env = os.environ.copy()
    env["__NV_PRIME_RENDER_OFFLOAD"] = "1"
    env["__GLX_VENDOR_LIBRARY_NAME"] = "nvidia"
    cmd = [
        "xvfb-run",
        "-a",
        "-s",
        "-screen 0 1280x720x24",
        str(PATHS.godot_bin),
        "--audio-driver",
        "Dummy",
        "--path",
        str(proj_dir),
        "res://scenes/arena.tscn",
        "--",
        f"qa_combat={qa_dir}",
    ]
    proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=90)
    timing_path = qa_dir / "combat_timing.json"
    timing = json.loads(timing_path.read_text(encoding="utf-8")) if timing_path.exists() else {}
    g4_ok = proc.returncode == 0 and bool(timing.get("gate4_juice_passed"))
    report["stages"]["gate4_godot"] = {
        "status": "PASS" if g4_ok else "FAIL",
        "returncode": proc.returncode,
        "timing": timing,
    }
    if not g4_ok:
        report["state"] = "FAILED"
        report["error"] = (proc.stdout + proc.stderr)[-1500:]
        return report

    # Stage 4: VISUAL_CRITIC — Independent Isolated GPU1 VLM Blind Check + 1x Self-Healing Retry Loop
    report["state"] = "VISUAL_CRITIC"
    contact_png = qa_dir / "02_contact_impact_flash.png"
    critic_res = critique_render(
        contact_png,
        asset_description=f"Godot 3D ARPG combat impact frame for '{creative_pitch}': slash arc, hit flash, sparks, braziers",
        mode="4view",
        pass_threshold=6.5,
    )
    report["stages"]["visual_critic"] = critic_res

    # Self-Healing Visual Retry: if VLM score < threshold, feed defects + retry_hints back to LLM
    # for 1 constrained skill/VFX re-tune pass, then re-run Godot Gate 4 and re-score.
    if critic_res.get("ok") and not critic_res.get("passed"):
        report["state"] = "SELF_HEALING"
        try:
            healed_skills, heal_attempts = fill_schema_with_local_llm(
                task_prompt=(
                    f"Previous Godot combat frame scored {critic_res.get('score')}/10.\n"
                    f"Defects: {critic_res.get('defects')}\n"
                    f"Retry hints: {critic_res.get('retry_hints')}\n"
                    f"Adjust skills.json (keep heavy_cleave range_m >= 2.5, juice_tier='crit_finisher' or 'heavy', "
                    f"palette='ember_blackbody' or 'sunfire_gold') to maximize visual readability for: {creative_pitch}"
                ),
                schema=skills_schema,
                max_retries=1,
            )
            (proj_dir / "data/skills.json").write_text(json.dumps(healed_skills, indent=2), encoding="utf-8")
            proc2 = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=90)
            critic_res2 = critique_render(
                contact_png,
                asset_description=f"Godot 3D ARPG combat impact frame (after self-heal) for '{creative_pitch}'",
                mode="4view",
                pass_threshold=6.5,
            )
            report["stages"]["self_healing"] = {
                "triggered": True,
                "attempts": heal_attempts,
                "godot_rc": proc2.returncode,
                "before_score": critic_res.get("score"),
                "after_score": critic_res2.get("score"),
            }
            if float(critic_res2.get("score", 0)) >= float(critic_res.get("score", 0)):
                report["stages"]["visual_critic"] = critic_res2
        except Exception as exc:
            report["stages"]["self_healing"] = {"triggered": True, "error": str(exc)[:300]}

    # Stage 5: AUDIT — Independent Project Gatekeeper (`gf audit`)
    report["state"] = "AUDIT"
    audit_res = audit_project(proj_dir, release_mode=False)
    report["stages"]["audit"] = audit_res

    report["state"] = "DONE" if audit_res["status"] == "PASS" else "FAILED"
    report["total_elapsed_s"] = round(time.time() - t0, 2)
    (qa_dir / "supervisor_run_report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    return report
