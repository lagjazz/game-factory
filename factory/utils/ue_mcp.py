"""Minimal client for Unreal's official MCP server (tool-search mode).

The server exposes three tools only: list_toolsets, describe_toolset, call_tool. Any agent, including
a small local LLM, can drive the editor through `gf ue5-mcp` without holding hundreds of schemas in context.
"""
from __future__ import annotations

import json
from typing import Any

import httpx

from factory.adapters.ue5_project import MCP_PORT

PROTOCOL_VERSION = "2025-06-18"


class UnrealMCPError(RuntimeError):
    pass


def _parse_body(response: httpx.Response) -> dict:
    text = response.text.strip()
    if "text/event-stream" in response.headers.get("content-type", ""):
        data = [ln[5:].strip() for ln in text.splitlines() if ln.startswith("data:")]
        if not data:
            raise UnrealMCPError("Empty event stream from Unreal MCP")
        text = data[-1]
    return json.loads(text) if text else {}


class UnrealMCP:
    def __init__(self, url: str | None = None, timeout: float = 300.0) -> None:
        self.url = url or f"http://127.0.0.1:{MCP_PORT}/mcp"
        self._http = httpx.Client(timeout=timeout)
        self._headers = {"Accept": "application/json, text/event-stream"}
        self._id = 0
        self._initialize()

    def _initialize(self) -> None:
        self._rpc(
            "initialize",
            {"protocolVersion": PROTOCOL_VERSION, "capabilities": {}, "clientInfo": {"name": "gf", "version": "1"}},
        )
        self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def _send(self, payload: dict) -> httpx.Response:
        try:
            response = self._http.post(self.url, json=payload, headers=self._headers)
        except httpx.ConnectError as exc:
            raise UnrealMCPError(f"No Unreal MCP at {self.url}. Start the editor first: gf ue5-editor <project>") from exc
        session = response.headers.get("mcp-session-id")
        if session:
            self._headers["Mcp-Session-Id"] = session
        if response.status_code >= 400:
            raise UnrealMCPError(f"HTTP {response.status_code}: {response.text[:500]}")
        return response

    def _rpc(self, method: str, params: dict | None = None) -> dict:
        self._id += 1
        body = _parse_body(self._send({"jsonrpc": "2.0", "id": self._id, "method": method, "params": params or {}}))
        if "error" in body:
            raise UnrealMCPError(json.dumps(body["error"], ensure_ascii=False))
        return body.get("result", {})

    def tools(self) -> list[dict]:
        return self._rpc("tools/list").get("tools", [])

    def tool(self, name: str, arguments: dict[str, Any] | None = None) -> str:
        result = self._rpc("tools/call", {"name": name, "arguments": arguments or {}})
        text = "\n".join(c.get("text", "") for c in result.get("content", []) if c.get("type") == "text")
        if result.get("isError"):
            raise UnrealMCPError(text)
        return text
