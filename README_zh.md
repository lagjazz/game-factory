# Local Game Factory (`gf`) — 本地全栈 AI 游戏开发工厂

> ## ▶ 从这里开始（2026-12）
>
> **主线是 Unreal Engine 5.9**（源码编译；浏览器游戏仍用 Three.js）；Godot 只用于手机/轻量游戏。完整的中文流程指南在 [`docs/guides/`](docs/guides/00-start-here.md)，写给任何 AI（包括本地 LLM）照着做：
>
> ```bash
> gf guide                                                             # 列出全部指南
> gf ue5-scene   项目 kits/ue5-aaa/specs/castle_court.json --shots 目录   # 一份 JSON → 整个场景 + 截图
> gf ue5-moveset 项目 kits/ue5-aaa/specs/greatsword.json                # 动作重定向 + 双手握剑 + 伤害窗口 + 音效
> gf ue5-hittest 项目 /Game/GF/Anim/Manny/AM_gs_combo                   # 门禁：刀刃真实命中测试
> ```
>
> ![城堡](docs/guides/img/castle_court_hero.jpg)


> **[English](./README.md)** | **简体中文**

**一套 100% 本地运行、零云端依赖的 2D/3D AI 游戏资产生产流水线与确定性自动化质检引擎。**

`Local Game Factory (gf)` 将 2D 概念与无缝 PBR 贴图生成、图生 3D、Blender 高模烘低模、神经网络自动绑骨、动作空间重定向、本地神经 BGM/SFX 合成、大作级打击爽感（Combat Juice）以及多引擎验收（Godot 4.7 / Unreal Engine 5.9 / Three.js）全部封装在严格的 JSON Schema、确定性 QA 门禁与本地多模态 VLM 视觉裁判之下。

核心设计目标：**即使使用参数量较小、智商有限的本地 LLM，也能借助这套工程化护栏稳定产出可玩的高品质 2D/3D 游戏**——模型永远只做受 Schema 约束的创意填空，重资产生产、几何规范、动作重定向与实机验收全部由确定性流水线与自动化门禁兜底。

---

## 全本地端到端实测案例：「霜牙古殿（Frostfang Shrine）」

以下 4 张实机产出图全部由 `gf` 命令在本地从零生成、烘焙、装配并渲染验收（零云端 API）：

| 1. WF-01：2D 场景原画（Qwen Image 2.1） | 2. WF-03：3D 建筑主资产与 4 视图 VLM 质检（TripoSG+Stage7+Cycles 烘焙） |
| :---: | :---: |
| ![场景概念图](./docs/assets/01_concept_frostfang_scene.jpg) | ![3D 拱门四视图](./docs/assets/02_asset_3d_archway_4view.jpg) |
| **3. WF-08：Godot 4.7 3D ARPG 实战与手机 HTML5 打击爽感** | **4. UE5 原生 GPU Vulkan SM6 场景（通过 `ue5-game-factory` MCP 构建）** |
| ![Godot 4.7 战斗实机](./docs/assets/03_godot_arpg_combat.jpg) | ![UE5 GPU 渲染](./docs/assets/04_ue5_gpu_citadel.jpg) |

### 浏览器塔防（`gf web-new --kind td`）

用 `gf` 做出来、在浏览器里玩的俯视角现代战争塔防：两个关卡，每波 200 多个敌人，老怪和废墟楼由图生 3D 制作，每一关的平衡都由机器人检查。

| 第 1 关：守住道路（第 6 波，炮塔建在混凝土台上） | 第 2 关「老城」：图生 3D 的废墟楼，黄昏 |
| :---: | :---: |
| ![第 1 关战斗](./docs/assets/05_td_level1_battle.jpg) | ![第 2 关城市废墟](./docs/assets/06_td_level2_city_ruins.jpg) |
| **大蜘蛛老怪：8 条腿在 Blender 里切开，两组交替迈步** | **完美胜利：烟花、金星，下一关开局多 20% 的钱** |
| ![大蜘蛛](./docs/assets/07_td_spider_boss.jpg) | ![完美胜利](./docs/assets/08_td_perfect_win.jpg) |

