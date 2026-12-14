"""What a Unity pack says about how its models look, read from the package itself (the GUIDs live only there):

- materials: each .mat file's textures by role (albedo, normal) and by Unity property, its colour and metallic value;
- remaps: for each model, the pack material that replaces each material embedded in it (its .meta externalObjects;
  FBX slots are often called "lambert10" and only this says which .mat they get);
- binary_prefabs: prefabs saved in Unity 4/5's binary form, which are not read (use --part for those packs);
- prefabs: the parts each prefab shows (a part under a hidden parent is hidden), the model file each part's mesh
  comes from, and its material names in slot order (None for one inside the FBX or not in the pack).

Unity YAML uses its own tags, so it is read line by line rather than with a YAML parser.
"""
from __future__ import annotations

import re
import tarfile
from pathlib import Path, PurePosixPath
from typing import Any

from factory.workers.unitypackage import _member, _names

ALBEDO = ("_BaseMap", "_MainTex", "_BaseColorMap", "_AlbedoMap", "_Albedo", "_Diffuse")
NORMAL = ("_BumpMap", "_NormalMap")
COLOUR = ("_BaseColor", "_Color")
MAT_FILE_ID = 2100000

_DOC = re.compile(r"^--- !u!(\d+) &(-?\d+)")
_REF = re.compile(r"\{fileID: (-?\d+)(?:, guid: (\w+))?")
_PROP = re.compile(r"^\s*- (\w+):\s*(.*)$")
_RGBA = re.compile(r"r: ([-\d.e]+), g: ([-\d.e]+), b: ([-\d.e]+), a: ([-\d.e]+)")


def _docs(text: str) -> list[tuple[int, int, list[str]]]:
    """(class id, file id, lines) of every document in a Unity YAML file."""
    out: list[tuple[int, int, list[str]]] = []
    for line in text.splitlines():
        m = _DOC.match(line)
        if m:
            out.append((int(m.group(1)), int(m.group(2)), []))
        elif out:
            out[-1][2].append(line)
    return out


def _field(lines: list[str], key: str) -> str | None:
    for line in lines:
        s = line.strip()
        if s.startswith(key + ":"):
            return s[len(key) + 1 :].strip()
    return None


def _ref(value: str | None) -> tuple[int, str | None]:
    m = _REF.search(value or "")
    return (int(m.group(1)), m.group(2)) if m else (0, None)


def read_material(text: str, names: dict[str, str]) -> dict[str, Any]:
    """One .mat file -> name, textures by Unity property and by role, colour, metallic."""
    lines = next((d[2] for d in _docs(text) if d[0] == 21), text.splitlines())
    out: dict[str, Any] = {"name": _field(lines, "m_Name") or "", "textures": {}}
    prop = None
    colours: dict[str, list[float]] = {}
    for line in lines:
        m = _PROP.match(line)
        if m:
            prop, rest = m.group(1), m.group(2)
            rgba = _RGBA.search(rest)
            if rgba:
                colours[prop] = [float(v) for v in rgba.groups()]
            elif prop == "_Metallic" and rest:
                out["metallic"] = float(rest)
            continue
        if prop and line.strip().startswith("m_Texture:"):
            _, guid = _ref(line)
            if guid and guid in names:
                out["textures"][prop] = names[guid]
    for role, keys in (("albedo", ALBEDO), ("normal", NORMAL)):
        hit = next((out["textures"][k] for k in keys if k in out["textures"]), None)
        if hit:
            out[role] = hit
    colour = next((colours[k] for k in COLOUR if k in colours), None)
    if colour:
        out["color"] = [int(v) if v == int(v) else v for v in colour]
    return out


def _materials_of(lines: list[str], names: dict[str, str]) -> list[str | None]:
    out: list[str | None] = []
    inside = False
    for line in lines:
        s = line.strip()
        if s.startswith("m_Materials:"):
            inside = True
            continue
        if inside:
            if not s.startswith("- {"):
                break
            file_id, guid = _ref(s)
            path = names.get(guid or "")
            out.append(PurePosixPath(path).stem if file_id == MAT_FILE_ID and path and path.endswith(".mat") else None)
    return out


