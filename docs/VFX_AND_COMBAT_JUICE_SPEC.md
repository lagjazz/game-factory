# Game Factory — 全本地 VFX 特效管线与 AAA 打击爽感（Combat Juice）工程规范 (v1.0)

> **参考与吸收**：综合本地已验证的 `local-atelier/docs/VFX_OPENSOURCE.md`、`local-atelier/docs/GAME_DEV_SKILLS_GUIDE.md`、`arpg-kit-godot/REQUIREMENTS.md` 以及本地技能 `create-game-vfx`、`design-action-combat`、`game-dev-combat-skill-polish` 的实战经验，补齐 **WF-09（全本地 VFX 特效工厂）** 与 **CombatJuiceController（打击爽感标准化引擎模块）**，使弱本地 LLM 也能通过参数填槽产出 3A 级视听与手感体验。

---

## 一、全本地 VFX 特效获取、生成与多引擎管线（WF-09）

游戏中的光影、粒子、刀光、法术、火焰、爆炸、受击火花**绝不能让弱本地 LLM 从零手写 GLSL 或堆砌廉价纯白圆片**。Game Factory 采用 **“4 大本地来源 + 数据驱动预设库”** 策略：

### 1.1 VFX 资产的 4 大全本地来源

| 来源 | 获取方式与本地落盘路径 | 适用特效类型 | 许可与优势 |
| --- | --- | --- | --- |
| **1. 开源 Shader / 粒子库（算法复用）** | • **Three.js / WebGL**：移植 `vfx3d-arsenal`（`SlashArc3D` 挥砍弧、`RibbonTrail3D` 刀光、1024-slot GPU 黑体冷却火花池）、`three.quarks`（JSON 声明式粒子，支持手动 `update(dt)`）、`Elemental Sandbox / threejs-vfx`（施法指示器、SDF 地面焦痕、闪电链）<br>• **Godot 4.7（主力）**：原生 **`GPUParticles3D` / `GPUParticles2D`**（内置子发射器、物理碰撞反弹、湍流、丝带拖尾）+ `godotshaders.com` 精选开源 Shader | 刀光拖尾、受击火花、火盆余烬、冲刺残影、地面焦痕、法术指示器、静水塘/树叶风摆（复用 `local-atelier` `dioramaWater` / `dioramaFoliage`） | 100% **MIT / CC0**，纯程序/零外部云依赖，支持固定步长无头复现 |
| **2. 本地 ComfyUI 黑底 VFX 贴图生成** | ComfyUI (`127.0.0.1:9091`) 预置 5 个黄金配方，生成黑底灰度/RGBA 贴图入库 `$GF_DATA_ROOT/vfx-library/textures/` | ① 挥砍月牙/弧光遮罩<br>② 冲击波环 & 地面裂纹/焦痕 Decal<br>③ 软烟雾/火星/能量团<br>④ 无缝 Perlin / Voronoi / Curl Noise 扰动图（驱动一切火焰/水波/护盾/热浪）<br>⑤ 4×4 序列帧火焰/雷电精灵表 | 实测**黑底手绘感贴图 + Additive 混合 + 调色板映射**远胜纯程序线条；彻底告别“激光线/大白圈”廉价感 |
| **3. Blender 5.3 离线烘焙 Flipbook 序列帧** | Blender 无头脚本驱动 Mantaflow / Shader 渲染透明底 4×4 或 8×8 序列帧图集（PNG → WebP/KTX2） | 写实/半写实**火焰、爆炸、浓烟、魔法漩涡、水花** | 100% 本地自产、零版权风险、体积光感远超 2D 噪声 |
| **4. 一次性 CC0 免费特效基础包 + 英雄级 3D 实体** | • 下载 **Kenney Particle Pack (CC0)** 等开源 CC0 贴图沉淀至 `$GF_DATA_ROOT/vfx-library/cc0/` 离线复用<br>• **突破 6 分天花板秘诀**：核心大招（召唤巨锤、冰晶尖刺、熔岩裂柱、符文长矛）必须走 **WF-03 生成 5k–12k 面 3D 英雄实体**，再在外围包裹粒子与点光源 | 基础通用火花/光晕；Boss/主角招牌大招的核心视觉锚点 | 依据 `game-dev-combat-skill-polish` 实测：纯粒子技能视觉易卡在 6 分，带 3D 英雄实体的技能可直接突破 7–9 分 |

### 1.2 面向弱 LLM 的数据驱动 `VfxPreset` 注册表
- 工厂在 Godot 4.7 与 Three.js Starter Kit 中内置 **20+ 经过验收的参数化 VFX 预设**（`vfx.slash_arc`、`vfx.hit_spark_burst`、`vfx.ground_slam_crater`、`vfx.brazier_fire`、`vfx.dash_afterimage`、`vfx.status_burn` 等）。
- 弱本地 LLM 只需在技能/场景 JSON 里填写语义参数（如 `{"preset": "vfx.hit_spark_burst", "palette": "ember_blackbody", "scale": 1.3, "socket": "weapon_tip"}`），绝不手写 Shader 胶水。

