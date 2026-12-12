# Local Game Factory — 全本地 AI 游戏开发工厂架构与工作流总规范 (v1.0)

> **定位**：基于本地实测硬件、已验证模型与既有项目（本地 2D/3D/绑定/音频/引擎自动化工作流）重构的**全本地 2D / 3D 游戏生产工厂蓝图**。
>
> **终极目标**：通过**确定性工具封装 + 黄金配方库 + 自动化质量门禁 + 视觉审查闭环**，将复杂的多模态游戏制作降维为结构化状态机与参数填槽任务——**即使由智商有限的本地中小型 LLM（12B–27B）驱动，也能稳定、可复现地生产高质量 2D / 3D AAA 级游戏作品。**

> **相关专题调研与规范**：
> - 3D 网格修补、四边面重拓扑、高模烘焙、双引擎压缩与精准 AI 绑骨：[3D_PIPELINE_ENHANCEMENT_RESEARCH.md](./3D_PIPELINE_ENHANCEMENT_RESEARCH.md)
> - 全本地 VFX 特效获取/生成管线（WF-09）与 AAA 打击爽感（Combat Juice）规范：[VFX_AND_COMBAT_JUICE_SPEC.md](./VFX_AND_COMBAT_JUICE_SPEC.md)
> - 实测报告：[RIGGING_AB_BENCHMARK_20261209.md](./RIGGING_AB_BENCHMARK_20261209.md) · [3D_GENERATION_BENCHMARK_20261209.md](./3D_GENERATION_BENCHMARK_20261209.md)

---

## 一、参考规范对比与本地实测差异分析

以归档文档 参考规范基线 为基线，结合本地实际盘点，提炼出必须保留的工程原则与必须修正/扩展的本地现实：

### 1.1 保留并强化的核心设计（来自参考规范 v2.0）
1. **不可妥协的工程底线**：Local-first、原始资产只读（`RAW → PROCESSING → REVIEW → APPROVED → DEPRECATED`）、可复现 Manifest、可回滚、最小权限网关、确定性测试优先于 Agent 自评。
2. **TaskSpec 与状态机**：所有生产任务通过结构化 `TaskSpec` 驱动，具备独立 `run_id`、幂等缓存与受限重试（最多 2 次且必须改参）。
3. **混合式 AI NPC 架构**：高频确定性逻辑（导航、战斗、状态机、剧情事实校验）归传统引擎代码；本地 LLM 仅负责低频对话/意图/记忆摘要，严禁直接改写任务状态。
4. **7 级质量门禁体系**：`Gate 0 需求` → `Gate 1 生成` → `Gate 2 资产` → `Gate 3 引擎` → `Gate 4 游戏` → `Gate 5 性能` → `Gate 6 发布`。

### 1.2 参考规范的局限与本地实测修正

