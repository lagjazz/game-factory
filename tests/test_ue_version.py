"""Which Unreal Engine gf drives: one version, set in factory/config.py, and nothing left pointing at an older one."""
from __future__ import annotations

import json
import re

import pytest

from factory import config
from factory.adapters import ue5_adapter, ue5_project

ENV = ("GF_UE5_ROOT", "GF_UE5_EDITOR_CMD", "GF_UE5_UAT", "GF_UE5_DEPS_LIB", "GF_UE5_STAGING", "GF_APPS_ROOT", "GF_DATA_ROOT")


@pytest.fixture
def clean_env(monkeypatch):
    for key in ENV:
        monkeypatch.delenv(key, raising=False)
    return monkeypatch


def test_the_engine_is_5_9(clean_env):
    paths = config.FactoryPaths()
    assert config.UE_VERSION == "5.9"
    assert paths.ue5_root.name == config.UE_DIR
    assert paths.ue5_editor_cmd == paths.ue5_root / "Engine/Binaries/Linux/UnrealEditor-Cmd"
    assert paths.ue5_uat == paths.ue5_root / "Engine/Build/BatchFiles/RunUAT.sh"


def test_moving_the_engine_moves_its_tools(clean_env, tmp_path):
    clean_env.setenv("GF_UE5_ROOT", str(tmp_path / "UE_X"))
    paths = config.FactoryPaths()
    assert paths.ue5_editor_cmd == tmp_path / "UE_X/Engine/Binaries/Linux/UnrealEditor-Cmd"
    assert paths.ue5_uat == tmp_path / "UE_X/Engine/Build/BatchFiles/RunUAT.sh"


def test_helper_libraries_are_where_the_debs_were_unpacked(clean_env):
    assert config.FactoryPaths().ue5_deps_lib.parts[-4:] == ("root", "usr", "lib", "x86_64-linux-gnu")


def test_import_checks_use_a_project_of_this_engine(clean_env):
    # ue5-staging was the old engine's project; gf must not go back to it
    assert config.FactoryPaths().ue5_staging.name != "ue5-staging"


def test_new_projects_name_this_engine():
    assert ue5_project._uproject("Keep", combat_module=True)["EngineAssociation"] == config.UE_VERSION


def test_import_check_project_names_this_engine(tmp_path):
    uproject = ue5_adapter.ensure_ue5_factory_project(tmp_path / "p")
    assert json.loads(uproject.read_text())["EngineAssociation"] == config.UE_VERSION


OLD = re.compile(r"UE[ _]?5\.8|5\.8\.4|\"5\.8\"|Unreal Engine 5\.8")


def test_no_code_or_guide_names_the_old_engine():
    roots = ["factory", "cli", "kits/ue5-aaa", "kits/ue5-3d-arpg", "kits/ue5-coastal-castle", "docs/guides", "AGENTS.md", "README.md", "README_zh.md"]
    files = []
    for r in roots:
        p = config.REPO_ROOT / r
        files += [p] if p.is_file() else [f for f in p.rglob("*") if f.suffix in {".py", ".md", ".sh", ".json", ".cs", ".h", ".cpp", ".ini"}]
    found = [f"{f.relative_to(config.REPO_ROOT)}:{n}" for f in files for n, line in enumerate(f.read_text(errors="ignore").splitlines(), 1) if OLD.search(line)]
    assert found == []


def test_mcp_settings_use_the_5_9_section_name():
    ini = ue5_project._editor_settings_ini()
    assert ini.startswith("[/Script/ModelContextProtocol.ModelContextProtocolSettings]")
    assert "ModelContextProtocolEngine" not in ini


def _old_project(root):
    root.mkdir()
    (root / "Old.uproject").write_text(json.dumps({"FileVersion": 3, "EngineAssociation": "5.8", "Modules": [{"Name": "Old"}]}, indent=2))
    (root / "Config").mkdir()
    (root / "Config/DefaultEditorPerProjectUserSettings.ini").write_text(
        "[/Script/ModelContextProtocolEngine.ModelContextProtocolSettings]\nServerPortNumber=8765\n"
    )
    return root


def test_upgrade_moves_a_project_to_this_engine(tmp_path):
    root = _old_project(tmp_path / "old")
    changes = ue5_project.upgrade_project(root)
    data = json.loads((root / "Old.uproject").read_text())
    assert data["EngineAssociation"] == config.UE_VERSION
    assert data["Modules"] == [{"Name": "Old"}]
    ini = (root / "Config/DefaultEditorPerProjectUserSettings.ini").read_text()
    assert ini.startswith("[/Script/ModelContextProtocol.ModelContextProtocolSettings]\nServerPortNumber=8765")
    assert changes == {"engine": ["5.8", config.UE_VERSION], "mcp_settings": True, "navigation": False}


def test_upgrade_twice_changes_nothing(tmp_path):
    root = _old_project(tmp_path / "old")
    ue5_project.upgrade_project(root)
    assert ue5_project.upgrade_project(root) == {"engine": None, "mcp_settings": False, "navigation": False}


def test_upgrade_command_builds_after(tmp_path, monkeypatch):
    from click.testing import CliRunner

    from cli import ue5_commands

    root = _old_project(tmp_path / "old")
    monkeypatch.setattr(ue5_commands, "editor_running", lambda p: False)
    monkeypatch.setattr(ue5_commands, "sync_overlay", lambda p: {})
    monkeypatch.setattr(ue5_commands, "build_ue5_project", lambda u: {"ok": True, "returncode": 0})
    res = CliRunner().invoke(ue5_commands.ue5_upgrade, [str(root)])
    assert res.exit_code == 0, res.output
    assert '"ok": true' in res.output and config.UE_VERSION in res.output


NAV = "[/Script/NavigationSystem.NavigationSystemV1]\nbWaitForAsyncLoadingBeforeBuildingNavigationAutomatically=False"


def test_new_projects_let_gf_bake_navigation_right_after_imports():
    # 5.9 locks navigation builds until every imported asset has compiled; gf bakes straight after its imports
    assert NAV in ue5_project._renderer_ini("Keep", "TP_ThirdPerson")


def test_upgrade_adds_the_navigation_setting_once(tmp_path):
    root = _old_project(tmp_path / "old")
    (root / "Config/DefaultEngine.ini").write_text("[/Script/Engine.Engine]\nX=1\n")
    ue5_project.upgrade_project(root)
    ue5_project.upgrade_project(root)
    text = (root / "Config/DefaultEngine.ini").read_text()
    assert text.startswith("[/Script/Engine.Engine]\nX=1\n")
    assert text.count(NAV) == 1
