"""Standalone ComfyUI HTTP client (zero external repo dependencies)."""
from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE = os.environ.get("COMFY_URL", "http://127.0.0.1:9091")


def _post(path: str, payload: dict) -> dict:
    req = urllib.request.Request(
        BASE + path,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
    )
    try:
        return json.loads(urllib.request.urlopen(req).read())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"ComfyUI {path} -> {e.code}: {e.read().decode()[:3000]}") from e


def upload_image(path: str, name: str | None = None) -> str:
    """Upload a local image into ComfyUI's input directory; returns the stored filename."""
    name = name or os.path.basename(path)
    boundary = uuid.uuid4().hex
    with open(path, "rb") as f:
        data = f.read()
    body = (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"overwrite\"\r\n\r\ntrue\r\n"
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{name}\"\r\n"
        f"Content-Type: application/octet-stream\r\n\r\n"
    ).encode() + data + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(
        BASE + "/upload/image",
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    return json.loads(urllib.request.urlopen(req).read())["name"]


def run(graph: dict, timeout: int = 3600, label: str = "") -> dict:
    """Submit a ComfyUI prompt graph and block until completion; returns its outputs dict."""
    pid = _post("/prompt", {"prompt": graph, "client_id": uuid.uuid4().hex})["prompt_id"]
    t0 = time.time()
    print(f"[comfy] {label} submitted {pid}", flush=True)
    while time.time() - t0 < timeout:
        time.sleep(3)
        h = json.loads(urllib.request.urlopen(f"{BASE}/history/{pid}").read())
        if pid not in h:
            continue
        st = h[pid].get("status", {})
        if st.get("status_str") == "error":
            msgs = [m for m in st.get("messages", []) if m[0] == "execution_error"]
            raise RuntimeError(f"ComfyUI error: {json.dumps(msgs)[:3000]}")
        if st.get("completed"):
            print(f"[comfy] {label} done in {time.time() - t0:.0f}s", flush=True)
            return h[pid]["outputs"]
    raise TimeoutError(f"prompt {pid} exceeded {timeout}s")