| 维度 | 参考规范 v2.0 假设 | 实测验证能力与工程约束 | Game Factory 架构决策 |
| --- | --- | --- | --- |
| **目标类型** | 仅写实 3D 游戏 | 需同时覆盖 **2D / 2.5D / 像素 / 风格化 3D / 写实 3D** | 拆分 **8 条专用工作流**，覆盖 2D 精灵、像素高斯/堆叠、静态 3D、绑定角色、动画、音频、过场视频与多引擎装配 |
| **游戏引擎** | 默认仅 Unreal Engine 5（且依赖 Windows 节点） | Linux Linux 原生支持 **Godot 4.7.2**（已在 `arpg-kit-godot` 跑通 `xvfb-run` 无头截帧 QC）、**Three.js / WebGPU**（`games/` 大量验证项目）、**Unity**；`$GF_APPS_ROOT/UE_5.9_src`（源码编译的 UE 5.9，gf 的主线引擎，见指南 02） | **多引擎分级适配**：Tier-1 原生闭环引擎为 **Godot 4.7** 与 **Three.js/WebGPU**（Linux 全自动无头构建与测试）；Tier-2 为 **Unity** 与 **UE5（Windows 桥接节点）** |
| **双卡 GPU 分配** | 泛化描述“2×RTX 3090” | 实测 **GPU1** 常驻 `strata` + `strata-vision`（~23.4GB，充当本地大脑与视觉审查）；**GPU0** 空闲 ~22.8GB（供 ComfyUI / TRELLIS.2 / Espalier / 动画 / 音频串行排队） | **显存纪律硬约束**：GPU1 专职常驻 LLM/VLM 推理；GPU0 强制引入 `local-atelier/atelier/gpu0.py` 级**全局互斥锁 + 任务间显存卸载**，杜绝 OOM |
| **磁盘存储** | 未提及容量风险 | 避免将大体积模型权重、渲染缓存与临时资产写入系统根分区 `/`；统一指向 `$GF_DATA_ROOT` | **强制冷热分层**：代码/配置放 `<REPO_ROOT>`；所有 `RAW` 资产、HF/Torch 缓存、渲染产物、构建包默认挂载到 `$GF_DATA_ROOT` |
| **3D 与绑定管线** | 概念级提及 TRELLIS.2 / Blender | 已验证支持：`TRELLIS.2-4B` 两段式防黑贴图、`Espalier + UltraTEX` 纹理 A/B、`TripoSG`、`Hunyuan3D 2.1`、`rig-pipeline`（Mixamo 65骨/四足28骨/有翼48骨 + bone-heat）、`UniRig`、`Make-It-Animatable`、`HY-Motion1`、`UniMate` | 直接吸收并标准化这些**已验证脚本**为受控 Worker，避免从零造轮子；显式隔离 `UniMate`（CC BY-NC 4.0 非商用）与商业安全动作源 |
| **音频与过场** | 仅列出抽象概念 | 支持本地部署 `ACE-Step 1.5 Turbo/XL`、`YuE2`、`HeartLib`、`MusicGen`、`Stable Audio Open 1.0`、`Qwen3-TTS`、`CosyVoice3`、`Higgs Audio v3`、`VibeVoice` 及 `cutscene-studio` 的 `MiniMax H3` 视频管线 | 纳入一等公民工作流（WF-06 音频工厂、WF-07 过场与宣传片工厂），统一 `Dialogue ID` 与响度/循环门禁 |
| **弱 LLM 适配** | 假定 Agent 具备较强自主编码与规划能力 | **核心痛点**：本地 12B–27B 模型易幻觉 API、忘上下文、盲目自评通过 | 引入**“弱模型防呆架构”**（见第三章）：模板化黄金配方、零手写 ComfyUI/Blender 脚手架、强 Schema 约束、双轨占位热替换、外部确定性门禁 + VLM 视觉打分 |

---

## 二、本地推荐资源与技术选型矩阵

### 2.1 硬件与存储基座（实测）

| 资源项 | 实测配置 | 工厂职责与硬约束 |
| --- | --- | --- |
| **CPU / RAM** | 12+ 线程 CPU / 64–128 GiB RAM | Blender 无头批处理、bone-heat 求解、Godot/Web/UE 构建、并行 QA 检查 |
| **GPU 0** | 24 GB VRAM GPU（如 RTX 3090 / 4090） | **重资产生产卡**：ComfyUI (`127.0.0.1:9091`)、TRELLIS.2、Espalier、TripoSG、绑骨、TTS/Music/SFX。**必须串行加锁执行**（`low_vram: true`, `keep_models_loaded: false`） |
| **GPU 1（可选）** | 24 GB VRAM GPU | **常驻认知与视觉审查卡**：运行本地 OpenAI 兼容 LLM/VLM 服务（单卡环境亦可串行切换） |
| **存储规范** | 独立大容量数据盘（`$GF_DATA_ROOT`） | `HF_HOME=$HF_HOME`，所有模型权重、缓存、资产与项目目录统一指向 `$GF_DATA_ROOT`，避免占满系统根分区 `/` |

### 2.2 本地软件、模型与既有工程能力选型

