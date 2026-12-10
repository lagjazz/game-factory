# 实测报告：绑骨引擎 A/B 基准对比 & Game Factory P0 3D 管线验收 (2026-12-09)

> **测试环境**：Ubuntu Linux · GPU0 RTX 3090 (24GB) · Blender 5.3.0 · `$GF_DATA_ROOT`

---

## 一、自动绑骨 A/B 实测对比（`MIA v2` vs `SkinTokens` vs 混合模式 vs `rig-pipeline`）

### 1.1 量化指标汇总（Blender 5.3 确定性体检）

测试资产：
- **人形角色**：`<LOCAL_RIG_PIPELINE>/runs/human_e2e/textured.glb`（红发游侠，92,598 顶点，带大衣下摆、腰包与高筒靴）
- **飞龙生物**：`<LOCAL_RIG_PIPELINE>/runs/dragon_trellis/textured.glb`（四足双翼飞龙，带翼膜与长尾）

| 测试项 | 引擎方案 | 耗时 | 骨骼数 | Mixamo 命名 | 零权重顶点 | 未归一化顶点 | >4 骨骼影响 | 平均影响骨/点 | 纹理保持 | 极限姿势肉眼验收 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **人形-基线** | `rig-pipeline` (`fit_biped`+`bone_heat`) | — | 65 | 65 ✅ | 0.01% | 0 | 0 | 3.08 | 2 张 ✅ | 整体可用，肩部骨滚转角略前倾，大衣权重偏软 |
| **人形-A** | **`Make-It-Animatable v2` (`mia_rig.py`)** | **15.0s** | 52 | **52 ✅** | 0.01% | 0 | 0 | **1.98** | 2 张 ✅ | **最佳人形实测**：举臂肩部干脆无塌陷、跨步靴筒与大衣下摆过渡自然、零穿模，直通 Mixamo 动作库 |
| **人形-B** | **`SkinTokens` (`TokenRig` GRPO)** | ~50s | 52 | 0（`bone_i`） | 0.01% | 0 | 0 | 2.91 | 2 张 ✅ | 局部变形极其干脆无飞点、零跨部件权重渗漏；因无 Mixamo 命名需重映射才能直套 Mixamo |
| **人形-C** | **混合模式** (`MIA v2` 骨架 + `SkinTokens --use_skeleton`) | ~68s | 52 | 需还原* | 0.01% | 0 | 0 | 3.18 | 2 张 ✅ | 成功保留 MIA 52 骨拓扑并叠加 GRPO 离散权重；实测发现导出会把骨名重置为 `bone_i`，已在 `rig_worker.py` 补齐按坐标自动还原 `mixamorig:*` 骨名 |
| **飞龙-基线** | `rig-pipeline` (`fit_skeleton` 48 骨) | — | 48 | — | 0.01% | 0 | 0 | 3.20 | 2 张 ✅ | 仅对严格匹配 48 骨模板的有翼四足龙有效 |
| **飞龙-B** | **`SkinTokens` (`TokenRig` GRPO)** | **32.2s** | **78** | — | 0.01% | 0 | 0 | 3.88 | 2 张 ✅ | **最佳异形/生物实测**：零模板自动预测 78 骨，翼膜、颈、尾、四肢弯曲顺滑无撕裂，泛化能力碾压手写模板 |

> 渲染联络表存档路径：`$GF_DATA_ROOT/benchmarks/rigging_ab/qa_sheets/*_pose.png`

### 1.2 Game Factory 默认绑骨路由策略（基于实测锁定）
1. **标准人形角色 / NPC / 玩家（需要直通 Mixamo 动作库）**：首选 **`mia_v2`**（15s，52 骨标准 `mixamorig:*` 命名，权重最利落 `avg_inf=1.98`）；遇厚重多件铠甲或复杂衣摆穿模时切换 **`mia_skintokens_hybrid`**（MIA 骨架 + SkinTokens GRPO 权重 + 自动还原 Mixamo 骨名）。
2. **所有非人形生物 / 怪物 / Boss / 机械体**：首选 **`skintokens`**（MIT 许可，30s 级零模板全自动高精度骨架+防渗漏蒙皮），**彻底淘汰脆弱的手写硬编码模板**。

---

## 二、Game Factory Phase 0 + P0 工具链端到端实测结果

### 2.1 `gf doctor` 全项通过
- **已部署环境**：`$GF_DATA_ROOT/.venv` + `~/.local/bin/gf` CLI
- **全部验证工具**：Blender 5.3、Godot 4.7.2、MIA v2、SkinTokens (`.venv` + FlashAttention 2)、UniRig、`gltf-transform 4.5.1`、`gltfpack 1.3`、`toktx v4.4.2` (KTX2/BasisU)、`QuadWild-BiMDF` (`ReQuad v0.11.3`)、`PyMeshFix 0.18.1`、`PyMeshLab 2025.7`、`Manifold3D 4.0`、`CoACD 1.0.14`、`xatlas 0.0.11`、ComfyUI API (`:9091`)。

### 2.2 静态 3D 端到端实测（`arpg-scripts` 54.6 MB 原始 TRELLIS 道具 `cart.glb`）
执行命令：`gf asset-build examples/prop_cart_spec.json`
- **归一化**：精确缩放至 `1.35m`（误差 `0.0%`），底面严丝合缝接地（`min_z = 0.0m`）。
- **物理碰撞体 (`CoACD`)**：22.5s 自动生成 **16 块近似凸包碰撞体**（`emberlight_cart_collider.glb`，102 KB）。
- **双引擎运行时压制（1024px KTX2 硬件纹理）**：
  - **Godot 4.7 输出**（`Draco + KTX2`）：`54.6 MB → 2.4 MB`（**体积直降 95.6%**）
  - **Three.js / WebGPU 输出**（`Meshopt + KTX2`）：`54.6 MB → 3.6 MB`（**体积直降 93.4%**）
- **确定性 QA 门禁验证**：成功拦截原始 83 万面模型超 `tri_budget=12000` 预算（标记 `FAIL`），证实外部硬裁判不会像弱 LLM 一样盲目放行超标资产。

### 2.3 几何修补 & 减面实测（`human_e2e/clean_trellis.glb`，120,000 面）
- **`PyMeshFix` 水密与自相交修复**：**1.85 秒**彻底清除 **1,433 个自相交三角面**，输出 100% 水密零相交网格。
- **`PyMeshLab` QSLIM 减面**：**1.56 秒**精确从 `117,940` 面降至 `12,000` 面。
- **`QuadWild-BiMDF` 纯四边面重拓扑**：实测 **25.86 秒**完成完整特征线追踪与纯四边面重建（输出 `human_quadwild.glb`，23,194 顶点 / ~2.3 万四边面，单连通体 `body_count=1`，法线朝向 100% 一致，835 KB）。