---

## 端到端游戏创建流程图

```mermaid
flowchart LR
    A["游戏创意 / 资产规格"] --> B["Supervisor + 本地 LLM<br/>（严格 JSON Schema 填空）"]
    B --> C["WF-01：2D 概念与无缝 PBR<br/>（Qwen Image 2.1 / SD 3.5）"]
    C --> D["WF-03：图生 3D 与高烘低<br/>（Espalier / TripoSG / TRELLIS.2<br/>+ QSLIM + xatlas + Cycles 烘焙）"]
    D --> E["WF-04 / WF-05：绑骨与动作重定向<br/>（MIA v2 / SkinTokens<br/>+ 世界空间四元数重定向）"]
    B --> F["WF-06：本地神经音频<br/>（ACE-Step 1.5 循环 BGM<br/>+ Stable Audio Open 音效）"]
    E --> G["引擎压缩与 Gate 2 质检<br/>（Godot WebP / Three.js Meshopt+KTX2<br/>+ Cycles 四视图 VLM 评分）"]
    F --> H["WF-08：多引擎场景装配<br/>（Godot 4.7 / UE 5.9 MCP / Three.js）"]
    G --> H
    H --> I["Gate 3 & Gate 4 无头验收<br/>（导入审计 + 停表步进打击感对齐验证）"]
    I --> J["Gate 6：商用合规审计<br/>与 SHA256 发布打包"]
```

### 弱智商本地 LLM 质量保障闭环（Supervisor 状态机）

```mermaid
flowchart TD
    S1["1. 受限 Schema 填空<br/>（skills.json / npcs.json / AssetSpec）"] --> S2{"JSON Schema 校验通过？"}
    S2 -- "否（最多重试 2 次）" --> S1
    S2 -- "熔断超限" --> BLK["BLOCKED：暂停并上报人工"]
    S2 -- "通过" --> S3["2. 确定性 Worker 执行<br/>（GPU0 跨进程互斥锁 + Blender/ComfyUI）"]
    S3 --> S4["3. 独立无头自动化 QA<br/>（Gate 2 几何预算 + Gate 4 战斗时序）"]
    S4 --> S5["4. 隔离本地 VLM 视觉盲评<br/>（阈值 >= 7.0/10）"]
    S5 -- "未达标（带修改建议自愈重试）" --> S3
    S5 -- "通过" --> S6["5. 商业授权闸门审计与打包发布"]
```

---

## 核心能力模块

- **WF-01：2D 概念图、原生 RGBA 透明精灵与无缝 PBR 贴图（`gf gen2d` / `gf edit2d`）**
  - 默认引擎：**Qwen Image 2.1**（`int8_convrot` + `Qwen3-VL-8B` + 原生 Alpha 透明通道 VAE），保留 `--backend sd35` 备选。
  - 自动锁定 3D 友好构图规范（纯色影棚底、禁止在 3D 道具参考图中画火焰/烟雾、标准 A-Pose），并自动生成余弦羽化无缝拼接 Albedo + Normal / Roughness / AO PBR 贴图。
- **WF-03：按资产类别路由的图生 3D 与高烘低（`gf asset-build`）**
  - 自动路由：`hero_prop` / `rigged_biped` → `Espalier-2.1`，`static_prop` → `TripoSG+Stage7`，`rigged_creature` → 限流 `TRELLIS.2-1024`。
  - 一键串联 `PyMeshFix` / `Manifold3D` 流形修补、`PyMeshLab QSLIM` 减面、`xatlas` UV 展开、Blender 5.3 Cycles Cage Bake（自动区分 Godot OpenGL +Y 与 UE5 DirectX -Y 法线）、`CoACD` 凸包物理碰撞体，以及按目标引擎压缩（Godot 量化+WebP / Three.js Meshopt+KTX2）。
