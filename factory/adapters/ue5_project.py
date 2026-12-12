"""Scaffold and compile AAA-track Unreal Engine C++ projects.

A project is one of Epic's own templates - "melee" (third person: combo + charged attack montages,
StateTree enemies, life bars) or "shooter" (first person: guns, rifle and pistol animations, StateTree
enemies that shoot back) - plus the Game Factory plugin set,
renderer settings and C++ combat module. Nothing here is hand-written gameplay that Epic already ships.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

from factory.config import PATHS, REPO_ROOT, UE_VERSION


@dataclass(frozen=True)
class ProjectKind:
    """Which Epic template a project starts from."""

    template: str
    start_map: tuple[str, str]  # (the template's own, the one we open instead)
    packs: tuple[tuple[str, str], ...]  # (detail level, shared content pack)


_PACKS = (("High", "Characters"), ("High", "Input"), ("High", "LevelPrototyping"))
KINDS = {
    "melee": ProjectKind(
        "TP_ThirdPerson",
        ("/Game/ThirdPerson/Lvl_ThirdPerson.Lvl_ThirdPerson", "/Game/Variant_Combat/Lvl_Combat.Lvl_Combat"),
        _PACKS,
    ),
    "shooter": ProjectKind(
        "TP_FirstPerson",
        ("/Game/FirstPerson/Lvl_FirstPerson.Lvl_FirstPerson", "/Game/Variant_Shooter/Lvl_Shooter.Lvl_Shooter"),
        (*_PACKS, ("Standard", "Weapons")),
    ),
}
OVERLAY_SOURCE = REPO_ROOT / "kits/ue5-aaa/Source/GameFactoryCombat"
OVERLAY_PYTHON = REPO_ROOT / "kits/ue5-aaa/Python"
# Strata already listens on 8000, which is also Unreal MCP's default.
MCP_PORT = 8765

RUNTIME_PLUGINS = (
    "StateTree",
    "GameplayStateTree",
    "PoseSearch",
    "Chooser",
    "MotionWarping",
    "AnimationWarping",
    "PhysicsControl",
    "IKRig",
    "ControlRig",
    "GameplayAbilities",
    "Niagara",
    "NiagaraFluids",
    "Metasound",
    "PCG",
    "PCGBiomeCore",
    "ProceduralVegetationEditor",
    "GeometryScripting",
    "Water",
)
EDITOR_PLUGINS = (
    "ModelingToolsEditorMode",
    "PythonScriptPlugin",
    "EditorScriptingUtilities",
    "MovieRenderPipeline",
    "GLTFExporter",
    "ModelContextProtocol",
    "AllToolsets",
)

_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9]{2,24}$")


# 5.9 holds back navigation builds in the editor until every loaded asset has compiled; gf bakes right after imports
_NAV_INI = "[/Script/NavigationSystem.NavigationSystemV1]\nbWaitForAsyncLoadingBeforeBuildingNavigationAutomatically=False"


def _renderer_ini(name: str, template: str) -> str:
    return f"""
[/Script/NavigationSystem.RecastNavMesh]
bForceRebuildOnLoad=False

{_NAV_INI}

[/Script/Engine.Engine]
+ActiveGameNameRedirects=(OldGameName="{template}",NewGameName="/Script/{name}")
+ActiveGameNameRedirects=(OldGameName="/Script/{template}",NewGameName="/Script/{name}")
+ActiveClassRedirects=(OldClassName="{template}PlayerController",NewClassName="{name}PlayerController")
+ActiveClassRedirects=(OldClassName="{template}GameMode",NewClassName="{name}GameMode")
+ActiveClassRedirects=(OldClassName="{template}Character",NewClassName="{name}Character")

[/Script/Engine.RendererSettings]
r.Nanite.ProjectEnabled=True
r.RayTracing=True
r.Lumen.HardwareRayTracing=True
r.SkinCache.CompileShaders=True
r.MegaLights.EnableForProject=True
r.Substrate=False
r.AntiAliasingMethod=4
r.VirtualTextures=True
r.CustomDepth=3

[/Script/Engine.AudioSettings]
bEnableOcclusion=True
"""


def _editor_settings_ini() -> str:
    # bEnableToolSearch keeps tools/list at three entries, which is what lets a small local LLM cope
    # with several hundred editor tools.
    return f"""[/Script/ModelContextProtocol.ModelContextProtocolSettings]
