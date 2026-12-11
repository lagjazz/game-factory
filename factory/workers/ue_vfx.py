"""Niagara effect from a JSON spec: copy an engine template and change a few numbers, through Unreal's own MCP."""
from __future__ import annotations

import json
from typing import Any, Callable

TOOLSET = "NiagaraToolsets.NiagaraToolset_System"
Call = Callable[[str, dict[str, Any]], Any]


class VfxError(ValueError):
    """The spec names something that is not in the effect."""


def _ref(system: str, emitter: str, script: str = "", module: str = "", inputs: list[str] | None = None) -> dict[str, Any]:
    return {
        "system": {"refPath": system},
        "emitterName": emitter,
        "scriptName": script,
        "moduleName": module,
        "rendererIndex": -1,
        "inputNameStack": inputs or [],
    }


def script_of(topology: Any, module: str) -> str | None:
    """Find which of an emitter's script stacks holds a module."""
    if isinstance(topology, dict):
        name = topology.get("scriptName")
        if name and f'"moduleName": "{module}"' in json.dumps(topology):
            return name
        topology = list(topology.values())
    if isinstance(topology, list):
        for item in topology:
            found = script_of(item, module)
            if found:
                return found
    return None


def new_value(old: dict[str, Any], value: Any) -> dict[str, Any]:
    """Same type as the current value, new numbers. Scalars go in {"value"}, lists in x/y/z/w or r/g/b/a order."""
    current = old["value"]
    if isinstance(value, list):
        if len(value) != len(current):
            raise VfxError(f"expected {len(current)} numbers ({', '.join(current)}), got {len(value)}")
        return {**old, "value": dict(zip(current, value))}
    if set(current) != {"value"}:
        raise VfxError(f"expected {len(current)} numbers, got one")
    return {**old, "value": {"value": value}}


def apply(call: Call, system: str, spec: dict[str, Any]) -> list[str]:
    """Apply spec["remove"] and spec["set"] to an existing Niagara system. Returns what was changed."""
    changed = []
    summary = call("GetSystemSummary", {"System": {"refPath": system}})
    have = [e["emitterName"] for e in summary["emitters"]]
    for emitter in spec.get("remove", []):
        if emitter in have:
            call("RemoveEmitter", {"emitterToRemove": _ref(system, emitter)})
            changed.append(f"removed {emitter}")
    for emitter, settings in spec.get("set", {}).items():
        if emitter not in have:
            raise VfxError(f"no emitter {emitter!r}; have: {', '.join(have)}")
        topology = call("GetEmitterTopology", {"emitterRef": _ref(system, emitter)})
        values = call("GetEmitterInputValues", {"emitterRef": _ref(system, emitter)})
        for key, value in settings.items():
            module, _, name = key.partition(".")
            inputs = {i["name"]: i["value"] for m in values if m["moduleName"] == module for i in m["inputs"]}
            if name not in inputs:
                raise VfxError(f"{key!r} not found; {module} has: {', '.join(inputs) or 'nothing (wrong module?)'}")
            ref = _ref(system, emitter, script_of(topology, module) or "", module, [name])
            call("SetStackInputData", {"stackInputRef": ref, "inputData": new_value(inputs[name], value)})
            changed.append(key)
    return changed