- **WF-04 / WF-05：神经自动绑骨与世界空间动作重定向（`gf rig` / `gf anim-pack`）**
  - 人形默认 `MIA v2`（52 骨 Mixamo 拓扑），魔兽/四足/飞龙自动切 `SkinTokens`（MIT）。
  - 世界空间 Rest-Pose 无关层级四元数重定向彻底根除跨骨架膝盖 180° 反折问题，自动接地归一化至 `1.75m` 并挂载标准武器挂点（`socket_hand_r/l`、`socket_head`、`socket_back`）。
- **WF-06：本地神经音频管线（`gf bgm` / `gf sfx`）**
  - `ACE-Step 1.5 Turbo` 自动生成 `-20 LUFS` 无缝循环 BGM；`Stable Audio Open 1.0` 生成 `-14 LUFS` 自动去静音的真实金属挥砍、砍甲碎冰、角色战吼与脚步声。
- **WF-08 / WF-09：大作级打击爽感 Starter Kits（Godot 4.7 3D ARPG + 2D 动作 + 手机 HTML5）**
  - 内置分级咬肉顿帧（`85ms / 115ms / 155ms / 190ms` + 剑刃微震）、重击前半拍 BGM 压音留白（`-14 dB`）、物理受击后仰与弹性挤压形变、指数减速滑行击退、绑定实体剑刃的 Catmull-Rom 实时 3D 刀光丝带、`180ms` 输入预存防吞键、连击五声音阶上行、方向性受击边缘红弧 + `0.24s` 低通耳鸣闷音、残血 `1 HP` 锁血保命、地面红圈预警 + `1.5s` 破绽暴击窗口、3D 弹跳伤害飘字与手机端虚拟摇杆触控 HUD。
- **浏览器游戏与塔防（`gf web-new` / `gf web-build` / `gf web-check`）**
  - 一个 `game.json` 做出基于 three.js 的 2D、2.5D、浏览器 3D 游戏；`--kind td` 是俯视角现代战争塔防：扫描地面、AI 生成的老怪、录音音效、模拟烟雾。
  - 一个游戏多个关卡（`levels`），每关有自己的主题（`field` 野外 / `city` 城市）、光照、地图和波次；打赢一关解锁下一关。完美胜利（一条命没掉）有烟花、金星，下一关开局多 20% 的钱。
  - 城市关卡里的废墟楼用图生 3D 做（`gf concepts` → `gf gen3d` → `gf look`），自动缩放以适应空地；图库里没有时用程序化废墟代替。
  - 大蜘蛛老怪的 8 条腿在 Blender 里自动切开，进游戏后两组交替迈步（每条腿绕髋部前后摆 15°、迈步时抬起）。
  - 每关先让机器人无头打一遍：`gf web-check` 报告每波掉几条命、敌人最远走到哪（`reach_each_wave`），太难、太容易、某种塔没人买都会判不通过。用 `gf td-waves`、`gf td-enemies` 调平衡，用 `gf web-shot` 看任意一关、一波的画面。
  - 镜头：拖动平移，右键拖动（或两指旋转）转动和俯仰，滚轮或双指缩放，R 复位。
- **Unreal Engine 5.9 原生 GPU Vulkan MCP（`factory/mcp/ue5_mcp_server.py`）**
  - 内置标准 stdio MCP 服务（`ue5_health_and_memory`、`ue5_import_glb`、`ue5_run_python`、`ue5_list_content`），自带系统可用内存防 OOM 熔断保护，支持 Linux 无头 `-NullRHI` 与原生 RTX GPU Vulkan SM6 + Lumen 离屏渲染。

---

## 快速上手

### 1. 克隆并配置环境变量

```bash
git clone <your-repo-url> game-factory
cd game-factory
cp .env.example .env
# 编辑 .env，按本机路径配置 GF_DATA_ROOT、GF_APPS_ROOT、COMFY_URL、STRATA_URL
```