| 能力域 | 首选本地资源（主力） | 备选 / 专用资源 | 本地已验证参考实现 | 商业许可注意 |
| --- | --- | --- | --- | --- |
| **本地 LLM / VLM** | `Strata` + `Strata-Vision` (GPU1 常驻)；`Qwen3.8-27B-AWQ/INT4`；`Qwen3-Coder-Next` | `Gemma-4-12B-IT-QAT` (`llama.cpp`)；`QwenVL` / `Florence-2` (ComfyUI) | `$GF_MODELS_DIR/`、`$GF_APPS_ROOT/local-llm-stack`、`local-atelier/atelier/vision.py` | Apache-2.0 / Qwen License（核对具体版本） |
| **Agent 编排** | **Game Factory Orchestrator** (Python 状态机 + 工具网关) + `AgentRunner` (`:9119`) | `Antigravity (agy)` 深度规划与高难重构 | `~/.agent-runner/`、`workspace/agent-runner-agent` | 内部编排框架 |
| **2D 概念 / 贴图 / 精灵** | ComfyUI (`127.0.0.1:9091`) + **`Qwen Image 2.1`**（默认主线：T2I + Edit + 原生 RGBA Alpha 通道） | `SD 3.5 Large FP8`（`--backend sd35` 备选）、`Ideogram 4`、`Anima` | `gf gen2d` / `gf edit2d`、`cutscene-studio/workflows/image_qwen_image_2_1.json` | 商业安全（Qwen 2.1 Apache-2.0 系） |
| **像素艺术 / 2.5D** | `pixelart-gaussiansplat` (Crucible SDF 像素高斯 + GLB 切片堆叠) | ComfyUI 像素 LoRA + 调色板量化脚本 | `$GF_PIXEL_SPLAT_DIR`、`make-pixel-splats` skill | 自研代码，资产自产 |
| **图像 → 3D 静态资产** | **路线 A**：`TRELLIS.2-4B` 两段式（`1024_cascade` 速出 / `1536_cascade` 精模 + `Trellis2MeshTexturing`）<br>**路线 B**：`Espalier` (`--paint none --dinov3 ... --texture 4096`) + `UltraTEX` A/B 择优 | `Hunyuan3D 2.1 / 2-mv`、`TripoSG`、`TreeGen`（植被专用） | `local-atelier/atelier/{trellis,espalier,ultratex,triposg,treegen}.py`、`arpg-scripts/scripts/atelier/{texchain.sh,utex.py}` | **禁止修改 `$GF_APPS_ROOT/espalier` 源码**；核对各权重商用条款 |
| **3D 加工与 DCC** | **Blender 5.3.0** (`$GF_APPS_ROOT/blender/blender-5.3.0/blender`) 无头 Python 脚本 | `blender-mcp-official` (`$GF_APPS_ROOT/blender-mcp-official`) | `rig-pipeline/pipeline/blender/`、`arpg-scripts/scripts/atelier/{decimate,uvprep,weldglb,meshcheck}.py` | GPL（仅作工具，导出资产归属创作者） |
| **自动骨骼绑定** | `rig-pipeline` 绑定引擎（人形 Mixamo-65 / 四足-28 / 有翼-48 + 余切拉普拉斯 `bone_heat.py`） | `UniRig` (`$GF_APPS_ROOT/UniRig`)、`Make-It-Animatable`、`Fizgig` | `rig-pipeline/pipeline/rig/`、`local-atelier/atelier/rigging.py` | 核对 UniRig / MIA 权重许可 |
| **3D 动作生成与打包** | **商业安全主力**：本地 Mixamo 动作库 + `HY-Motion1` (`ComfyUI-HY-Motion1`) + Blender Control Rig 精修 | **快速原型**：`UniMate` (`s5_unimate.py` + `motion_loop.py`) | `local-atelier/tools/mixamo/`、`local-atelier/atelier/motion_library.py`、`rig-pipeline/pipeline/s5_unimate.py` | **警告：UniMate 权重为 CC BY-NC 4.0（严禁直接商用）** |
| **语音 TTS** | `Qwen3-TTS` (1.7B 音色克隆) / `CosyVoice3` (0.5B) | `Higgs Audio v3`、`VibeVoice` (`TTS-Audio-Suite`) | `cutscene-studio` TTS 配置、`ComfyUI/models/TTS/` | 核对音色授权与克隆合规性 |
| **音乐 BGM 与音效 SFX** | **BGM**：`ACE-Step 1.5 Turbo / XL`（ComfyUI）<br>**SFX**：`Stable Audio Open 1.0`（ComfyUI） | `YuE2` (`$GF_DATA_ROOT/yue2`)、`HeartLib` (`$GF_DATA_ROOT/heartlib`)、`MusicGen` (`$GF_DATA_ROOT/musicgen`) | `ComfyUI/models/{checkpoints,diffusion_models}/`、`$GF_DATA_ROOT/{yue2,heartlib,musicgen}` | Stable Audio Open 需核对商业营收门槛 |
| **过场动画 / 宣传片** | `MiniMax H3` (`fl2va`/`ref2va` + 战斗 LoRA) + `SeedVR2` 超分 | `LTX-2 19B`、`HunyuanVideo 1.5`、`WanVideo` | `$GF_CUTSCENE_DIR/` | 仅用于预告/过场，避免高成本实时生成 |
| **游戏引擎（分级）** | **Tier-1a**：**Godot 4.7.2**（2D/3D 原生桌面与跨平台 AAA-Indie 主力）<br>**Tier-1b**：**Three.js / WebGPU**（轻量/网页/快速原型主力） | **Tier-2**：**Unity** (`$GF_APPS_ROOT/unity`)、**UE5**（Windows 节点桥接） | `games/arpg-kit-godot`（含 `xvfb-run` 无头截帧）、`games/arpg-scripts`、`local-atelier/tools/webgpu-virtual-mesh` | Godot/Three.js 为 MIT；Unity/UE 按商业分成条款 |

---

## 三、核心设计哲学：如何让“低智商本地 LLM”稳定造出 AAA 大作？

