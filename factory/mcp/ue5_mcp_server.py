"""Game Factory UE 5.8 MCP Server (Stdio JSON-RPC 2.0, Headless + GPU Vulkan Ready).

Works on headless Linux with automatic RAM OOM protection:
  - ue5_health_and_memory: check UE 5.8, Vulkan/NVML GPU readiness, and live RAM/Swap
  - ue5_import_glb: import any Game Factory GLB into /Game/Factory/{Props|Characters}
  - ue5_run_python: execute UE 5.8 Python scene/asset scripting (GPU Vulkan or -NullRHI fallback)
  - ue5_list_content: list all .uasset and .umap files in the UE5 staging project
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from factory.adapters.ue5_adapter import (
    check_ue5_gpu_readiness,
    ensure_ue5_factory_project,
    run_ue5_python,
    verify_glb_in_ue5,
)
from factory.config import PATHS

TOOLS = [
    {
        "name": "ue5_health_and_memory",
        "description": "Check UE 5.8 installation, NVIDIA Vulkan/NVML GPU readiness, and live system RAM/Swap headroom.",
        "inputSchema": {"type": "object", "properties": {}, "required": []},
    },
    {
        "name": "ue5_import_glb",
        "description": "Import a local GLB/FBX asset into UE 5.8 GameFactoryUE5 project as .uasset and audit geometry/materials.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "asset_id": {"type": "string"},
                "glb_path": {"type": "string"},
                "is_skeletal": {"type": "boolean", "default": False},
            },
            "required": ["asset_id", "glb_path"],
        },
    },
    {
        "name": "ue5_run_python",
        "description": "Execute a Python script inside UE 5.8 UnrealEditor-Cmd with RAM OOM guard (supports native GPU Vulkan or -NullRHI).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "code": {"type": "string", "description": "Python code using `import unreal`"},
                "use_gpu": {"type": "boolean", "default": False},
                "min_free_ram_gb": {"type": "number", "default": 6.0},
            },
            "required": ["code"],
        },
    },
    {
        "name": "ue5_list_content",
        "description": "List all .uasset and .umap files currently built inside the GameFactoryUE5 project.",
        "inputSchema": {"type": "object", "properties": {}, "required": []},
    },
]


def _handle_tool_call(name: str, args: dict) -> dict:
    if name == "ue5_health_and_memory":
        return check_ue5_gpu_readiness()
    if name == "ue5_import_glb":
        asset_id = str(args["asset_id"])
        glb = Path(args["glb_path"])
        is_skel = bool(args.get("is_skeletal", False))
        rep = PATHS.data_root / "ue5-staging" / f"{asset_id}_mcp_report.json"
        return verify_glb_in_ue5(asset_id, glb, rep, is_skeletal=is_skel)
    if name == "ue5_run_python":
        code = str(args["code"])
        use_gpu = bool(args.get("use_gpu", False))
        min_ram = float(args.get("min_free_ram_gb", 6.0))
        log_p = PATHS.data_root / "cache/ue5_mcp_exec.log"
        return run_ue5_python(code, log_p, use_gpu=use_gpu, min_free_ram_gb=min_ram)
    if name == "ue5_list_content":
        uproj = ensure_ue5_factory_project()
        content_dir = uproj.parent / "Content"
        assets = sorted(str(p.relative_to(content_dir)) for p in content_dir.rglob("*.uasset"))
        maps = sorted(str(p.relative_to(content_dir)) for p in content_dir.rglob("*.umap"))
        return {"project": str(uproj), "maps": maps, "assets": assets}
    raise ValueError(f"Unknown tool: {name}")


def _send(msg: dict) -> None:
    sys.stdout.write(json.dumps(msg, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def main() -> None:
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError:
            continue
        rid = req.get("id")
        method = req.get("method", "")
        params = req.get("params") or {}

        if method == "initialize":
            _send({
                "jsonrpc": "2.0",
                "id": rid,
                "result": {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "ue5-game-factory", "version": "1.0.0"},
                },
            })
        elif method == "notifications/initialized":
            continue
        elif method == "tools/list":
            _send({"jsonrpc": "2.0", "id": rid, "result": {"tools": TOOLS}})
        elif method == "tools/call":
            tname = params.get("name", "")
            targs = params.get("arguments") or {}
            try:
                out = _handle_tool_call(tname, targs)
                _send({
                    "jsonrpc": "2.0",
                    "id": rid,
                    "result": {"content": [{"type": "text", "text": json.dumps(out, indent=2, ensure_ascii=False)}]},
                })
            except Exception as exc:
                _send({
                    "jsonrpc": "2.0",
                    "id": rid,
                    "result": {"isError": True, "content": [{"type": "text", "text": f"ERROR: {exc}"}]},
                })
        elif rid is not None:
            _send({"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"Method not found: {method}"}})


if __name__ == "__main__":
    main()
