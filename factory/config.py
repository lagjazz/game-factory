"""Centralized, portable path and service configuration for Local Game Factory.

Loads optional `.env` from the repository root so local deployments can point to
any storage volume or app directory without hardcoding personal paths in source code.
"""
from __future__ import annotations

import os
import sys
from dataclasses import dataclass, field
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def _load_dotenv(env_path: Path) -> None:
    if not env_path.exists():
        return
    for raw in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


_load_dotenv(REPO_ROOT / ".env")


def _env_path(key: str, default: Path) -> Path:
    val = os.environ.get(key)
    return Path(val).expanduser() if val else default


def _default_data_root() -> Path:
    return _env_path("GF_DATA_ROOT", REPO_ROOT / "data")


def _default_apps_root() -> Path:
    return _env_path("GF_APPS_ROOT", Path.home() / "apps")


# The Unreal Engine gf drives. Moving to another version: build it, change these two lines, see guide 02.
UE_VERSION = "5.9"
UE_DIR = "UE_5.9_src"  # built from source under the apps folder


def _ue_root() -> Path:
    return _env_path("GF_UE5_ROOT", _default_apps_root() / UE_DIR)


@dataclass(frozen=True)
class FactoryPaths:
    repo_root: Path = field(default_factory=lambda: REPO_ROOT)
    data_root: Path = field(default_factory=_default_data_root)
    apps_root: Path = field(default_factory=_default_apps_root)
    # bought and downloaded models, effects and sounds (never in git)
    asset_library: Path = field(default_factory=lambda: _env_path("GF_ASSET_LIBRARY", _default_apps_root() / "asset-library"))
    raw_assets_root: Path = field(default_factory=lambda: _env_path("GF_RAW_ASSETS_ROOT", Path("/mnt/mybook/Assets")))
    raw_assets_index: Path = field(default_factory=lambda: _env_path("GF_RAW_ASSETS_INDEX", _default_data_root() / "raw_assets_index.sqlite"))
    hf_cache: Path = field(default_factory=lambda: _env_path("HF_HOME", _default_data_root() / "hf_cache"))

    # Python runtimes
    factory_python: Path = field(default_factory=lambda: _env_path("GF_FACTORY_PYTHON", Path(sys.executable)))
    rig_env_python: Path = field(default_factory=lambda: _env_path("GF_RIG_PYTHON", Path.home() / "apps/rig-env/bin/python"))
    skintokens_python: Path = field(default_factory=lambda: _env_path("GF_SKINTOKENS_PYTHON", _default_apps_root() / "SkinTokens/.venv/bin/python"))
    comfy_env_python: Path = field(default_factory=lambda: _env_path("GF_COMFY_PYTHON", Path.home() / "apps/comfy-env/bin/python"))

    # Local 3D / Rigging / Engine binaries & apps
    comfy_dir: Path = field(default_factory=lambda: _env_path("GF_COMFY_DIR", Path.home() / "apps/ComfyUI"))
    blender_bin: Path = field(default_factory=lambda: _env_path("GF_BLENDER_BIN", _default_apps_root() / "blender/blender-5.3.0/blender"))
    blender_lib: Path = field(default_factory=lambda: _env_path("GF_BLENDER_LIB", _default_apps_root() / "blender/blender-5.3.0/lib"))
    godot_bin: Path = field(default_factory=lambda: _env_path("GF_GODOT_BIN", _default_apps_root() / "godot/godot"))
    ue5_root: Path = field(default_factory=_ue_root)
    ue5_editor_cmd: Path = field(default_factory=lambda: _env_path("GF_UE5_EDITOR_CMD", _ue_root() / "Engine/Binaries/Linux/UnrealEditor-Cmd"))
    ue5_uat: Path = field(default_factory=lambda: _env_path("GF_UE5_UAT", _ue_root() / "Engine/Build/BatchFiles/RunUAT.sh"))
    # libXi, libXcursor, libXrandr, libXfixes unpacked from their debs (no sudo on this host)
    ue5_deps_lib: Path = field(default_factory=lambda: _env_path("GF_UE5_DEPS_LIB", _default_apps_root() / "ue-deps/root/usr/lib/x86_64-linux-gnu"))
    # the small project ue5-verify imports into (ue5-staging was the old engine's, now deleted)
    ue5_staging: Path = field(default_factory=lambda: _env_path("GF_UE5_STAGING", _default_data_root() / f"ue{UE_VERSION.replace('.', '')}-import"))

    mia_dir: Path = field(default_factory=lambda: _env_path("GF_MIA_DIR", _default_apps_root() / "Make-It-Animatable"))
    mia_script: Path = field(default_factory=lambda: _env_path("GF_MIA_SCRIPT", _default_apps_root() / "Make-It-Animatable/mia_rig.py"))
    skintokens_dir: Path = field(default_factory=lambda: _env_path("GF_SKINTOKENS_DIR", _default_apps_root() / "SkinTokens"))
    unirig_dir: Path = field(default_factory=lambda: _env_path("GF_UNIRIG_DIR", _default_apps_root() / "UniRig"))
    unirig_script: Path = field(default_factory=lambda: _env_path("GF_UNIRIG_SCRIPT", _default_apps_root() / "UniRig/unirig_rig.py"))
    espalier_dir: Path = field(default_factory=lambda: _env_path("GF_ESPALIER_DIR", _default_apps_root() / "espalier"))
    triposg_dir: Path = field(default_factory=lambda: _env_path("GF_TRIPOSG_DIR", _default_apps_root() / "TripoSG"))

    # Optional asset libraries & specialty pipelines
    mixamo_raw_dir: Path = field(default_factory=lambda: _env_path("GF_MIXAMO_RAW_DIR", _default_data_root() / "motionlib/mixamo/raw"))
    dinov3_dir: Path = field(default_factory=lambda: _env_path("GF_DINOV3_DIR", Path.home() / "apps/ComfyUI/models/facebook/dinov3-vitl16-pretrain-lvd1689m"))
    pixel_splat_dir: Path = field(default_factory=lambda: _env_path("GF_PIXEL_SPLAT_DIR", _default_apps_root() / "pixelart-gaussiansplat"))
    cutscene_pipeline_dir: Path = field(default_factory=lambda: _env_path("GF_CUTSCENE_DIR", _default_apps_root() / "cutscene-studio"))
    normply_script: Path = field(default_factory=lambda: _env_path("GF_NORMPLY_SCRIPT", _default_apps_root() / "espalier/tools/normply.py"))
    uvprep_script: Path = field(default_factory=lambda: _env_path("GF_UVPREP_SCRIPT", _default_apps_root() / "espalier/tools/uvprep.py"))

    # P0 CLI tools
    requad_bin: Path = field(default_factory=lambda: _env_path("GF_REQUAD_BIN", _default_data_root() / "tools/requad"))
    quadwild_bin: Path = field(default_factory=lambda: _env_path("GF_QUADWILD_BIN", _default_data_root() / "tools/quadwild"))
    quadwild_dir: Path = field(default_factory=lambda: _env_path("GF_QUADWILD_DIR", _default_data_root() / "tools/quadwild-bimdf"))
    toktx_bin: Path = field(default_factory=lambda: _env_path("GF_TOKTX_BIN", _default_data_root() / "tools/ktx/bin/toktx"))
    npm_bin_dir: Path = field(default_factory=lambda: _env_path("GF_NPM_BIN_DIR", _default_apps_root() / "webkit/node_modules/.bin"))

    # Service endpoints
    comfy_url: str = field(default_factory=lambda: os.environ.get("COMFY_URL", "http://127.0.0.1:9091"))
    strata_url: str = field(default_factory=lambda: os.environ.get("STRATA_URL", "http://127.0.0.1:8000"))

    # Cross-process GPU0 mutex lock
    gpu0_lock: Path = field(default_factory=lambda: _env_path("GF_GPU0_LOCK", _default_data_root() / "cache/gpu0.lock"))

    @property
    def gpu0_lock_file(self) -> Path:
        return self.gpu0_lock

    @property
    def comfyui_url(self) -> str:
        return self.comfy_url

    @property
    def gltf_transform_bin(self) -> Path:
        return self.npm_bin_dir / "gltf-transform"

    @property
    def gltfpack_bin(self) -> Path:
        return self.npm_bin_dir / "gltfpack"

    @property
    def comfy_output_dir(self) -> Path:
        return self.comfy_dir / "output"

    @property
    def registry_path(self) -> Path:
        return self.data_root / "registry/manifest.json"

    @property
    def sound_library(self) -> Path:
        """The combat sound set every game draws from (gf sfx-set / sfx-carve write here)."""
        return self.asset_library / "ready/sounds/combat"

    @property
    def staging_dir(self) -> Path:
        return self.data_root / "staging"

    @property
    def projects_dir(self) -> Path:
        return self.data_root / "projects"

    def tool_env(self, gpu_id: str | None = None) -> dict[str, str]:
        env = runtime_env()
        if gpu_id is not None:
            env["CUDA_VISIBLE_DEVICES"] = str(gpu_id)
        return env

    @property
    def cache_dir(self) -> Path:
        return self.data_root / "cache"


PATHS = FactoryPaths()


def runtime_env() -> dict[str, str]:
    """Environment dict with PATH/HF_HOME/cache dirs safely pointing to data_root."""
    env = os.environ.copy()
    extra_path = [
        str(PATHS.npm_bin_dir),
        str(PATHS.toktx_bin.parent),
        str(PATHS.data_root / "tools"),
    ]
    env["PATH"] = ":".join(extra_path) + ":" + env.get("PATH", "")
    env["HF_HOME"] = str(PATHS.hf_cache)
    env["XDG_CACHE_HOME"] = str(PATHS.cache_dir / "xdg")
    env["TMPDIR"] = str(PATHS.cache_dir / "tmp")
    Path(env["TMPDIR"]).mkdir(parents=True, exist_ok=True)
    return env