### 1.3 VFX 视觉与性能硬红线（来自实战踩坑总结）
1. **颜色走黑体辐射冷却（白 → 黄 → 橙 → 红）** 并与场景主色调协调，**严禁**违和的日式发光魔法阵或荧光大白圆盘（遮挡敌人身体的白光必扣分）。
2. **光照放外不放内**：特效动态点光源放在物体外侧/朝向施法者 `0.8–1.0m` 处（80ms 快速衰减），放进模型内部照不到任何东西，贴地放则像廉价圆盘。
3. **刀光必须沿真实运动轨迹采样**：相机朝向渐变宽度的 `RibbonTrail3D`（边缘噪声溶解），绝不用僵硬等宽细线（看起来像激光或 debug 线）。
4. **确定性步进与性能预算**：所有粒子系统必须支持手动 `step(dt)`（兼容无头逐帧录屏 QA）；强制对象池复用、零每帧 GC 分配、Draw Call 峰值 `< 200`；提供无障碍 `reduced_motion` 降级模式。

---

## 二、AAA 级打击爽感（Combat Juice）系统化工程架构

打击爽感不是零散的“加个白闪”，而是以**精确命中帧 $t = 0$** 为原点，跨越 **时间、视觉、镜头、物理、声音、操控** 6 大通道协同爆发的精密编排。

### 2.1 六大感官通道协同时间轴（以重击命中帧 $t = 0$ 为基准）

```text
t = -180ms .. -1ms : [前摇 Anticipation] 武器后拉蓄力 + 蓄力微光/呼啸风声 + 地面/武器预警 Telegraph
t =    0ms         : [权威接触 Contact]  武器碰撞体命中目标（绝不在按键瞬间提前触发！）
t =    0ms .. 90ms : [非对称顿帧 Hitstop] 冻结攻击者与受击者骨骼动画；但火花粒子/点光源/镜头继续走！
                     受击敌人同步沿受击方向做 ±3cm 高频微颤（Hit-Jitter）
t =    0ms .. 80ms : [受击高亮 Hit Flash] Fresnel 边缘强光 + 80% 暖白/元素色 Emissive 叠加并指数衰减
t =    0ms .. 60ms : [命中爆点 VFX]      极小高亮核 + 黑体冷却方向性火花飞溅 + 0.8m 处短命点光源闪亮
t =    0ms .. 180ms: [镜头动力学 Camera] 沿攻击方向单轴微震（Trauma 衰减）+ FOV 收窄 2° 后弹簧回弹
t =    0ms .. 220ms: [三频段音效 Audio]  瞬态脆响(2-8kHz) + 中频肉感(200-1.5kHz) + 低频重击(40-120Hz)
                     + 音高随机 ±8% + BGM 120ms 瞬态闪避（Sidechain Ducking）
t =   90ms .. 350ms: [释放与余韵 Follow] 顿帧结束瞬间猛然释放方向性击退冲量 + 方向性受击硬直动作 + 地面焦痕/尘土
```

### 2.2 四档标准化打击感预设表（内置于 `CombatJuiceController`）

弱本地 LLM 开发技能或招式时，只需指定 `juice_tier` 即可自动联动全部 6 个通道，无需手动调参：

| 档位 (`juice_tier`) | 顿帧 `hitstop_ms` | 局部/全局冻结 | 受击微颤 `jitter_m` | 受击发白 `flash_ms` | 镜头微震 `shake_trauma` | FOV 推拉 `fov_punch_deg` | 屏幕微效 | 音频分层 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **`light`**（轻击/连段前段） | `35–45 ms` (2–3 帧) | 仅双方角色 | `0.015 m` | `55 ms` | `0.15`（极轻单轴） | `0°` | 无 | 瞬态 + 中频（音高 ±10%） |
| **`medium`**（重连段/常规技能） | `65–80 ms` (4–5 帧) | 仅双方角色 | `0.025 m` | `75 ms` | `0.32`（方向性冲击） | `-1.0°` | 无 | 瞬态 + 中频 + 轻低频 |
| **`heavy`**（蓄力重击/破韧） | `100–120 ms` (6–7 帧) | 双方角色 + 0.3x 局部慢放 | `0.035 m` | `90 ms` | `0.55`（方向冲击+衰减） | `-2.2°` | 45ms 微弱色差 | 全三频 + 120ms BGM 闪避 |
| **`crit_finisher`**（暴击/弹反/处决） | `130–160 ms` (8–10 帧) | 短暂极慢镜头 (`time_scale=0.15` 120ms) | `0.04 m` | `110 ms`（金色/元素边缘） | `0.75`（克制防晕上限） | `-3.5°` | 60ms 边缘暗角+色差（**禁全屏刺白**） | 全三频 + 金属回响尾音 + 200ms BGM 闪避 |