本地 12B–27B 模型与顶级云端模型的差距，主要体现在**长上下文失忆、复杂 API 幻觉、多步骤漂移、以及“盲目自评通过”**。Game Factory 引擎不是把一个聊天机器人扔进文件夹，而是构建一套**高护栏工业流水线**：

### 3.1 认知降维：把“自由创作”拆解为“填槽 + 择优”
- **严禁 LLM 手写底层胶水**：LLM 永远不直接拼写 ComfyUI 节点 JSON、不手写 `bpy` 拓扑清理脚本、不手写骨骼权重算法。
- **黄金配方库（Golden Recipes）**：工厂预置经过反复验证的配方（如 `recipe.prop_trellis2_fine`、`recipe.char_biped_mixamo65`、`recipe.sprite_layerdiffuse_sheet`、`recipe.godot_3d_arpg_starter`）。LLM 只需输出极简的 **JSON Spec（10–20 个字段）**，由确定性 Python 执行器完成全部底层调用。

### 3.2 模板化代码架构 + 领域组件乐高（Engine Kits）
- 游戏代码不让弱 LLM 从零编写引擎循环、相机防穿模、状态机同步、存档迁移或音频总线。
- 工厂内置经过验证的 **Game Starter Kits**（Godot 4.7 / Three.js 各自提供 2D 横版/俯视角、3D 等距 ARPG、3D 第三人称动作、3D 第一人称等骨架），核心子系统（Camera、Combat Hitbox/Hurtbox、Inventory、Fog-of-War、Audio Bus、Save/Load、AI NPC Client）已通过单元测试。
- 本地 LLM 的代码修改被限制在**数据表（JSON/Resource）、关卡配置、技能参数、轻量脚本扩展**的最小变更面内，且每次改动自动跑静态检查与无头冒烟测试。

### 3.3 双轨并行（Dual-Track Placeholder-First）
- 继承 `local-asset-factory` 的黄金法则：任何新角色/道具/关卡立项时，工厂**秒级生成尺寸与碰撞体严格匹配的占位资产**并写入 `assets/manifest.json` (`status: "placeholder"`)。
- 玩法开发与重 GPU 资产生产完全解耦；真实资产通过全部 QA 门禁后，自动热替换路径并切换为 `status: "ready"`，**零代码改动**。

### 3.4 外部化客观裁判：确定性门禁 + 本地 VLM 视觉打分
- **绝不信任生成 LLM 的自评**。每条流水线末端强制挂载两道裁判：
  1. **硬规则校验器（Deterministic Gate）**：检查文件完整性、三角面预算、包围盒尺寸、枢轴接地 (`Y_min = 0`)、朝向 (`+Z`)、UV 重叠/越界、贴图分辨率与色彩空间、骨骼命名与非零权重、动作循环首尾误差、音频响度 (LUFS) 与无削波、引擎加载零报错、帧时间达标。
  2. **视觉审查官（Visual Critic）**：通过 Blender Cycles 无头多视图渲染 / 动作联络表（借鉴 `rig-pipeline/qa_render.py`、`qa_anim.py`）以及 Godot `xvfb-run` 固定机位截帧（借鉴 `arpg-kit-godot`）或 Playwright 浏览器截图，交给 GPU1 上的 `strata-vision` / `QwenVL` 按结构化 Rubric 打分（1–10 分）并输出明确缺陷清单；低于阈值自动调整种子/参数重试（最多 2 次），仍不达标则转入 `REVIEW` 等待人工拍板。

### 3.5 上下文隔离与单任务聚焦
- 每个子任务（如“生成铁匠铺铁砧道具”、“为哥布林配置巡逻与攻击表”）只注入该任务必需的 `TaskSpec` + `ArtBible 摘要` + `接口 Schema`（总 Token 控制在 4K–8K 内），彻底消除本地模型在长对话中的注意力溃散。

---

## 四、Game Factory 八大标准本地工作流

所有工作流均受控于统一状态机：`NEW → PLANNED → RUNNING → VALIDATING → REVIEW → APPROVED → INTEGRATED → DONE`（任何失败保留现场日志并支持定点续跑）。

---

