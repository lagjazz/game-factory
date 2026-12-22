"""Grade the scanned surfaces of the water town to Huizhou colours: white lime walls, ink-dark tiles, cool stone.

python tools/water_town_textures.py TEXTURES.json      writes NAME_g.jpg beside each scan and points the json at it
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

# name: (mean colour wanted, how much of the scan's contrast stays, how much of its own hue stays)
GRADES = {
    "plaster": ((214, 210, 200), 0.42, 0.12),
    "roof": ((62, 66, 70), 0.6, 0.2),
    "stone": ((122, 122, 118), 0.9, 0.25),
    "quay": ((112, 113, 106), 0.85, 0.3),
}


def grade(rgb, mean, contrast, hue):
    """The scan's light and dark kept around a new mean colour, with a little of its own hue."""
    grey = rgb.mean(axis=2, keepdims=True)
    tint = (rgb - grey) - (rgb - grey).mean(axis=(0, 1))
    out = np.asarray(mean, float) + (grey - grey.mean()) * contrast + tint * hue
    return np.clip(out, 0, 255).astype(np.uint8)


def main(path):
    table = json.loads(path.read_text())
    graded = {}
    for name, entry in table.items():
        if name not in GRADES:
            graded[name] = entry
            continue
        scan = Path(entry.get("scan", entry["diff"]))
        out = scan.with_name(f"{name}_g.jpg")
        rgb = np.asarray(Image.open(scan).convert("RGB"), float)
        Image.fromarray(grade(rgb, *GRADES[name])).save(out, quality=93)
        graded[name] = {**entry, "scan": str(scan), "diff": str(out)}
    path.write_text(json.dumps(graded, indent=1))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