### 2.3 决定“爽不爽”的 5 个关键细节（远超基础顿帧+闪白）
1. **输入缓冲（Input Buffering，120ms）与取消窗口（Cancel Window）**：在收招末段提前按闪避/下一段连击自动缓存执行，彻底消除“按键失灵”的迟钝感。
2. **弧形挥砍错帧命中（Staggered Multi-Hit）**：一刀横扫砍中 3 个敌人时，按刀锋经过顺序错开 `1–2 帧` 依次触发火花与音效，手感层次感立刻翻倍。
3. **非对称顿帧（Local Hitstop）**：顿帧时只冻角色动画、**绝不冻粒子火花与镜头震动**，让停顿帧充满爆裂张力而非“卡顿掉帧”。
4. **方向性受击硬直（Directional Hit-React）**：命中目标不仅掉血条，必须播放对应方向的踉跄/后仰/破防跪地动作——**受击反应占打击可读性的 50%**。
5. **绝对禁止刺眼纯白全屏闪屏 & 过度晃动**：全屏纯白闪屏会伤眼且破坏画面层次；所有屏幕震动必须提供 `reduced_motion` 开关（关闭时自动转为更清晰的边缘高亮 + 顿帧 + 音效强化）。

---

## 三、VFX 与打击爽感的自动化可测量验收（Gate 4-Juice）

为了确保弱 LLM 改代码不会把打击感改坏，Game Factory 将**定格步进录帧法（Stopped, Stepped Clock）**纳入 Gate 4 自动化测试：
1. 在 Godot 4.7（`xvfb-run`）或 Three.js（Playwright）中冻结实时时钟，以固定步长 `dt = 1/60s` 步进执行一次标准攻击；
2. 自动导出 **16 帧 Contact Strip（接触联络条）** + 命中瞬间特写帧 + `combat_timing.json`；
3. **确定性断言**：
   - `hitstop_start_frame == flash_start_frame == vfx_spawn_frame == contact_frame`（0 帧对齐误差）；
   - `knockback_start_frame >= contact_frame`（严禁未击中先飞出去）；
   - 峰值 Draw Call `< 200`，攻击结束 2 秒后临时特效节点与粒子全部归零回收（无内存/节点泄漏）；
4. 将 16 帧联络条送入 GPU1 `Strata-Vision` VLM 按 `Readability` 与 `Art` 双量表盲评打分。

---

## 四、落地到 Game Factory 的实施清单

1. **VFX 离线资产库初始化**：在 `$GF_DATA_ROOT/vfx-library/` 建立 `textures/`（ComfyUI 生成的黑底噪声/刀光/裂纹/烟雾）、`flipbooks/`（Blender 烘焙火焰/爆炸序列帧）与 `cc0/`（Kenney 等开源 CC0 粒子贴图）。
2. **`factory/workers/vfx_worker.py`**：封装 ComfyUI 黑底 VFX 贴图配方 + Blender Flipbook 烘焙脚本。
3. **`kits/godot-3d-arpg/` 内置 `CombatJuiceController.gd` + `VfxManager.gd`**：开箱即带 4 档打击感预设（顿帧/微颤/Hit Flash Shader/方向性微震/FOV 弹簧/三频段音频随机池）与对象池粒子管理器，供本地 LLM 填槽直用。


---

## 附录：R24 大作手感术语与精准施工指令对照表（强制供本地 LLM 遵循）

> 禁止向本地 LLM 下达“打击感爽一点 / 手感丝滑一点 / 画面别卡”等模糊指令，一律替换为下表标准工程机制：

| 模糊说法（禁止） | 精准大作施工词（已在 `kits/godot-3d-arpg/` 中默认实装） |
|---|---|
| 打击感强一点 | 分级顿帧（轻 `85ms` / 重 `155ms` / 终结 `190ms` + 剑刃微震）、重击前半拍 **BGM 压音留白（`-14 dB`）**、物理受击后仰 + 弹性挤压形变、指数减速滑行击退、3D 弹跳伤害飘字 |
| 操作流畅一点 | **`180ms` 输入预存（Input Buffering）**防吞键、起步加速与减速惯性、平台跳跃土狼时间（`80–120ms`）与松键变速跳 |
| 越玩越上头 | 连续命中 **五声音阶上行（Pitch Escalation）** + 跳动连击计数、波浪式刷怪心流（压力堆怪 → 爆发清屏 → 3 秒喘息） |
| 挨打有紧张感 | **方向性屏幕边缘红弧提示**（不糊屏）+ 挨打瞬间 **`0.24s` BGM 低通滤镜闷音（620 Hz）** |
| 难度公平爽快 | **大厂暗箱偏袒**：主角受击框比视觉略小、最后 15% 血暗中减伤 40% + 残血 **1 HP 锁血保命**、强敌重击前地面红圈预警 + 挥空后 **`1.5s` 破绽虚弱窗口**（反击必出 `1.5x` 暴击终结） |
| 网页/手机端别卡 | 开局第 1 帧 **Shader 离线预热（Prewarm）** 消灭首招卡顿、粒子与飘字走对象池/MultiMesh 实例化上限控制、固定步长逻辑 |
