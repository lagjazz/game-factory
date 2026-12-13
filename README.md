# Local Game Factory (`gf`)

> ## ▶ Start here (2026-12)
>
> **Unreal Engine 5.9 is the main line** (built from source; browser games stay on Three.js); Godot is for mobile/light games only. Step-by-step guides (Chinese), written so that any AI including a local LLM can follow them: [`docs/guides/`](docs/guides/00-start-here.md), or `gf guide`.


> **English** | **[简体中文](./README_zh.md)**

**A 100% local, zero-cloud 2D/3D AI game development factory and deterministic QA engine.**

Local Game Factory (`gf`) packages end-to-end game production—2D concept art, seamless PBR materials, image-to-3D generation, high-to-low Cycles baking, neural auto-rigging, Mixamo animation retargeting, neural BGM/SFX synthesis, AAA combat juice, and multi-engine verification (Godot 4.7, Unreal Engine 5.9, Three.js)—behind strict JSON Schemas, automated QA gates, and a local VLM visual critic.

Its core design goal: **even a modest local LLM can reliably ship playable, high-craft 2D/3D games** because the model never touches fragile engine internals—it fills validated schemas while deterministic pipelines, automated headless playtests, and visual critics enforce production quality.

---

## Showcase: 100% Locally Generated End-to-End ("Frostfang Shrine")

Every visual below was generated, baked, rigged, assembled, and verified locally via `gf` commands (zero cloud APIs):

| 1. WF-01: 2D Scene Concept (Qwen Image 2.1) | 2. WF-03: 3D Asset & 4-View VLM QA (TripoSG + Stage7 + Cycles Bake) |
| :---: | :---: |
| ![Scene Concept](./docs/assets/01_concept_frostfang_scene.jpg) | ![3D Archway 4-View QA](./docs/assets/02_asset_3d_archway_4view.jpg) |
| **3. WF-08: Playable Godot 4.7 ARPG + HTML5 Mobile Combat Juice** | **4. UE5 Native GPU Vulkan SM6 Scene via `ue5-game-factory` MCP** |
| ![Godot 4.7 Combat](./docs/assets/03_godot_arpg_combat.jpg) | ![UE5 GPU Citadel](./docs/assets/04_ue5_gpu_citadel.jpg) |

### Browser tower defence (`gf web-new --kind td`)

A top-down modern-war tower defence built with `gf` and played in the browser: two levels, waves of 200+ enemies, image→3D bosses and ruins, and bots that check the balance of every level.

| Level 1: holding the road (wave 6, towers on concrete pads) | Level 2 "Old Town": ruined buildings made by image→3D, at dusk |
| :---: | :---: |
| ![Level 1 battle](./docs/assets/05_td_level1_battle.jpg) | ![Level 2 city ruins](./docs/assets/06_td_level2_city_ruins.jpg) |
| **The spider boss: 8 legs cut in Blender, walking in two alternating sets** | **A perfect win: fireworks, a gold star and more money for the next level** |
| ![Spider boss](./docs/assets/07_td_spider_boss.jpg) | ![Perfect win](./docs/assets/08_td_perfect_win.jpg) |

---

## End-to-End Game Creation Pipeline

```mermaid
flowchart LR
    A["Creative Pitch / Spec"] --> B["Supervisor + Local LLM<br/>(Strict JSON Schema Slot-Fill)"]
    B --> C["WF-01: 2D Concept & Seamless PBR<br/>(Qwen Image 2.1 / SD 3.5)"]
    C --> D["WF-03: Image-to-3D & Bake<br/>(Espalier / TripoSG / TRELLIS.2<br/>+ QSLIM + xatlas + Cycles Bake)"]
    D --> E["WF-04 / WF-05: Rig & Retarget<br/>(MIA v2 / SkinTokens<br/>+ World-Space Quat Retarget)"]
    B --> F["WF-06: Local Audio<br/>(ACE-Step 1.5 BGM<br/>+ Stable Audio Open SFX)"]
    E --> G["Asset Compression & Gate 2 QA<br/>(Godot WebP / Three.js Meshopt+KTX2<br/>+ Cycles 4-View VLM Critic)"]
    F --> H["WF-08: Engine Assembly<br/>(Godot 4.7 / UE 5.9 MCP / Three.js)"]
    G --> H
    H --> I["Gate 3 & Gate 4 Automated QA<br/>(Headless Import + Stopped-Clock<br/>Combat Juice Verification)"]
    I --> J["Gate 6: Commercial License Audit<br/>& SHA256 Release Build"]
```