### WF-01：概念设计、美术圣经与风格锁定 2D 资产工厂
- **适用产物**：角色三视图、场景概念图、风格锚点（Style Anchor）、2D 精灵与序列帧、无缝 PBR 材质贴图、UI 图标/HUD 元素、小地图与技能图标。
- **核心本地栈**：ComfyUI (`127.0.0.1:9091`) + **`Qwen Image 2.1`**（`qwen_image_2.1_int8_convrot` + `qwen3vl_8b_int8_convrot` + `qwen_image_2.1_vae_bf16` 原生 RGBA 透明通道 + 统一 Edit 编辑模式）+ `SD 3.5 Large FP8` 备选 + Python 自动无缝融合与 PBR 贴图推导。
- **标准流程**：
  1. **锁定 Style Anchor**：由人工审批 3–5 张核心风格锚点图，固化色板、光照、笔触与正向/负向提示词模板。
  2. **多视图一致性生成**：角色/关键道具使用 `Qwen-Image-Edit-2511` 生成严格正/侧/背 A-Pose 参考图（纯色背景、无遮挡、四肢与躯干分离），直接供 WF-03/WF-04 使用。
  3. **2D 游戏资产批产**：精灵/图标走 `LayerDiffuse` 或 `BiRefNet` 抠图 → 自动裁边、统一锚点、打包 Atlas SpriteSheet + JSON 元数据；地形/墙面材质启用无缝平铺（Seamless Tiling）并派生 Normal/Roughness/AO 贴图。
- **自动化 QA 门禁（Gate 2-2D）**：分辨率为 2 的幂次或符合 UI 规范、Alpha 边缘无白边/杂点、无缝贴图边缘连续性检测、VLM 风格一致性评分 ≥ 7.5/10。

---

### WF-02：像素艺术、2.5D 与体素/精灵堆叠工厂
- **适用产物**：高质量像素风场景、动态光照像素精灵、可 360° 旋转的 2.5D 精灵堆叠（Sprite Stack）资产、独立精品像素游戏全套美术。
- **核心本地栈**：`~/workspace/pixelart-gaussiansplat`（Crucible 代码化 SDF 高斯泼溅 + GLB 切片堆叠工具链）+ `make-pixel-splats` 规范 + ComfyUI 像素化辅助。
- **标准流程**：
  1. **路线 A（代码化像素场景）**：基于 SDF 编写几何与烘焙光照 → 渲染高斯泼溅 → 施加限定色板、抖动（Dither）与本体色轮廓线（Crisp Ink）→ 导出无头序列帧与景深分层。
  2. **路线 B（3D 转 2.5D 精灵堆叠）**：从 WF-03/WF-04 产出低模 GLB → 沿 Z/Y 轴等距切片为像素层图集（Sprite Stack Sheet）→ 导出至 Godot 2D / Three.js 渲染器实现丝滑任意角度旋转。
- **自动化 QA 门禁**：色板严格命中 Art Bible 索引表、像素对齐无亚像素模糊、切片层高与引擎投影比例一致。

---

### WF-03：静态 3D 道具、模块化建筑与环境工厂
- **适用产物**：小/中/大型道具、模块化建筑构件（墙/角/门窗/屋顶/楼梯）、植被树木、可交互物件。
- **核心本地栈**：ComfyUI `TRELLIS.2-4B`、`Espalier` + `UltraTEX`、`Hunyuan3D 2.1`、`TripoSG`、`TreeGen`、Blender 5.3 无头 Python（复用 `local-atelier/atelier/` 与 `arpg-scripts/scripts/atelier/`）。
- **标准流程**：
  1. **资产规格建档**：填写 `AssetSpec`（真实世界高度 `targetHeightM`、面数预算、贴图尺寸、模块化网格对齐尺寸如 `2m × 2m × 3m`）。
  2. **双路线几何与纹理生产（按资产级别选型）**：
     - *常规道具/中景资产*：**TRELLIS.2-4B 两段式**（`1024_cascade` 速出 / `1536_cascade` 精模 → `Trellis2MeshTexturing` 防止黑贴图）。
     - *英雄资产/核心建筑（AAA 级）*：**Espalier 全流程**（`--paint none --dinov3 ... --texture 4096`）与 **Espalier Unwrap + UltraTEX** 双路出图，由 VLM/人工 A/B 择优。
     - *植被/树木*：调用 程序化空间殖民植被生成脚本（`treegen`） 专用程序化管线，避免体积生成导致的面数爆炸。
  3. **Blender 5.3 标准化精加工**：焊接与去噪（`weldglb.py` / `clean_mesh.py`）→ 归零底面中心枢轴 (`Y_min = 0`)、朝向 `+Z`、缩放至真实米制 → 智能减面（`decimate.py`）与 UV 检查（`uvprep.py`）→ 生成 LOD0/LOD1/LOD2 与简化碰撞体（Convex/Box）→ 压缩导出运行时 GLB（`glb_shrink.py`）。
- **初始面数与贴图预算**：小道具 `500–5k tris / 512–1024px`；中型/交互道具 `2k–15k tris / 1024px`；英雄/建筑模块 `8k–30k tris / 2048px`（Web/Three.js 减半，Godot/UE5 可放宽）。
- **自动化 QA 门禁（Gate 2-3D）**：非空/无非流形/无孤立碎片（`meshcheck.py`）、包围盒尺寸误差 < 2%、PBR 通道色彩空间正确（BaseColor sRGB，Normal/Roughness/Metallic/AO Linear）、Cycles 4 视图渲染 VLM 评分 ≥ 7.5/10。

