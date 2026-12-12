"""Bought vehicle and soldier models -> small GLBs the tower defence game draws by the hundred.

Blender cuts each model into the parts the game moves (see kits/web/td/models.js), points it forward along +x,
scales it, thins it and shrinks its pictures. Without the asset library the game keeps its box models.
"""
from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path
from typing import Any

from factory.config import PATHS
from factory.workers.blender_worker import _run_blender_script

_SCRIPT = Path(__file__).with_name("td_units_blender.py")
ROLES = {"body", "turret", "barrel", "rotor", "tail", "leg", "frame", "spider"}
ARMY = "military/army-collection"
UNITS = "military/units-3d"
BOSSES = "generated/td_bosses"

# name in game.json -> where it comes from. length/height: metres in the game (vehicles are shrunk well below life size,
# so a column of them on a road still reads as separate vehicles);
# roles: FBX object -> part the game moves (everything else is body); box: grey-box model drawn when the file is missing.
CATALOGUE: dict[str, dict[str, Any]] = {
    # a real walk baked into 8 meshes the game shows in turn (frame_0 ... frame_7); arms: angles that hold the gun
    "soldier": {"src": f"{UNITS}/US_Soldier.fbx", "height": 1.75, "tris": 8 * 1400, "drop": ["Eye"],
                "colours": {"GS_UpperBody": [0.55, 0.4, 0.3]}, "box": "soldier",
                "walk": {"frames": 8, "bones": "Soldier ", "gun": "TommyGun", "stride": 24, "knee": 48, "grip": 0.4,
                         "arms": {"down": 62, "forward": 10, "elbow": 70, "wrist": -18, "pitch": 15}}},
    "jeep": {"src": f"{ARMY}/humvee_gunner/humvee_gunner.fbx", "length": 2.55, "tris": 4000, "roles": {"Body 2": "turret"}, "box": "jeep"},
    "technical": {"src": f"{ARMY}/pickup_truck/pickup_truck.fbx", "length": 2.38, "tris": 3000, "box": "jeep"},
    "mrap": {"src": f"{ARMY}/matv_mrap/matv_mrap.fbx", "length": 2.63, "tris": 5000, "roles": {"Body 2": "turret"}, "box": "jeep"},
    "truck": {"src": f"{ARMY}/cargo_truck/cargo_truck.fbx", "length": 3.06, "tris": 4000, "box": "jeep"},
    "apc": {"src": f"{ARMY}/btr80_apc/btr80_apc.fbx", "length": 3.23, "tris": 5000, "roles": {"Body 2": "turret"}, "box": "jeep"},
    "rocket_truck": {"src": f"{UNITS}/Missile_Launcher.fbx", "length": 3.74, "tris": 5000,
                     "roles": {"Launcher_Base": "turret", "Launcher": "turret"}, "box": "jeep"},
    "tank": {"src": f"{ARMY}/abrams_tank/abrams_tank.fbx", "length": 3.91, "tris": 6000, "roles": {"Body_2": "turret", "Body_3": "barrel"}, "box": "tank"},
    "heavy_tank": {"src": f"{ARMY}/leopard2_tank/leopard2_tank.fbx", "length": 4.25, "tris": 6000, "roles": {"Body 2": "turret", "Body 3": "barrel"}, "box": "tank"},
    "ifv": {"src": f"{ARMY}/bradley_ifv/bradley_ifv.fbx", "length": 3.23, "tris": 5000,
            "roles": {"Body 2": "turret", "Body 3": "turret", "Body 4": "turret"}, "box": "tank"},
    "aa_tank": {"src": f"{ARMY}/gepard_aa/gepard_aa.fbx", "length": 3.4, "tris": 5000, "roles": {"Body 2": "turret"}, "box": "tank"},
    # bosses made here: concept picture (gf gen2d) -> textured mesh (gf gen3d --kind hero_prop), kept in generated/td_bosses
    # with the picture beside it. turn: degrees about up so the front faces -y
    # spider: faces further out to the side than cut (share of half the width) become legs, grouped by their angle
    # round the body; the game swings them in two alternating sets of four (spider_<set>_<n>, pivot at the hip)
    "walker": {"src": f"{BOSSES}/walker.glb", "length": 4.4, "tris": 30000, "texture": 2048, "box": "tank",
               "spider": {"legs": 8, "cut": 0.34}},
    "siege": {"src": f"{BOSSES}/juggernaut.glb", "length": 4.6, "tris": 30000, "texture": 2048, "box": "tank"},
    "hover": {"src": f"{BOSSES}/hover.glb", "length": 4.8, "tris": 30000, "texture": 2048, "box": "tank", "turn": 90},
    "bomber": {"src": f"{UNITS}/Stealth_Bomber.fbx", "length": 8.0, "tris": 3000, "box": "heli"},
    "heli": {"src": f"{UNITS}/Apache_Helicopter.fbx", "length": 4.76, "tris": 4500,
             "roles": {"Appache_MainRotorBlades": "rotor", "Apache_RearRotor1": "tail", "Apache_RearRotor2": "tail"}, "box": "heli"},
}
TEXTURE = 1024


def unit_dir() -> Path:
    return PATHS.data_root / "staging/td_units"


def _job(name: str) -> dict[str, Any]:
    entry = CATALOGUE[name]
    return {
        "name": name, "src": str(PATHS.asset_library / entry["src"]),
        "texture": entry.get("texture", TEXTURE), "tris": entry["tris"],
        "length": entry.get("length"), "height": entry.get("height"), "roles": entry.get("roles", {}),
        "legs": entry.get("legs", False), "drop": entry.get("drop", []), "colours": entry.get("colours", {}),
        "walk": entry.get("walk"), "turn": entry.get("turn", 0), "spider": entry.get("spider"),
    }


def convert(name: str) -> Path | None:
    """The GLB for one model, made once; None when the library does not have it."""
    job = _job(name)
    src = Path(job["src"])
    if not src.exists():
        return None
    key = hashlib.sha256((json.dumps(job, sort_keys=True) + str(src.stat().st_size) + _SCRIPT.read_text(encoding="utf-8")).encode()).hexdigest()[:12]
    out = unit_dir() / f"{name}_{key}.glb"
    if out.exists():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    job_file = unit_dir() / f"{name}.job.json"
    job_file.write_text(json.dumps({**job, "out": str(out)}), encoding="utf-8")
    try:
        _run_blender_script(_SCRIPT.read_text(encoding="utf-8"), [str(job_file)], timeout=900)
    except RuntimeError as err:
        raise RuntimeError(f"model {name} ({src.name}) did not convert: {err}") from err
    finally:
        job_file.unlink(missing_ok=True)
    for old in unit_dir().glob(f"{name}_*.glb"):
        if old != out:
            old.unlink()
    return out


def build_td_units(names: list[str], out: Path) -> dict[str, str]:
    """Copy the models a game uses into out/; out/units.json says which ones are real. Returns {name: file}."""
    out.mkdir(parents=True, exist_ok=True)
    made = {}
    for name in dict.fromkeys(names):
        glb = convert(name)
        if glb:
            shutil.copy2(glb, out / f"{name}.glb")
            made[name] = f"{name}.glb"
    (out / "units.json").write_text(json.dumps(made), encoding="utf-8")
    return made