### How Modest Local LLMs Stay Reliable (Constrained Supervisor Loop)

```mermaid
flowchart TD
    S1["1. Constrained Schema Slot-Fill<br/>(skills.json / npcs.json / AssetSpec)"] --> S2{"JSON Schema Valid?"}
    S2 -- "No (Retry <= 2)" --> S1
    S2 -- "No (Circuit Breaker)" --> BLK["BLOCKED: Escalate to Human"]
    S2 -- "Yes" --> S3["2. Deterministic Worker Execution<br/>(GPU0 Mutex Lock + Blender/ComfyUI)"]
    S3 --> S4["3. Independent Headless QA<br/>(Gate 2 Geometry + Gate 4 Combat Timing)"]
    S4 --> S5["4. Isolated Local VLM Critic<br/>(Score >= 7.0/10)"]
    S5 -- "Score < 7.0" --> S3
    S5 -- "PASS" --> S6["5. Commercial License Audit & Release"]
```

---

## Key Capabilities

- **WF-01 — 2D Concept Art, Native RGBA Sprites & Seamless PBR (`gf gen2d` / `gf edit2d`)**
  - Default backend: **Qwen Image 2.1** (`int8_convrot` + `Qwen3-VL-8B` + native alpha RGBA VAE), with `--backend sd35` fallback.
  - Enforces clean 3D-ready concept rules (neutral studio backdrop, zero fire/smoke/particles in 3D prop refs, A-pose bipeds) and derives seamless cosine-blended albedo + Normal/Roughness/AO PBR maps.
- **WF-03 — Category-Routed Image-to-3D & High-to-Low Baking (`gf asset-build`)**
  - Routes `hero_prop` / `rigged_biped` → `Espalier-2.1`, `static_prop` → `TripoSG+Stage7`, `rigged_creature` → token-capped `TRELLIS.2-1024`.
  - Runs `PyMeshFix` / `Manifold3D` repair, `PyMeshLab QSLIM` decimation, `xatlas` UV unwrap, Blender 5.3 Cycles Cage Bake (OpenGL +Y for Godot/Three.js, DirectX -Y for UE5), `CoACD` convex physics colliders, and engine-specific compression (`WebP` for Godot, `Meshopt + KTX2` for Three.js).
- **WF-04 / WF-05 — Neural Auto-Rigging & World-Space Animation Retargeting (`gf rig` / `gf anim-pack`)**
  - `MIA v2` (52-bone Mixamo humanoids) and `SkinTokens` (MIT, arbitrary monsters/creatures).
  - World-space rest-pose-invariant hierarchical quaternion retargeting eliminates 180° inverted-knee bugs across differing bone rolls, grounds skinned meshes to `Z=0`, and attaches standard gear sockets (`socket_hand_r/l`, `socket_head`, `socket_back`).
- **WF-06 — Local Neural Audio (`gf bgm` / `gf sfx`)**
  - Seamless looping BGM via ComfyUI `ACE-Step 1.5 Turbo` (`-20 LUFS`) and punchy weapon/vocal/footstep foley via `Stable Audio Open 1.0` (`-14 LUFS`, auto silence trim).
- **WF-08 / WF-09 — AAA Combat Juice Starter Kits (Godot 4.7 3D ARPG + 2D Action + HTML5 Mobile)**
  - Pre-wired with tiered hitstop (`85ms` / `115ms` / `155ms` / `190ms`), heavy-attack BGM pre-ducking (`-14 dB`), physical recoil tilt + squash-and-stretch, decaying knockback skid, real-time Catmull-Rom 3D blade ribbon trails, `180ms` input buffering, pentatonic combo pitch escalation, directional hit vignette + low-pass ear-ringing muffle, 1-HP clutch shield, ground danger ring telegraphs + 1.5s punish crit windows, floating 3D damage numbers, and mobile touch virtual joystick HUD.