### 2. 安装 `gf` CLI

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
gf doctor
```

### 3. 常用 `gf` 命令速查

| 命令 | 对应流程 | 功能说明 |
|---|---|---|
| `gf doctor` | 环境自检 | 检查双卡 GPU、磁盘空间、ComfyUI、Blender、Godot、UE5 及绑骨后端 |
| `gf gen2d "<描述>" out.png --mode scene_concept` | WF-01 | 用 Qwen Image 2.1 生成场景原画、3D 道具概念、原生 RGBA 精灵或无缝 PBR 贴图 |
| `gf edit2d ref.png "<修改指令>" out.png` | WF-01 | 基于参考图做画风统一编辑、换装、重打光与多视角衍生 |
| `gf asset-build examples/prop_cart_spec.json` | WF-03 | 一键跑完图生 3D → 修复 → 烘焙 → 碰撞体 → 压缩 → 四视图 VLM 验收 |
| `gf anim-pack rigged.glb animated.glb` | WF-05 | 世界空间四元数重定向打包商用安全 Mixamo 动作与武器挂点 |
| `gf bgm "<标签>" arena_bgm.ogg --seconds 20` | WF-06 | 用 ACE-Step 1.5 Turbo 生成 `-20 LUFS` 无缝循环游戏 BGM |
| `gf sfx "<描述>" hit.wav --seconds 1.4` | WF-06 | 用 Stable Audio Open 1.0 生成 `-14 LUFS` 武器/人声/拟音 SFX |
| `gf web-new <dir> --kind td` | 浏览器 | 新建浏览器塔防（指南 17）；`gf web-build` / `gf web-serve --lan` 构建并在局域网里玩 |
| `gf web-new <dir> --kind shooter` | 浏览器 | 新建俯视小队射击：掩体对枪、激光瞄准、手雷、坦克（指南 18）。早期版本，士兵还是方块人 |
| `gf web-check <dir> [--quick]` | 浏览器门禁 | 机器人打完每一关，浏览器里查报错、帧率、截图；有问题退出码 1 |
| `gf web-shot <dir> out.png --level 2 --wave 3 [--boss \| --at x,y] [--unit walker] [--turn 90] [--frames 4] [--end perfect]` | 浏览器 | 截某一关某一波、老怪、某个点、单独行走的某个敌人、转过的视角、间隔 0.2 秒的连拍，或结算画面 |
| `gf td-waves <dir> --waves 2-5 --hp 1.2 [--at-least 200]` | 平衡 | 按倍数改某几波的血、数量、间隔、老怪（旧的存为 `game.json.bak`） |
| `gf td-enemies <dir> --names soldier,jeep --bounty 0.5` | 平衡 | 改某几种敌人，所有关卡通用 |
| `gf concepts list.txt out_dir --seeds 11,23` | WF-01 | 清单里每行 `名字\|描述` 画两张概念图，拼成一张对比图 |
| `gf look model.glb look.png` | 质检 | 模型正、右、后、左、顶五个方向的渲染，附尺寸和面数 |
| `gf sheet out.png a.png b.png ...` | 质检 | 几张图并排、带标签，方便比较 |
| `gf ue5-verify <id> asset.glb` | Gate 3 | UE 5.9 无头导入 GLB 并审计 `.uasset` 几何与材质 |
| `gf ue5-new` / `ue5-build` / `ue5-upgrade` / `ue5-editor` | UE | 用 Epic 模板新建 C++ 项目、编译、把旧引擎的项目换到当前引擎、启动带 MCP 的无头编辑器（指南 02） |
| `gf supervise <project_id> "<创意描述>"` | 总控督导 | 驱动本地 LLM 生成垂直切片工程 + 自动 Gate 4 试玩验收 + VLM 视觉评分 |
| `gf audit <project_dir> --release` | Gate 6 | 执行 Schema、Gate 4 证据链与严格 `commercial_safe` 商业授权审计 |
| `gf build <project_dir> <out_dir> --release` | 成品发布 | 通过审计后打包可分发 Godot/UE5 压缩包并生成 SHA256 校验清单 |

---

## 仓库目录结构

```text
game-factory/
├── cli/gf.py                     # 统一 `gf` CLI 入口
├── factory/
│   ├── config.py                 # 基于 `.env` 的可移植路径与服务配置
│   ├── adapters/                 # Godot 4.7 与 UE 5.9（Vulkan GPU / NullRHI）引擎适配器
│   ├── mcp/ue5_mcp_server.py     # 带内存熔断保护的 UE 5.9 Stdio MCP Server
│   ├── orchestrator/             # Schema 锁定本地 LLM 填空器、Supervisor 与 Auditor
│   ├── pipelines/                # 3D AssetSpec 流水线与 Release 发布打包器
│   ├── qa/                       # 确定性 3D QA 门禁与本地多模态 VLM 视觉裁判
│   ├── registry/                 # 资产台账与商业授权分级清单
│   ├── scheduler/                # GPU0 跨进程文件互斥锁与显存调度纪律
│   ├── utils/comfy_client.py     # 独立 ComfyUI HTTP 客户端（零外部私有依赖）
│   └── workers/                  # 2D、3D 生成、网格修复/重拓扑、Blender 烘焙、绑骨、动作、音频、VFX
├── kits/
│   ├── web/                      # three.js 浏览器游戏模板：core + td（塔防），附 vitest 测试
│   ├── godot-3d-arpg/            # 可玩 3D ARPG 母版（桌面 + 手机 HTML5 + Gate 4 QA）
│   ├── godot-2d-action/          # 可玩 2D 动作母版 + Gate 4-2D QA
│   └── godot-3d-showcase/        # 3D 资产转台检视场景
├── schemas/                      # 强校验 JSON Schemas（`asset_spec`、`skills`）
├── examples/                     # 示例 AssetSpec 配置文件
└── docs/                         # 架构设计、实测基准、VFX 与打击感工程规范
    └── guides/                   # 本地 LLM 也能照着做的分步指南（先看 `gf guide 00`）
