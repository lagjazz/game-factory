#!/usr/bin/env bash
# Install the factory's AI tools under /mnt/ai/apps. Usage: tools/install_tools.sh moss|kimodo|python|web|sonniss
set -euo pipefail
APPS="${GF_APPS_ROOT:-/mnt/ai/apps}"
DATA="${GF_DATA_ROOT:-/mnt/ai/game-factory-data}"
export UV_CACHE_DIR="${UV_CACHE_DIR:-/mnt/ai/uv-cache}" HF_HUB_DISABLE_TELEMETRY=1
UV="$(command -v uv || echo "$HOME/.pyenv/versions/3.10.18/bin/uv")"
TORCH=https://download.pytorch.org/whl/cu128

clone() { # url dir commit
  [ -d "$2" ] || git clone "$1" "$2"
  git -C "$2" checkout --quiet "$3"
}

case "${1:-}" in
  moss) # sound effects, Apache-2.0
    mkdir -p "$APPS/MOSS-SoundEffect" && cd "$APPS/MOSS-SoundEffect"
    clone https://github.com/OpenMOSS/MOSS-TTS repo 6d24d68
    "$UV" venv --allow-existing --python 3.12 .venv
    "$UV" pip install --python .venv/bin/python --index-strategy unsafe-best-match --extra-index-url "$TORCH" -e "repo/moss_soundeffect_v2[torch-cu128]"
    hf download OpenMOSS-Team/MOSS-SoundEffect-v2.0 --local-dir weights
    ;;
  kimodo) # text to motion; also needs approved access to meta-llama/Meta-Llama-3-8B-Instruct
    mkdir -p "$APPS/Kimodo" && cd "$APPS/Kimodo"
    clone https://github.com/nv-tlabs/kimodo repo e1c219c
    "$UV" venv --allow-existing --python 3.11 .venv
    "$UV" pip install --python .venv/bin/python torch==2.9.0 --index-url "$TORCH"
    "$UV" pip install --python .venv/bin/python cmake ninja
    PATH="$PWD/.venv/bin:$PATH" "$UV" pip install --python .venv/bin/python -e "repo[soma]"
    hf download nvidia/Kimodo-SOMA-RP-v1.2 --local-dir weights/Kimodo-SOMA-RP-v1.2
    ;;
  python) # libraries the factory itself needs
    "$UV" pip install --python "$DATA/.venv/bin/python" xatlas pymeshlab trimesh soundfile pytest pytest-cov ruff
    ;;
  web) # browser games: Phaser, Three.js, Vite, Playwright's Chrome
    mkdir -p "$APPS/webkit" && cp "$(dirname "$(realpath "$0")")/webkit-package.json" "$APPS/webkit/package.json"
    cd "$APPS/webkit" && npm install --ignore-scripts --no-audit --no-fund && npx playwright install chromium
    ;;
  sonniss) # put the GDC bundle zips in asset-library/sonniss first
    cd "$APPS/asset-library/sonniss"
    for z in *.zip; do unzip -qn "$z" -d "unpacked/${z%.zip}"; done
    ;;
  *)
    echo "usage: $0 moss|kimodo|python|web|sonniss" >&2
    exit 2
    ;;
esac