- **Browser games & tower defence (`gf web-new` / `gf web-build` / `gf web-check`)**
  - 2D, 2.5D and browser 3D games built on three.js from one `game.json`; `--kind td` makes a top-down modern-war tower defence with scanned ground, AI-generated bosses, recorded sounds and simulated smoke.
  - Several levels in one game (`levels`), each with its own theme (`field` or `city`), lighting, map and waves; winning opens the next level, and a perfect win (no life lost) earns a gold star, fireworks and more money for the next level.
  - The spider boss has its 8 legs cut apart in Blender and walks in two alternating sets (each leg swings 15° about its hip and lifts as it steps).
  - City levels are lined with ruined buildings made by image→3D (`gf concepts` → `gf gen3d` → `gf look`), shrunk to fit their sites; procedural ruins stand in when none are in the library.
  - Bots play every level headlessly before anyone looks at it: `gf web-check` reports lives and how far enemies get in each wave (`reach_each_wave`), and fails a level that is too hard, too easy or has a tower nobody needs. Balance with `gf td-waves` and `gf td-enemies`; look at any level and wave with `gf web-shot`.
  - Camera: drag to pan, right-drag (or two-finger twist) to turn and tilt, wheel or pinch to zoom, R to reset.
- **Unreal Engine 5.9 Headless & Native GPU Vulkan MCP (`factory/mcp/ue5_mcp_server.py`)**
  - Built-in stdio MCP server (`ue5_health_and_memory`, `ue5_import_glb`, `ue5_run_python`, `ue5_list_content`) with live RAM OOM guard and native Linux Vulkan SM6 + Lumen offscreen rendering.

---

## Quick Start

### 1. Clone & Configure Environment

```bash
git clone <your-repo-url> game-factory
cd game-factory
cp .env.example .env
# Edit .env to point GF_DATA_ROOT, GF_APPS_ROOT, COMFY_URL, and STRATA_URL to your local paths
```

### 2. Install CLI

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
gf doctor
```

### 3. Essential `gf` CLI Commands

| Command | Workflow | Description |
|---|---|---|
| `gf doctor` | Diagnostics | Verify GPUs, storage, ComfyUI, Blender, Godot, UE5, and rigging backends |
| `gf gen2d "<prompt>" out.png --mode scene_concept` | WF-01 | Generate 2D concept art, native-RGBA sprites, or seamless PBR textures (Qwen 2.1) |
| `gf edit2d ref.png "<instruction>" out.png` | WF-01 | Consistent concept editing, relighting, and multi-view derivation (Qwen 2.1 Edit) |
| `gf asset-build examples/prop_cart_spec.json` | WF-03 | Full 3D pipeline: gen → repair → bake → collider → compress → 4-view VLM QA |
| `gf anim-pack rigged.glb animated.glb` | WF-05 | World-space retarget commercial-safe Mixamo clips + gear sockets onto a rigged GLB |
| `gf bgm "<tags>" arena_bgm.ogg --seconds 20` | WF-06 | Generate seamless looping `-20 LUFS` BGM via ACE-Step 1.5 Turbo |
| `gf sfx "<prompt>" hit.wav --seconds 1.4` | WF-06 | Generate `-14 LUFS` weapon/vocal/foley SFX via Stable Audio Open 1.0 |
| `gf web-new <dir> --kind td` | Web | Start a browser tower defence (guide 17); `gf web-build` / `gf web-serve --lan` to play it |
| `gf web-new <dir> --kind shooter` | Web | Start a top-down squad shooter: cover, laser sights, grenades, a tank (guide 18). Early: stand-in soldiers |
| `gf web-check <dir> [--quick]` | Web gate | Bots play every level; browser checks for errors, fps and screenshots; exit 1 on a problem |
| `gf web-shot <dir> out.png --level 2 --wave 3 [--boss \| --at x,y] [--unit walker] [--turn 90] [--frames 4] [--end perfect]` | Web | Picture of a level and wave, a boss, a point, one enemy walking alone, a turned view, frames 0.2 s apart, or the end screen |
| `gf td-waves <dir> --waves 2-5 --hp 1.2 [--at-least 200]` | Balance | Scale hp, counts, spacing and bosses of chosen waves (`game.json.bak` keeps the old one) |
| `gf td-enemies <dir> --names soldier,jeep --bounty 0.5` | Balance | Change kinds of enemy for every level |
| `gf concepts list.txt out_dir --seeds 11,23` | WF-01 | Two concept pictures for each `name\|description` line, on one contact sheet |
| `gf look model.glb look.png` | QA | Front, right, back, left and top renders of a model, with its size and triangle count |
| `gf sheet out.png a.png b.png ...` | QA | Pictures side by side, labelled, to compare |
| `gf ue5-verify <id> asset.glb` | Gate 3 | Headless UE 5.9 GLB import & `.uasset` audit |
| `gf ue5-new` / `ue5-build` / `ue5-upgrade` / `ue5-editor` | UE | New C++ project from Epic's template, compile, move an older project to the current engine, warm headless editor with MCP (guide 02) |
| `gf supervise <project_id> "<pitch>"` | Orchestrator | Supervised local LLM vertical slice build + Gate 4 QA + VLM critic |
| `gf audit <project_dir> --release` | Gate 6 | Enforce schemas, Gate 4 proof, and strict `commercial_safe` license gate |
| `gf build <project_dir> <out_dir> --release` | Release | Package audited Godot/UE5 release archive with SHA256 manifest |

---

## Repository Structure

```text
game-factory/
├── cli/gf.py                     # Unified `gf` CLI entrypoint
├── factory/
│   ├── config.py                 # Portable `.env`-driven path & service configuration
│   ├── adapters/                 # Godot 4.7 & Unreal Engine 5.9 (Vulkan GPU / NullRHI) adapters
│   ├── mcp/ue5_mcp_server.py     # Stdio MCP server for UE 5.9 with RAM OOM guard
│   ├── orchestrator/             # Schema-locked local LLM slot-filler, Supervisor & Auditor
│   ├── pipelines/                # End-to-end 3D AssetSpec & Release Builder pipelines
│   ├── qa/                       # Deterministic 3D QA Gate & multimodal VLM Visual Critic
│   ├── registry/                 # Asset manifest & commercial license tier ledger
│   ├── scheduler/                # Cross-process GPU0 flock mutex & VRAM discipline
│   ├── utils/comfy_client.py     # Standalone ComfyUI HTTP client
│   └── workers/                  # 2D, 3D gen, mesh repair/retopo, Blender bake, rig, anim, audio, VFX
├── kits/
│   ├── web/                      # three.js browser game kits: core + td (tower defence), with vitest tests
│   ├── godot-3d-arpg/            # Playable 3D ARPG Starter Kit (Desktop + Mobile HTML5 + Gate 4 QA)
│   ├── godot-2d-action/          # Playable 2D Action Starter Kit + Gate 4-2D QA
│   └── godot-3d-showcase/        # Asset inspection turntable scene
├── schemas/                      # Strict JSON Schemas (`asset_spec`, `skills`)
├── examples/                     # Example AssetSpec JSON configs
└── docs/                         # Architecture, benchmarks, VFX & Combat Juice specs
    └── guides/                   # Step-by-step guides a local LLM follows (`gf guide 00` first)