```

---

## 核心技术文档

- **[架构与全流程规范](./docs/GAME_FACTORY_ARCHITECTURE.md)** — 硬件分工、WF-01 至 WF-08 详细设计与多层 QA 门禁
- **[3D 生成引擎 5 路实测基准](./docs/3D_GENERATION_BENCHMARK_20261209.md)** — 本地 3D 生成器同图盲测与按资产类型路由决策
- **[绑骨与重拓扑实测基准](./docs/RIGGING_AB_BENCHMARK_20261209.md)** — `MIA v2` / `SkinTokens` / 混合模式与网格清洗实测
- **[3D 管线增强工具调研](./docs/3D_PIPELINE_ENHANCEMENT_RESEARCH.md)** — 开源修补、重拓扑、UV、烘焙与压缩工具选型
- **[VFX 特效与大作打击感规范](./docs/VFX_AND_COMBAT_JUICE_SPEC.md)** — WF-09 本地特效库、6 通道打击感与 LLM 精准施工词对照表

## 商业授权合规纪律

所有资产均强制标记 `license_tier`（`commercial_safe` | `prototype_only` | `requires_review`），并在 `gf audit --release` / `gf build --release` 中自动拦截：
- **商业安全默认栈**：Qwen Image 2.1、Espalier-2.1、TripoSG、TRELLIS.2、MIA v2、SkinTokens（MIT）、Mixamo 动作库、ACE-Step 1.5、CC0 程序化 VFX。
- **严格隔离（`prototype_only`）**：非商用权重（如 CC BY-NC / 非商用版 FLUX 权重）仅允许用于原型阶段，商业发布时自动熔断拦截。

## 开源协议

MIT License — 详见 [LICENSE](./LICENSE)。