---

### WF-04：可绑定角色与生物工厂（人形 / 四足 / 有翼）
- **适用产物**：玩家主角、重要 NPC、普通敌人、动物与幻想怪物（四足/飞龙等），含完整骨架、权重、武器挂点（Sockets）与碰撞胶囊。
- **核心本地栈**：`rig-pipeline/pipeline`（`s1`–`s4`）、`local-atelier/atelier/rigging.py`、`UniRig` / `Make-It-Animatable`（复杂拓扑备选）、Blender 5.3。
- **标准流程**：
  1. **标准姿势参考图（s1）**：经 WF-01 生成严格 A-Pose（人形）或标准展翼/站立图（有翼/四足），确保腋下、胯部无粘连。
  2. **高精几何与贴图（s2–s3）**：TRELLIS.2 `1536_cascade` 或 Espalier+UltraTEX 生成高保真网格 → `clean_mesh.py` 修复 → 分离可换装部件（武器、盾牌、头盔单独走 WF-03 并通过 Socket 挂载）。
  3. **自动骨架拟合与权重求解（s4）**：
     - 人形统一映射至 **Mixamo 65 骨标准拓扑**（`fit_biped.py`）；四足 28 骨、有翼 48 骨（`fit_skeleton.py`）。
     - 运行余切拉普拉斯 `bone_heat.py` 求解平滑权重 → `build_rig.py` 组装骨架与挂点（`socket_hand_r`, `socket_hand_l`, `socket_head`, `socket_back`）。
  4. **极限姿势变形自检（s4c）**：自动运行 `pose_test.py` 测试举臂、深蹲、扭腰、展翼等极限姿态并渲染联络表。
- **自动化 QA 门禁（Gate 2-Rig）**：全顶点权重归一化且无零权重飞点、肩/肘/髋/膝变形无严重塌陷或撕裂、标准骨骼命名 100% 匹配契约、挂点方向正确、脚底严丝合缝接地。

---

### WF-05：动画、战斗动作与状态机工厂
- **适用产物**：移动循环（Idle/Walk/Run/Turn/Jump/Fall/Land）、战斗连段（Windup/Active/Recovery/Hit/Block/Dodge/Death）、交互动作及引擎状态机配置。
- **核心本地栈**：本地 Mixamo 动作库（`local-atelier/tools/mixamo/`）+ `HY-Motion1`（ComfyUI 文本生成动作）+ Blender Control Rig 精修 + `motion_loop.py`（无缝循环裁剪）+ `pack_web.py` / GLB 动作打包 + `UniMate`（仅限原型/非商用验证）。
- **商业合规红线**：
  - **商用模式（默认）**：仅允许调用 Mixamo 重定向、HY-Motion1（核对许可）及 Blender 关键帧/程序化修正；**禁止调用 `UniMate`（CC BY-NC 4.0）**。
  - **原型探索模式**：可显式开启 `--allow-noncommercial` 使用 `UniMate` 快速采样打分验证动作创意，发布前必须替换为商用动作。
- **标准流程**：
  1. **动作清单与帧契约**：依据 `game-dev-combat-animation` 规范锁定每段战斗招式的前摇帧、判定帧（Hit Frame）、后摇帧与根运动策略（Root Motion vs In-Place）。
  2. **重定向与循环裁剪**：批量重定向到目标角色骨架 → `motion_loop.py` 消除循环跳帧 → `transfer_motion.py` 支持有翼生物地面/空中动作迁移与收翼。
  3. **多视角动作审查**：调用 `qa_anim.py` 生成 8 帧联络表与 MP4，检测脚滑、手臂扭曲、武器穿模与命中帧可读性。
- **自动化 QA 门禁（Gate 2-Anim）**：循环动作首尾骨位误差 < 阈值、脚底穿透地面帧数 = 0、动作包所有必需 Clip 名称齐备、命中帧与游戏判定窗口误差 ≤ 1 帧。

---

### WF-06：本地音频、配音（TTS）、配乐（BGM）与音效（SFX）工厂
- **适用产物**：角色全语音（含字幕时间轴）、动态分层背景音乐、环境循环音（AMB）、打击/交互/UI 音效（SFX）。
- **核心本地栈**：
  - **配音 TTS**：`Qwen3-TTS 1.7B`（角色音色克隆）、`CosyVoice3 0.5B`、`Higgs Audio v3`、`VibeVoice`
  - **配乐 BGM**：`ACE-Step 1.5 Turbo / XL`（主力，ComfyUI）、`YuE2`、`HeartLib`、`MusicGen`
  - **音效 SFX / 环境音**：`Stable Audio Open 1.0`（ComfyUI）+ `ffmpeg` 后处理链
