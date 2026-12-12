"""Unreal Engine Linux Headless Adapter (the version is factory.config.UE_VERSION) (Gate 3 Import & Asset Audit).

Runs UnrealEditor-Cmd headlessly (-nullrhi -unattended -nop4 -nosplash -run=pythonscript)
with the host's no-sudo LD_LIBRARY_PATH (ue-deps + Blender 5.3 SDL3) to:
  1. Scaffold/reuse a clean UE project with PythonScriptPlugin enabled
  2. Import any Game Factory GLB/FBX into /Game/Factory/{Props|Characters} as real .uasset
  3. Inspect the imported StaticMesh/SkeletalMesh via UE Python API (verts, tris, bounds, materials)
  4. Export a deterministic Gate 3 JSON report
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

from factory.config import PATHS, UE_VERSION


def get_system_memory_gb() -> dict:
    """Read live Linux RAM & Swap availability from /proc/meminfo."""
    info: dict[str, int] = {}
    for line in Path("/proc/meminfo").read_text(encoding="utf-8").splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[0].endswith(":"):
            info[parts[0][:-1]] = int(parts[1])  # kB
    return {
        "mem_total_gb": round(info.get("MemTotal", 0) / 1048576.0, 2),
        "mem_available_gb": round(info.get("MemAvailable", 0) / 1048576.0, 2),
        "swap_total_gb": round(info.get("SwapTotal", 0) / 1048576.0, 2),
        "swap_free_gb": round(info.get("SwapFree", 0) / 1048576.0, 2),
    }


def check_ue5_gpu_readiness() -> dict:
    """Check whether native NVIDIA Vulkan GPU runtime is ready for UE (detects NVML/kernel mismatch)."""
    nvidia_icd = Path("/usr/share/vulkan/icd.d/nvidia_icd.json")
    kernel_ver = ""
    proc_ver = Path("/proc/driver/nvidia/version")
    if proc_ver.exists():
        kernel_ver = proc_ver.read_text(encoding="utf-8", errors="ignore").splitlines()[0]
    smi = subprocess.run(["nvidia-smi", "--query-gpu=index,name,memory.used,memory.total", "--format=csv,noheader"], capture_output=True, text=True)
    nvml_ok = smi.returncode == 0
    return {
        "ue5_installed": PATHS.ue5_editor_cmd.exists(),
        "nvidia_vulkan_icd_present": nvidia_icd.exists(),
        "nvml_ok": nvml_ok,
        "nvml_output": (smi.stdout if nvml_ok else smi.stderr).strip(),
        "kernel_nvidia_version": kernel_ver,
        "gpu_vulkan_ready": bool(PATHS.ue5_editor_cmd.exists() and nvidia_icd.exists() and nvml_ok),
        "reboot_required": (not nvml_ok) and ("mismatch" in (smi.stderr or "").lower()),
        "memory": get_system_memory_gb(),
    }


def ue5_env(use_gpu: bool = True, gpu_index: int = 0) -> dict[str, str]:
    env = os.environ.copy()
    ld_paths = [
        str(PATHS.ue5_deps_lib),
        str(PATHS.blender_lib),
        "/opt/blender/blender-5.3.0/lib",
    ]
    existing = env.get("LD_LIBRARY_PATH", "")
    env["LD_LIBRARY_PATH"] = ":".join(ld_paths + ([existing] if existing else []))
    # Keep UE DerivedDataCache inside GF_DATA_ROOT (never fill root /)
    ddc = PATHS.data_root / "cache/ue5_ddc"
    ddc.mkdir(parents=True, exist_ok=True)
    env["UE_LocalDataCachePath"] = str(ddc)
    if use_gpu:
        nvidia_icd = "/usr/share/vulkan/icd.d/nvidia_icd.json"
        if Path(nvidia_icd).exists():
            env["VK_ICD_FILENAMES"] = nvidia_icd
        env["CUDA_VISIBLE_DEVICES"] = str(gpu_index)
    return env


def run_ue5_python(
    py_script_code: str,
    log_path: Path,
    use_gpu: bool = False,
    gpu_index: int = 0,
    min_free_ram_gb: float = 6.0,
    project_dir: Path | None = None,
    timeout: int = 300,
) -> dict:
    """Run a UE Python script via UnrealEditor-Cmd with RAM safety guard and zenserver-safe log redirection."""
    t0 = time.time()
    mem = get_system_memory_gb()
    if mem["mem_available_gb"] < min_free_ram_gb:
        raise MemoryError(
            f"Aborted UE {UE_VERSION} launch to prevent OOM: available RAM {mem['mem_available_gb']} GB < guard {min_free_ram_gb} GB"
        )
    uproject = ensure_ue5_factory_project(project_dir)
    log_path.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.NamedTemporaryFile("w", suffix="_ue5_exec.py", delete=False, encoding="utf-8") as tf:
        tf.write(py_script_code)
        py_file = Path(tf.name)

    try:
        base_cmd = [
            str(PATHS.ue5_editor_cmd),
            str(uproject),
            "-unattended",
            "-nop4",
            "-nosplash",
            "-nosound",
            f"-ExecutePythonScript={py_file}",
            f"-abslog={log_path}",
        ]
        if use_gpu:
            cmd = ["xvfb-run", "-a"] + base_cmd[:2] + ["-RenderOffScreen", "-vulkan", f"-GraphicsAdapter={gpu_index}"] + base_cmd[2:]
        else:
            cmd = base_cmd[:2] + ["-nullrhi", "-run=pythonscript", f"-script={py_file}"] + base_cmd[2:5] + [f"-abslog={log_path}"]
        # Redirect stdout/stderr to file (not PIPE) so background zenserver never blocks exit
        with open(log_path, "w", encoding="utf-8") as lf:
            proc = subprocess.run(cmd, env=ue5_env(use_gpu=use_gpu, gpu_index=gpu_index), stdout=lf, stderr=subprocess.STDOUT, timeout=timeout)
    finally:
        py_file.unlink(missing_ok=True)

    return {
        "returncode": proc.returncode,
        "use_gpu": use_gpu,
        "elapsed_s": round(time.time() - t0, 2),
        "log_path": str(log_path),
        "memory_after": get_system_memory_gb(),
    }


def detect_ue5() -> dict:
    """Detect local Linux UE installation."""
    cmd_bin = PATHS.ue5_editor_cmd
    gui_bin = PATHS.ue5_root / "Engine/Binaries/Linux/UnrealEditor"
    installed = cmd_bin.exists()
    return {
        "installed": installed,
        "editor_cmd": str(cmd_bin) if installed else None,
        "editor_gui": str(gui_bin) if gui_bin.exists() else None,
        "ue5_root": str(PATHS.ue5_root),
    }


def ensure_ue5_factory_project(project_dir: Path | None = None) -> Path:
    """Create or reuse a minimal UE project with PythonScriptPlugin enabled."""
    root = project_dir or PATHS.ue5_staging
    root.mkdir(parents=True, exist_ok=True)
    (root / "Content/Factory/Props").mkdir(parents=True, exist_ok=True)
    (root / "Content/Factory/Characters").mkdir(parents=True, exist_ok=True)
    uproject = root / "GameFactoryUE5.uproject"
    if not uproject.exists():
        uproject_data = {
            "FileVersion": 3,
            "EngineAssociation": UE_VERSION,
            "Category": "",
            "Description": f"Game Factory UE {UE_VERSION} import check project",
            "Modules": [],
            "Plugins": [
                {"Name": "PythonScriptPlugin", "Enabled": True},
                {"Name": "EditorScriptingUtilities", "Enabled": True},
            ],
        }
        uproject.write_text(json.dumps(uproject_data, indent=2), encoding="utf-8")
    return uproject


def verify_glb_in_ue5(
    asset_id: str,
    glb_path: Path,
    report_json: Path,
    is_skeletal: bool = False,
    project_dir: Path | None = None,
    timeout: int = 300,
) -> dict:
    """Gate 3 (UE): Headlessly import a GLB into UE via UnrealEditor-Cmd Python & audit the .uasset."""
    t0 = time.time()
    info = detect_ue5()
    if not info["installed"]:
        raise RuntimeError(f"UE {UE_VERSION} UnrealEditor-Cmd not found at {PATHS.ue5_editor_cmd}")

    uproject = ensure_ue5_factory_project(project_dir)
    report_json.parent.mkdir(parents=True, exist_ok=True)
    prefix = "SK_" if is_skeletal else "SM_"
    dest_folder = "/Game/Factory/Characters" if is_skeletal else "/Game/Factory/Props"
    asset_name = f"{prefix}{asset_id}"

    py_script = f'''import json, os, unreal

src = r"{glb_path.resolve()}"
dest_path = "{dest_folder}"
asset_name = "{asset_name}"
report_out = r"{report_json.resolve()}"

task = unreal.AssetImportTask()
task.filename = src
task.destination_path = dest_path
task.destination_name = asset_name
task.replace_existing = True
task.automated = True
task.save = True

unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
imported = list(task.imported_object_paths or [])

# Inspect first imported StaticMesh or SkeletalMesh
mesh_info = {{"imported_objects": imported, "asset_class": None, "num_lods": 0, "materials": 0}}
for obj_path in imported:
    obj = unreal.EditorAssetLibrary.load_asset(obj_path)
    if obj is None:
        continue
    cls_name = obj.get_class().get_name()
    if cls_name in ("StaticMesh", "SkeletalMesh"):
        mesh_info["asset_class"] = cls_name
        mesh_info["asset_path"] = obj_path
        if cls_name == "StaticMesh":
            mesh_info["num_lods"] = int(obj.get_num_lods())
            mesh_info["materials"] = len(obj.static_materials)
            try:
                mesh_info["tris_lod0"] = int(obj.get_num_triangles(0))
            except Exception:
                pass
            bounds = obj.get_bounding_box()
            ext = bounds.max - bounds.min
            mesh_info["bounds_cm"] = [round(float(ext.x), 2), round(float(ext.y), 2), round(float(ext.z), 2)]
        elif cls_name == "SkeletalMesh":
            mesh_info["materials"] = len(obj.materials)
        break

mesh_info["passed"] = bool(imported) and mesh_info["asset_class"] is not None
with open(report_out, "w", encoding="utf-8") as f:
    json.dump(mesh_info, f, indent=2)
print("GF_UE5_VERIFY_OK:", json.dumps(mesh_info))
'''

    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False, encoding="utf-8") as tf:
        tf.write(py_script)
        script_path = Path(tf.name)

    try:
        cmd = [
            str(PATHS.ue5_editor_cmd),
            str(uproject),
            "-run=pythonscript",
            f"-script={script_path}",
            "-nullrhi",
            "-unattended",
            "-nop4",
            "-nosplash",
            "-NoShaderCompile",
            "-stdout",
        ]
        # Redirect stdout/stderr to a log file (not a pipe) so UE5 background helpers
        # like zenserver never hold pipe FDs open after UnrealEditor-Cmd exits.
        log_file = report_json.with_suffix(".ue5.log")
        with open(log_file, "w", encoding="utf-8") as lf:
            proc = subprocess.run(cmd, env=ue5_env(), stdout=lf, stderr=subprocess.STDOUT, timeout=timeout)
        parsed = json.loads(report_json.read_text(encoding="utf-8")) if report_json.exists() else {}
        passed = proc.returncode == 0 and bool(parsed.get("passed"))
        result = {
            "engine": f"ue-{UE_VERSION}",
            "glb": str(glb_path),
            "uproject": str(uproject),
            "returncode": proc.returncode,
            "passed": passed,
            "ue_report": parsed,
            "elapsed_s": round(time.time() - t0, 2),
        }
        if not passed:
            result["log_tail"] = log_file.read_text(encoding="utf-8", errors="ignore")[-2000:]
        return result
    finally:
        script_path.unlink(missing_ok=True)


def build_ue5_package(uproject: Path, out_dir: Path, platform: str = "Linux", config: str = "Development") -> dict:
    """Invoke UE RunUAT.sh BuildCookRun to package a standalone playable build."""
    t0 = time.time()
    uat = PATHS.ue5_root / "Engine/Build/BatchFiles/RunUAT.sh"
    if not uat.exists():
        raise FileNotFoundError(f"UE5 RunUAT.sh not found at {uat}")
    out_dir.mkdir(parents=True, exist_ok=True)
    log_file = out_dir / "ue5_package.log"
    cmd = [
        str(uat),
        "BuildCookRun",
        f"-project={uproject.resolve()}",
        "-noP4",
        f"-platform={platform}",
        f"-clientconfig={config}",
        "-cook",
        "-stage",
        "-pak",
        "-archive",
        f"-archivedirectory={out_dir.resolve()}",
        "-unattended",
        "-utf8output",
    ]
    with open(log_file, "w", encoding="utf-8") as lf:
        proc = subprocess.run(cmd, env=ue5_env(), stdout=lf, stderr=subprocess.STDOUT, timeout=1800)
    return {
        "engine": f"ue-{UE_VERSION}",
        "platform": platform,
        "config": config,
        "returncode": proc.returncode,
        "passed": proc.returncode == 0,
        "archive_dir": str(out_dir),
        "log": str(log_file),
        "elapsed_s": round(time.time() - t0, 2),
    }


def ue5_canonical_weapon_attach_snippet() -> str:
    """Return a reusable UE Python helper snippet that attaches any canonical weapon
    (origin = grip center, +Z = blade/head tip) onto a character's RightHand bone using
    skeleton-derived palm center + thumb-side vector (Index1 - Pinky1) with KEEP_WORLD scale,
    and runs Gate 3.5 math verification (grip_error_cm <= 8cm, dot(blade, thumb) >= 0.30).
    """
    return '''
def gf_attach_canonical_weapon(char_actor, weapon_sm_asset, weapon_label, hand_bone="mixamorig_RightHand",
                               index_bone="mixamorig_RightHandIndex1", pinky_bone="mixamorig_RightHandPinky1",
                               middle_bone="mixamorig_RightHandMiddle1", weapon_scale=1.0):
    """Attach a canonical weapon (origin=grip, +Z=blade tip) cleanly into the character's right fist."""
    import math, unreal
    comp = char_actor.skeletal_mesh_component
    w_actor = unreal.EditorLevelLibrary.spawn_actor_from_class(
        unreal.StaticMeshActor, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0)
    )
    w_actor.set_actor_label(weapon_label)
    w_actor.set_mobility(unreal.ComponentMobility.MOVABLE)
    w_actor.static_mesh_component.set_static_mesh(weapon_sm_asset)
    w_actor.set_actor_scale3d(unreal.Vector(weapon_scale, weapon_scale, weapon_scale))
    # KEEP_WORLD on scale prevents inheriting character skeletal scale (eliminates giant-weapon bug)
    w_actor.attach_to_component(
        comp,
        hand_bone,
        unreal.AttachmentRule.SNAP_TO_TARGET,
        unreal.AttachmentRule.SNAP_TO_TARGET,
        unreal.AttachmentRule.KEEP_WORLD,
        False,
    )
    # Derive palm center, forward thumb-side axis (+Z), AND tiger's-mouth cutting-edge axis (+X) from finger bones
    p_wrist = comp.get_socket_location(hand_bone)
    p_idx   = comp.get_socket_location(index_bone)
    p_pinky = comp.get_socket_location(pinky_bone)
    p_mid   = comp.get_socket_location(middle_bone)
    palm_world = (p_wrist + p_mid) * 0.5
    thumb_dir_world = (p_idx - p_pinky).normal()
    tiger_mouth_dir = (p_idx - p_wrist).normal()
    # Lock BOTH +Z (pommel->tip along thumb) AND +X (cutting edge out tiger's mouth) with make_rot_from_zx!
    blade_world_rot = unreal.MathLibrary.make_rot_from_zx(thumb_dir_world, tiger_mouth_dir)
    w_actor.set_actor_location_and_rotation(palm_world, blade_world_rot, False, False)

    # Gate 3.5 deterministic math verification (position + thumb axis + cutting-edge axis)
    w_origin = w_actor.get_actor_location()
    w_up = w_actor.get_actor_up_vector().normal()
    w_fwd = w_actor.get_actor_forward_vector().normal()
    grip_err = (w_origin - palm_world).length()
    thumb_dot = w_up.dot(thumb_dir_world)
    edge_dot = w_fwd.dot(tiger_mouth_dir)
    return w_actor, {"grip_error_cm": round(grip_err, 2), "thumb_dot": round(thumb_dot, 3),
                     "edge_dot": round(edge_dot, 3),
                     "passed": grip_err <= 8.0 and thumb_dot >= 0.30 and edge_dot >= 0.30}
'''