```

---

## Technical Documentation

- **[Architecture & Workflows](./docs/GAME_FACTORY_ARCHITECTURE.md)** — Hardware layout, WF-01 to WF-08 design, and multi-gate QA strategy
- **[3D Generation Benchmark](./docs/3D_GENERATION_BENCHMARK_20261209.md)** — 5-way local 3D generator comparison & category routing policy
- **[Rigging & Retopo Benchmark](./docs/RIGGING_AB_BENCHMARK_20261209.md)** — `MIA v2` vs `SkinTokens` vs hybrid rigging & mesh cleanup benchmarks
- **[3D Pipeline Enhancement Research](./docs/3D_PIPELINE_ENHANCEMENT_RESEARCH.md)** — Open-source repair, retopo, UV, baking, and compression tool selection
- **[VFX & AAA Combat Juice Spec](./docs/VFX_AND_COMBAT_JUICE_SPEC.md)** — WF-09 VFX library, 6-channel combat feedback, and exact LLM prompt cheat sheet

## Commercial License Discipline

Every asset carries a `license_tier` (`commercial_safe` | `prototype_only` | `requires_review`) enforced by `gf audit --release`:
- **Commercial-safe defaults**: Qwen Image 2.1, Espalier-2.1, TripoSG, TRELLIS.2, MIA v2, SkinTokens (MIT), Mixamo clips, ACE-Step 1.5, CC0 procedural VFX.
- **Strictly gated (`prototype_only`)**: Non-commercial models (e.g., CC BY-NC / FLUX.2 Klein non-commercial weights) are automatically blocked by `gf build --release`.

## License

MIT License — see [LICENSE](./LICENSE).