- **标准流程**：
  1. **Audio Bible 锁定**：为每个角色绑定固定参考音色样本（Voice Seed WAV）、语速与情绪标签；每句台词分配全局唯一 `dialogue_id`（贯通文本、音频、字幕与唇形）。
  2. **批量生成与候选择优**：按分类提交 GPU0 队列生成 `RAW` WAV。
  3. **确定性音频母带处理（ffmpeg + Python）**：静音裁剪 → 降噪与高通滤波 → 响度标准化（对白 `-16 LUFS`、BGM `-20 LUFS`、SFX `-14 LUFS`）→ BGM/AMB 自动交叉淡化无缝循环点制作 → 导出引擎格式（`.ogg` / `.wav`）并生成 `dialogue_manifest.json`（含精确 `duration_ms` 与字幕断句）。
- **自动化 QA 门禁（Gate 2-Audio）**：采样率统一（48kHz）、无削波（Peak < -1dBTP）、无异常长静音、循环音首尾无爆音、每条台词均有匹配音频与字幕。

---

### WF-07：过场动画、剧情演出与宣传片工厂（源自 `cutscene-studio`）
- **适用产物**：游戏开场 CG、关键剧情过场视频、商店页实机/概念宣传片、角色展示短片。
- **核心本地栈**：复用 `$GF_CUTSCENE_DIR` 已验证流水线——`Qwen-Image-Edit-2511`（分镜首尾帧）→ `MiniMax H3`（`fl2va`/`ref2va` + 战斗/动作 LoRA）或 `LTX-2 19B` / `HunyuanVideo 1.5` → `SeedVR2` 超分 → `ffmpeg` 音画合成。
- **标准流程**：
  1. 分镜脚本 JSON → 生成一致性首尾关键帧。
  2. 每镜头生成 2–3 个候选片段 → 复用 `cutscene-studio` 的自动 QA 打分选优（清晰度、一致性、无崩坏）。
  3. 叠加 WF-06 产出的配音、音效、音乐与字幕，输出标准 H.264/VP9 MP4 或 WebM 导入引擎播放器。

---

### WF-08：多引擎装配、玩法开发、AI NPC 与无头自动化 QA 工厂
- **适用产物**：可玩 Vertical Slice、完整关卡、确定性玩法系统、混合式 AI NPC、自动化回归测试报告与可分发构建包。
- **引擎分级策略**：
  - **Tier-1a：Godot 4.7.2（主力桌面 / 2D & 3D 精品 AAA-Indie）**
    - 优势：本地 Linux 原生安装、体量轻、GDScript/C# 对本地 LLM 极其友好、文本化 `.tscn`/`.tres` 完美契合 Git diff、已通过 `arpg-kit-godot` 验证 **`xvfb-run` + GPU 离屏渲染固定机位自动截帧**！
  - **Tier-1b：Three.js / WebGPU（快速原型 / 网页跨端 / 像素高斯）**
    - 优势：零安装即开即玩、TypeScript 强类型约束、Playwright 无头浏览器全自动 E2E 测试与性能采样。
  - **Tier-2：Unity（本地已装）与 Unreal Engine 5（Windows 节点桥接）**
    - 定位：当项目明确要求 Lumen/Nanite 电影级写实 3D 渲染或 UE 生态时，由 Linux 工厂完成 WF-01 至 WF-07 全部资产与 QA，通过局域网 API / 共享存储推送到 Windows UE5 Editor Adapter 自动导入与打包。
- **玩法与关卡标准闭环**：
  1. **灰盒先行**：先用占位几何体构建关卡路径、视野、掩体、NavMesh 与核心循环（移动/战斗/交互/存档）。
  2. **混合式 AI NPC 接入**：游戏内仅在对话/决策触发点异步请求 GPU1 本地 LLM（结构化 JSON Schema 约束 `intent`, `dialogue_text`, `emotion`, `suggested_action`），由引擎确定性规则层校验后生效；超时（>2.5s）自动回退预设台词，绝不阻塞主线程。
  3. **全自动无头试玩与视觉回归（Gate 3–5）**：
     - Godot：运行 `xvfb-run` 启动测试场景，自动执行移动/战斗/存档重启测试，并按固定机位脚本抓拍 `shots/qc/*.png` 交由 VLM 审查光照、穿模、UI 遮挡。
     - Three.js：运行 Playwright 无头测试，校验零 Console Error、帧时间 1% low、操作响应与多分辨率布局。

---

## 五、Game Factory 引擎软件架构与实施路线图