ServerUrlPath=/mcp
ServerPortNumber={MCP_PORT}
bAutoStartServer=True
bEnableToolSearch=True
"""


def _uproject(name: str, combat_module: bool) -> dict:
    modules = [
        {
            "Name": name,
            "Type": "Runtime",
            "LoadingPhase": "Default",
            "AdditionalDependencies": ["Engine", "AIModule", "UMG"],
        }
    ]
    if combat_module:
        modules.append({"Name": "GameFactoryCombat", "Type": "Runtime", "LoadingPhase": "Default"})
    plugins = [{"Name": p, "Enabled": True} for p in RUNTIME_PLUGINS]
    plugins += [{"Name": p, "Enabled": True, "TargetAllowList": ["Editor"]} for p in EDITOR_PLUGINS]
    return {
        "FileVersion": 3,
        "EngineAssociation": UE_VERSION,
        "Category": "",
        "Description": f"{name} - Game Factory AAA-track UE {UE_VERSION} project",
        "Modules": modules,
        "Plugins": plugins,
    }


def _copy_renamed_source(template: Path, dst: Path, name: str) -> None:
    for src in sorted((template / "Source").rglob("*")):
        if src.is_dir():
            continue
        rel = Path(str(src.relative_to(template)).replace(template.name, name))
        out = dst / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        text = src.read_text(encoding="utf-8-sig")
        text = text.replace(template.name.upper(), name.upper()).replace(template.name, name)
        out.write_text(text, encoding="utf-8")


def _install_combat_module(dst: Path, name: str) -> bool:
    if not OVERLAY_SOURCE.exists():
        return False
    shutil.copytree(OVERLAY_SOURCE, dst / "Source/GameFactoryCombat", dirs_exist_ok=True)
    for target in (dst / "Source").glob("*.Target.cs"):
        text = target.read_text(encoding="utf-8")
        add = 'ExtraModuleNames.Add("GameFactoryCombat");'
        if add not in text:
            anchor = f'ExtraModuleNames.Add("{name}");'
            target.write_text(text.replace(anchor, f"{anchor}\n\t\t{add}"), encoding="utf-8")
    return True


def sync_python(project_dir: Path) -> None:
    """Copy the editor recipes; picked up by the next job without restarting the editor."""
    if OVERLAY_PYTHON.exists():
        shutil.copytree(OVERLAY_PYTHON, project_dir / "Content/Python", dirs_exist_ok=True)


def sync_overlay(project_dir: Path) -> dict:
    """Refresh the factory-owned C++ module and editor Python in an existing project."""
    uprojects = list(project_dir.glob("*.uproject"))
    if len(uprojects) != 1:
        raise FileNotFoundError(f"Expected exactly one .uproject in {project_dir}, found {len(uprojects)}")
    combat = _install_combat_module(project_dir, uprojects[0].stem)
    sync_python(project_dir)
    return {"project": str(uprojects[0]), "combat_module": combat}


# settings sections that later engines renamed: (old, new)
_RENAMED_SECTIONS = (
    ("[/Script/ModelContextProtocolEngine.ModelContextProtocolSettings]", "[/Script/ModelContextProtocol.ModelContextProtocolSettings]"),
)


def upgrade_project(project_dir: Path) -> dict:
    """Point an existing project at this engine (UE_VERSION) and rename settings the engine moved. Build it after."""
    uprojects = list(project_dir.glob("*.uproject"))
    if len(uprojects) != 1:
        raise FileNotFoundError(f"Expected exactly one .uproject in {project_dir}, found {len(uprojects)}")
    data = json.loads(uprojects[0].read_text(encoding="utf-8"))
    old = data.get("EngineAssociation")
    if old != UE_VERSION:
        uprojects[0].write_text(json.dumps({**data, "EngineAssociation": UE_VERSION}, indent=2), encoding="utf-8")
    renamed = False
    for ini in sorted((project_dir / "Config").glob("*.ini")):
        text = ini.read_text(encoding="utf-8")
        new = text
        for before, after in _RENAMED_SECTIONS:
            new = new.replace(before, after)
        if new != text:
            ini.write_text(new, encoding="utf-8")
            renamed = True
    engine_ini = project_dir / "Config/DefaultEngine.ini"
    navigation = engine_ini.exists() and "bWaitForAsyncLoadingBeforeBuildingNavigationAutomatically" not in engine_ini.read_text(encoding="utf-8")
    if navigation:
        engine_ini.write_text(engine_ini.read_text(encoding="utf-8").rstrip() + "\n\n" + _NAV_INI + "\n", encoding="utf-8")
    return {"engine": None if old == UE_VERSION else [old, UE_VERSION], "mcp_settings": renamed, "navigation": navigation}


def _make_writable(root: Path) -> None:
    """Engine template files are read-only; left so, every later save of a template Blueprint fails."""
    for p in root.rglob("*"):
        if p.is_file() and not p.is_symlink():
            p.chmod(p.stat().st_mode | 0o200)


def create_ue5_project(project_dir: Path, name: str, kind: str = "melee") -> dict:
    """Create a new UE C++ project. Refuses to write into a non-empty directory."""
    if not _NAME_RE.match(name):
        raise ValueError(f"Project name must match {_NAME_RE.pattern}, got {name!r}")
    if kind not in KINDS:
        raise ValueError(f"Unknown project kind {kind!r}; choose one of: {', '.join(KINDS)}")
    spec = KINDS[kind]
    template = PATHS.ue5_root / "Templates" / spec.template
    if not template.exists():
        raise FileNotFoundError(f"UE template missing: {template}")
    if project_dir.exists() and any(project_dir.iterdir()):
        raise FileExistsError(f"{project_dir} is not empty; use sync_overlay() to update it")
    project_dir.mkdir(parents=True, exist_ok=True)

    _copy_renamed_source(template, project_dir, name)
    shutil.copytree(template / "Content", project_dir / "Content")
    resources = PATHS.ue5_root / "Templates/TemplateResources"
    for detail, pack in spec.packs:
        shutil.copytree(resources / detail / pack / "Content", project_dir / "Content" / pack)

    cfg = project_dir / "Config"
    cfg.mkdir()
    for fname in ("DefaultEditor.ini", "DefaultGame.ini", "DefaultInput.ini"):
        shutil.copy2(template / "Config" / fname, cfg / fname)
    engine_ini = (template / "Config/DefaultEngine.ini").read_text(encoding="utf-8-sig")
    engine_ini = engine_ini.replace(*spec.start_map)
    (cfg / "DefaultEngine.ini").write_text(engine_ini.rstrip() + "\n" + _renderer_ini(name, spec.template), encoding="utf-8")
    (cfg / "DefaultEditorPerProjectUserSettings.ini").write_text(_editor_settings_ini(), encoding="utf-8")

    uproject = project_dir / f"{name}.uproject"
    uproject.write_text("{}", encoding="utf-8")
    overlay = sync_overlay(project_dir)
    uproject.write_text(json.dumps(_uproject(name, overlay["combat_module"]), indent=2), encoding="utf-8")
    _make_writable(project_dir)
    return {"project": str(uproject), "kind": kind, "mcp_url": f"http://127.0.0.1:{MCP_PORT}/mcp", **overlay}


def build_ue5_project(uproject: Path, max_parallel: int = 6, timeout: int = 5400) -> dict:
    """Compile the editor target. Parallelism is capped because Strata holds most of the RAM."""
    script = PATHS.ue5_root / "Engine/Build/BatchFiles/Linux/Build.sh"
    log = uproject.parent / "Saved/Logs/gf_build.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        str(script),
        f"{uproject.stem}Editor",
        "Linux",
        "Development",
        f"-Project={uproject}",
        "-WaitMutex",
        f"-MaxParallelActions={max_parallel}",
    ]
    with open(log, "w", encoding="utf-8") as fp:
        proc = subprocess.run(cmd, stdout=fp, stderr=subprocess.STDOUT, timeout=timeout, env=os.environ.copy())
    lines = log.read_text(encoding="utf-8", errors="ignore").splitlines()
    errors = [ln for ln in lines if re.search(r"\berror\b[:\s]", ln, re.I)][:20]
    return {"ok": proc.returncode == 0, "returncode": proc.returncode, "log": str(log), "errors": errors, "tail": lines[-6:]}
