"""gf ue-export: where a pack's assets land in the throw-away project (the Unreal half is checked on real packs)."""
import json
from pathlib import Path

import pytest

from factory.workers import ue_export


def _write(root: Path, *rels: str) -> Path:
    for rel in rels:
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_bytes(b"x")
    return root


def test_a_marketplace_folder_goes_under_its_own_name(tmp_path):
    src = _write(tmp_path / "Launcher", "Anims/Fire.uasset")
    game = ue_export.stage(src, tmp_path / "proj")
    assert game == "/Game/Launcher"
    assert (tmp_path / "proj/Content/Launcher/Anims/Fire.uasset").exists()


def test_a_project_copies_its_content_and_can_be_mounted_under_a_folder(tmp_path):
    src = _write(tmp_path / "Pack", "Content/Mannequins/Anims/Idle.uasset", "Pack.uproject", "Saved/x.log")
    assert ue_export.stage(src, tmp_path / "p1") == "/Game"
    assert (tmp_path / "p1/Content/Mannequins/Anims/Idle.uasset").exists()
    assert ue_export.stage(src / "Content", tmp_path / "p2", under="/Characters/") == "/Game/Characters"
    assert (tmp_path / "p2/Content/Characters/Mannequins/Anims/Idle.uasset").exists()


def test_a_folder_without_unreal_assets_is_refused(tmp_path):
    with pytest.raises(FileNotFoundError, match="uasset"):
        ue_export.stage(_write(tmp_path / "Fbx", "a.fbx"), tmp_path / "proj")
    with pytest.raises(FileNotFoundError):
        ue_export.stage(tmp_path / "missing", tmp_path / "proj")


def test_the_editor_job_and_its_report(tmp_path, monkeypatch):
    from factory.adapters import ue5_adapter

    src = _write(tmp_path / "CoverAnimsetPro", "Animations/InPlace/Peek.uasset")
    seen = {}

    def fake(code, log, project_dir, timeout):
        job = json.loads(code.split("JOB = json.loads(", 1)[1].split(")\n", 1)[0][1:-1])
        seen.update(job, project=project_dir)
        Path(job["report"]).write_text(json.dumps({"done": [{"asset": "/Game/CoverAnimsetPro/Animations/InPlace/Peek"}],
                                                   "failed": [], "skeletons": {"/Game/UE4_Mannequin/Skeleton": 1}}))
        return {"returncode": 0}

    monkeypatch.setattr(ue5_adapter, "run_ue5_python", fake)
    out = ue_export.export(src, tmp_path / "out", match="*Peek*", work_root=tmp_path / "work")
    assert seen["root"] == "/Game/CoverAnimsetPro" and seen["match"] == "*peek*" and seen["meshes"] is False
    assert out["exported"] == 1 and out["skeletons"] == {"/Game/UE4_Mannequin/Skeleton": 1}
    assert not seen["project"].exists()  # the copy is removed afterwards


def test_no_report_means_unreal_failed(tmp_path, monkeypatch):
    from factory.adapters import ue5_adapter

    monkeypatch.setattr(ue5_adapter, "run_ue5_python", lambda *a, **k: {"returncode": 3})
    with pytest.raises(RuntimeError, match="exit 3"):
        ue_export.export(_write(tmp_path / "L", "a.uasset"), tmp_path / "out", work_root=tmp_path / "work")
