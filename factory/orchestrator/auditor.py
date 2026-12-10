"""Project Auditor (`gf audit`) — catches rogue weak-LLM edits, schema violations,
license violations, and missing Gate 4 combat QA proofs before merge or release.
"""
from __future__ import annotations

import json
from pathlib import Path

import jsonschema

from factory.config import PATHS
from factory.registry.manifest import AssetRegistry


def audit_project(project_dir: Path, release_mode: bool = False) -> dict:
    """Run all deterministic compliance checks on a Game Factory project directory."""
    checks: list[dict] = []

    def rec(name: str, passed: bool, detail: str):
        checks.append({"name": name, "passed": passed, "detail": detail})

    # 1. Required project structure
    has_godot = (project_dir / "project.godot").exists()
    rec("godot_project_file", has_godot, str(project_dir / "project.godot"))

    has_rules = (project_dir / "AGENTS.md").exists()
    rec("agent_rules_contract", has_rules, "AGENTS.md present for local/cloud coding agent routing")

    # 2. Strict JSON Schema validation of LLM-authored skills.json
    skills_path = project_dir / "data/skills.json"
    skills_schema = json.loads((PATHS.repo_root / "schemas/skills.schema.json").read_text(encoding="utf-8"))
    if skills_path.exists():
        try:
            skills_data = json.loads(skills_path.read_text(encoding="utf-8"))
            jsonschema.validate(instance=skills_data, schema=skills_schema)
            rec("skills_schema_valid", True, f"{len(skills_data['skills'])} skills valid")
        except Exception as exc:
            rec("skills_schema_valid", False, str(exc)[:300])
    else:
        rec("skills_schema_valid", False, "Missing data/skills.json")

    # 3. Hybrid AI NPC safety check (must define allowed_intents & fallback_lines)
    npcs_path = project_dir / "data/npcs.json"
    if npcs_path.exists():
        try:
            npcs_data = json.loads(npcs_path.read_text(encoding="utf-8"))
            npcs = npcs_data.get("npcs", {})
            safe_all = bool(npcs) and all(
                bool(v.get("allowed_intents")) and bool(v.get("fallback_lines")) for v in npcs.values()
            )
            rec("npc_hybrid_safety", safe_all, f"{len(npcs)} NPCs checked for allowed_intents + fallback_lines")
        except Exception as exc:
            rec("npc_hybrid_safety", False, str(exc)[:200])
    else:
        rec("npc_hybrid_safety", False, "Missing data/npcs.json")

    # 4. Gate 4-Juice combat timing proof
    timing_path = project_dir / "qa/combat_timing.json"
    if timing_path.exists():
        try:
            t = json.loads(timing_path.read_text(encoding="utf-8"))
            passed_g4 = bool(t.get("gate4_juice_passed"))
            rec(
                "gate4_combat_juice_proof",
                passed_g4,
                f"contact={t.get('contact_frame')}, hitstop={t.get('hitstop_start_frame')}, "
                f"flash={t.get('flash_start_frame')}, knockback={t.get('knockback_frame')}",
            )
        except Exception as exc:
            rec("gate4_combat_juice_proof", False, str(exc)[:200])
    else:
        rec("gate4_combat_juice_proof", False, "Missing qa/combat_timing.json (run headless Godot QA first)")

    # 5. Asset Registry commercial license audit
    manifest_path = PATHS.data_root / "staging/manifest.json"
    if manifest_path.exists():
        reg = AssetRegistry(manifest_path)
        violations = reg.audit_release_licenses()
        if release_mode:
            rec("commercial_license_gate", len(violations) == 0, f"violations={len(violations)}")
        else:
            rec("commercial_license_gate", True, f"staging mode (release violations={len(violations)})")
    else:
        rec("commercial_license_gate", True, "No staging manifest yet")

    all_passed = all(c["passed"] for c in checks)
    return {
        "project_dir": str(project_dir),
        "release_mode": release_mode,
        "status": "PASS" if all_passed else "FAIL",
        "checks": checks,
    }