下一步开发 `<REPO_ROOT>` 时，整个工厂本身是一个**可复用、引擎无关的本地生产平台**，每个具体游戏只是该平台产出的一个独立项目目录。

### 5.1 推荐仓库目录结构

```text
<REPO_ROOT>/
├── docs/
│   ├── reference-local-ai-3d-game-spec-v2.0.md   # 参考规范 v2.0 归档
│   └── GAME_FACTORY_ARCHITECTURE.md              # 本文档：本地总架构与工作流规范
├── factory/                                      # 工厂核心引擎 (Python)
│   ├── orchestrator/                             # TaskSpec 状态机、弱 LLM 提示词约束与路由
│   ├── scheduler/                                # GPU0 互斥锁/显存回收 + GPU1 LLM/VLM 客户端
│   ├── recipes/                                  # 黄金配方库 (ComfyUI JSON / Blender / Espalier / Audio)
│   ├── workers/                                  # 受控执行器 (comfy_worker, blender_worker, rig_worker, audio_worker, video_worker)
│   ├── qa/                                       # 确定性几何/绑定/动画/音频校验器 + VLM 视觉审查官
│   ├── registry/                                 # Asset Manifest 数据库、版本晋级与商业许可审计
│   └── adapters/                                 # 引擎适配器 (godot_adapter, threejs_adapter, unity_adapter, ue5_bridge)
├── kits/                                         # 经过验证的游戏骨架模板 (供弱 LLM 填槽扩展)
│   ├── godot-2d-action/
│   ├── godot-3d-arpg/
│   ├── threejs-3d-action/
│   └── pixel-splat-2.5d/
├── schemas/                                      # 强类型 JSON Schema (TaskSpec, AssetSpec, NPCDialogue, QAReport)
├── cli/                                          # 统一命令行入口 `gf` (gf init / gf asset / gf qa / gf build)
└── projects/                                     # 指向 $GF_DATA_ROOT/projects 的软链（隔离大文件）
```

### 5.2 分阶段实施路线图（从基础设施到 AAA 闭环）

| 阶段 | 目标 | 核心交付与验收标准 |
| --- | --- | --- |
| **Phase 0：规范与基座** | 建立仓库、数据盘分层、Schema 与 GPU0 调度器 | `$GF_DATA_ROOT` 挂载就绪；`gpu_scheduler` 单卡互斥锁 + ComfyUI/Strata 健康探针跑通 |
| **Phase 1：静态 2D/3D 资产闭环** | 封装 WF-01 与 WF-03 + 确定性 QA + VLM 裁判 | 一条命令 `gf asset build <spec.json>` 完成从概念图 → TRELLIS.2/Espalier → Blender 规范化 → Cycles 4视图 VLM 审查 → `manifest.json` 晋级 |
| **Phase 2：角色、绑定与动作闭环** | 封装 WF-04 与 WF-05（含商用许可闸门） | 自动完成 A-Pose → 3D → Mixamo-65 绑定 → 权重/极限姿势检测 → Mixamo/HY-Motion 打包 → 动作联络表 QA |
| **Phase 3：音频与过场闭环** | 封装 WF-06 与 WF-07 | 一条命令生成标准化响度的 `VO_`/`SFX_`/`AMB_`/`MUS_` 与字幕表；跑通 `cutscene-studio` 过场视频管线 |
| **Phase 4：引擎适配与无头 QA** | 完成 Godot 4.7 & Three.js Starter Kits + WF-08 | `gf project init --kit godot-3d-arpg` 生成可玩灰盒；自动热替换 Phase 1–3 资产；`xvfb-run` 无头截帧 + VLM 关卡验收通过；接入混合式 AI NPC |
| **Phase 5：弱 LLM 全自动演练** | 用本地 12B–27B 模型（如 Strata / Qwen3.8-27B）作为唯一驾驶员 | 仅凭自然语言创意，在零人工写代码的前提下，通过工厂流水线产出 1 个 10 分钟可玩的 2D 或 3D Vertical Slice 并通过全部 7 级门禁 |

---

## 六、商业合规与安全防线

1. **许可标签强制字段**：`assets/manifest.json` 中每项资产必须携带 `license_tier`（`commercial_safe` | `prototype_only` | `requires_review`）。
2. **发布门禁自动拦截**：执行 `gf build --release` 时，若依赖树中存在 `prototype_only`（例如由 `UniMate` CC BY-NC 4.0 生成的动作）或未登记许可的第三方素材，构建器直接阻断并输出替换清单。
3. **工具网关白名单**：LLM 仅能通过 `schemas/` 定义的参数调用预注册 Worker，严禁拼接任意 Shell 命令、严禁修改 `$GF_APPS_ROOT/espalier` 等上游工具源码、严禁越界删除 `RAW` 原始资产。