def read_prefab(text: str, names: dict[str, str]) -> list[dict[str, Any]]:
    """Every part with a mesh: name, shown (it and all its parents active), model file, skinned, material names."""
    objects: dict[int, dict[str, Any]] = {}
    parent_tf: dict[int, int] = {}  # object -> parent transform
    tf_object: dict[int, int] = {}  # transform -> object
    meshes: dict[int, str | None] = {}
    renderers: list[tuple[int, bool, list[str | None], str | None]] = []
    for cls, fid, lines in _docs(text):
        go, _ = _ref(_field(lines, "m_GameObject"))
        if cls == 1:
            objects[fid] = {"name": _field(lines, "m_Name") or "", "active": _field(lines, "m_IsActive") != "0"}
        elif cls in (4, 224):  # Transform, RectTransform
            tf_object[fid] = go
            parent_tf[go], _ = _ref(_field(lines, "m_Father"))
        elif cls == 33:
            meshes[go] = names.get(_ref(_field(lines, "m_Mesh"))[1] or "")
        elif cls in (23, 137):
            model = names.get(_ref(_field(lines, "m_Mesh"))[1] or "") if cls == 137 else None
            renderers.append((go, cls == 137, _materials_of(lines, names), model))

    def shown(go: int) -> bool:
        seen = set()
        while go in objects and go not in seen:
            seen.add(go)
            if not objects[go]["active"]:
                return False
            go = tf_object.get(parent_tf.get(go, 0), 0)
        return True

    return [{"part": objects.get(go, {}).get("name", ""), "shown": shown(go), "model": model or meshes.get(go), "skinned": skinned,
             "materials": mats} for go, skinned, mats, model in renderers]


def _remap_paths(text: str, names: dict[str, str]) -> dict[str, str]:
    """Embedded material name -> .mat path, from a model's .meta (externalObjects)."""
    out: dict[str, str] = {}
    kind = name = None
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("type:"):
            kind, name = s[5:].strip(), None
        elif s.startswith("name:"):
            name = s[5:].strip()
        elif s.startswith("second:") and kind == "UnityEngine:Material" and name:
            path = names.get(_ref(s)[1] or "", "")
            if path.endswith(".mat"):
                out[name] = path
            kind = name = None
    return out


def read_model_remap(text: str, names: dict[str, str]) -> dict[str, str]:
    """Embedded material name -> pack material file name (without .mat)."""
    return {k: PurePosixPath(v).stem for k, v in _remap_paths(text, names).items()}


def _pipeline_copy(path: str) -> bool:
    """A copy of a material made for Unity's HDRP or URP pipeline (packs often ship all three)."""
    return bool(re.search(r"(^|[/_ ])(HDRP|URP)([/_ ]|$)", path))


def unity_meta(pkg: Path) -> dict[str, Any]:
    """{"materials": {name: {...}}, "prefabs": {path: [parts]}} for a whole .unitypackage, in one pass over it."""
    texts: dict[str, str] = {}
    binary: list[str] = []
    model_metas: dict[str, str] = {}
    with tarfile.open(pkg, "r:gz") as tar:
        names = _names(tar)
        for m in tar.getmembers():
            parts = _member(m.name)
            if len(parts) != 2 or parts[1] not in ("asset", "asset.meta") or not m.isfile():
                continue
            path = names.get(parts[0], "")
            if parts[1] == "asset.meta":
                if path.lower().endswith((".fbx", ".obj", ".blend", ".dae")):
                    model_metas[path] = tar.extractfile(m).read().decode("utf-8", "replace")
                continue
            if path.endswith((".mat", ".prefab")):
                raw = tar.extractfile(m).read()
                if raw.lstrip()[:5] in (b"%YAML", b"--- !"):
                    texts[path] = raw.decode("utf-8", "replace")
                else:
                    binary.append(path)
    materials: dict[str, dict[str, Any]] = {}
    prefabs: dict[str, list[dict[str, Any]]] = {}
    by_file: dict[str, str] = {}
    for path, text in sorted(texts.items(), key=lambda kv: (_pipeline_copy(kv[0]), kv[0])):
        if path.endswith(".mat"):
            mat = read_material(text, names)
            name = mat["name"] or PurePosixPath(path).stem
            materials.setdefault(name, {**mat, "file": path})  # same name in HDRP/URP folders: the plain one wins
            by_file[path] = name
        else:
            prefabs[path] = read_prefab(text, names)
    remaps = {}
    for path, text in sorted(model_metas.items()):
        found = {k: by_file[v] for k, v in _remap_paths(text, names).items() if v in by_file}
        if found:
            remaps[path] = found
    return {"materials": materials, "prefabs": prefabs, "remaps": remaps, "binary_prefabs": sorted(binary)}
