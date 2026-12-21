"""Unit tests for factory.raw_index (raw source asset indexer & search)."""
from __future__ import annotations

from pathlib import Path

from factory import raw_index


def test_build_and_search_raw_index(tmp_path: Path):
    root = tmp_path / "Assets"
    env_dir = root / "enviroment" / "Factory_Dock_Metro_and_Military"
    env_dir.mkdir(parents=True)
    (env_dir / "Container Yard Environment Set.rar").write_bytes(b"Rar!" * 1024)
    (env_dir / "Container Yard Environment Set.png").write_bytes(b"PNG" * 16)

    char_dir = root / "character" / "机器人、科幻"
    char_dir.mkdir(parents=True)
    (char_dir / "SciFi_Mech_Boss.zip").write_bytes(b"PK" * 2048)

    anim_dir = root / "animation" / "GhostSamurai_Bundle"
    anim_dir.mkdir(parents=True)
    (anim_dir / "Katana_Combo_01.fbx").write_bytes(b"FBX" * 512)
    (anim_dir / "Katana_Run_IP.fbx").write_bytes(b"FBX" * 512)

    db = tmp_path / "raw_index.sqlite"
    meta = raw_index.build_index(root=root, db_path=db)
    assert meta["pack_count"] >= 3
    assert meta["file_count"] == 5

    # English search with normalized category alias ("environment" -> "enviroment") + preview pairing
    packs = raw_index.search_packs(["container"], category="environment", db_path=db)
    assert len(packs) == 1
    assert packs[0]["format"] == "rar"
    assert packs[0]["preview_path"].endswith("Container Yard Environment Set.png")

    # Chinese subcategory search
    zh_packs = raw_index.search_packs(["机器人"], db_path=db)
    assert len(zh_packs) == 1
    assert zh_packs[0]["name"] == "SciFi_Mech_Boss"

    # Unpacked folder pack + individual FBX file search
    anim_packs = raw_index.search_packs(["samurai"], category="animation", db_path=db)
    assert len(anim_packs) == 1
    assert anim_packs[0]["format"] == "folder"
    assert anim_packs[0]["file_count"] == 2

    fbx_files = raw_index.search_files(["katana", "run"], kind="animation", ext="fbx", db_path=db)
    assert len(fbx_files) == 1
    assert fbx_files[0]["name"] == "Katana_Run_IP.fbx"

    s = raw_index.stats(db_path=db)
    assert s["file_count"] == 5
    assert any(r["category"] == "environment" for r in s["packs_by_category"])
