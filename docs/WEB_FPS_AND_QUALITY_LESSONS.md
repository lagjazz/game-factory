# Game Factory — 3D Web/FPS 开发硬红线与踩坑复盘清单 (Mandatory Checklist)

> 本文档沉淀自 **IRON RIFT** 与多款 3D 动作/射击游戏的实战纠偏记录。凡后续使用 `gf` 创建 3D 游戏（FPS / TPS / ARPG / TD），**开工前与验收前必须逐条核对，严禁重犯！**

---

## 1. 严禁静态人形模型「四肢僵硬飘移」
- **踩过的坑**：只跑了 `gf gen3d` + `gf prop-prep` 生成静态 `.glb`，在 Three.js 里靠 `Math.sin` 上下浮动平移，导致敌人像僵硬雕像在地面滑行。
- **强制规范**：
  1. 优先查清 `gf` 共享库 `/mnt/ai/apps/asset-library/ready/chars/` 里已有绑骨角色（如 `soldier_modern_*_mixamo.glb`、`scifi_*.glb`）。
  2. 凡新生成的人形/Boss 角色，**必须**走 `gf rig` (`mia_v2`，52 根 Mixamo 标准骨骼，`unnormalized_verts == 0`) 入库，严禁把未绑骨人形放入 `ready/chars/`。
  3. 必须编写 `kits/web/chars/<name>.json` 并通过 `gf web-char` / `web_game._characters()` 烘焙 **真实持枪手骨绑定 + 至少 7 套真人动捕动作**（`idle / aim / walk / run / fire / hurt / death`）。
  4. 运行时必须使用 `SkeletonUtils.clone` + `THREE.AnimationMixer` 播放骨骼动画，并在自动化测试中断言 `clipCount >= 7`。

## 2. 必须严格接入 `gf` 消除滑步算法（严禁手猜 `timeScale`）
- **踩过的坑**：随便写 `movedSpeed / 4.6` 控制动画速度，不锁脚、不同步步态相位，导致角色走路/奔跑时脚底打滑。
- **强制规范**：
  1. 必须直接复用 `kits/web/core/anim/` 内置的三件套：
     - **`gait.js` (`gaitsOf`, `phaseAt`, `plantedAt`, `timeAt`)**：加载角色时实测每个 `walk`/`run` 片段的真实地面移速与落脚帧。
     - **`footlock.js` (`FootLock`, `legsOf`, `twoBoneIK`)**：每帧将处于 `planted` 状态的脚踝通过两骨 IK 钉死在世界坐标落点。
     - **`inertia.js` (`Inertia`)**：切换步态时按 `phaseAt`/`timeAt` 对齐步态相位并用惯性平滑过渡，零跳帧。
  2. 角色根节点严格接地 `y = 0`，严禁任何虚假上下 `bob` 浮空。

## 3. 严禁手写粗糙积木场景与幼稚 Canvas 贴图
- **踩过的坑**：用 `THREE.BoxGeometry` 手搭集装箱/龙门吊/路灯，并用 Canvas `fillRect` 画地面，质感低幼。
- **强制规范**：
  1. 优先从 `gf` 共享库（`ready/props/`, `ready/buildings/`, `ready/vehicles/`, `ready/textures/`）或本地已购 Unreal 资产包（`/mnt/mybook/download/UnrealAssets/01_Unreal_Packs/Enviroment/`）提取写实模型与 PBR 贴图。
  2. 使用 `gf ue-export --meshes` → `gf unity-model` → `gf assets add` 批量转入 `gf` 共享素材库并更新 `catalog.json`（运行 `gf assets check` 必须 `0 problems`），确保所有游戏复用。
  3. 地面与大面积材质必须使用 **真实照片扫描 PBR 三贴图（`albedo + normalMap + roughnessMap`）**，并配合 `THREE.PMREMGenerator` 环境反射贴图，严禁纯色块或假圆点水渍。

## 4. 必须优先使用 `ready/sounds/combat/` 真实战争录音
- **踩过的坑**：音效映射成远距枪声或退化到 WebAudio 合成器嘟嘟声，忽略了 `/mnt/ai/apps/asset-library/ready/sounds/combat/` 里现成的专业多轨战争录音。
- **强制规范**：
  1. 射击类游戏默认映射 `war_rifle`、`war_shotgun`、`war_mg`、`war_carbine`、`missile_launch`、`war_boom`、`war_mag_out`、`war_mag_in`、`war_cock`、`war_dry`、`war_flesh`、`war_metal`、`war_concrete`、`war_whiz`、`gore_hit`、`war_pain`、`war_death`、`war_shout`、`footstep_stone`、`war_pickup`、`boss_braam`、`alarm_horn`。
  2. 自动化门禁必须断言 `audio.buffers.size >= 20`（确保真实音频已解码加载而非合成降级）。
  3. 严格执行音频生命周期：`Esc` 暂停瞬间将 `worldGain` 与 `musicGain` 归零、保留 UI 音、恢复后还原；注意 `exitPointerLock()` 不能触发二次 `togglePause()` 竞态！

## 5. 必须严格遵循 `docs/VFX_AND_COMBAT_JUICE_SPEC.md` 打击爽感与爆头标准
- **强制规范**（见 [VFX_AND_COMBAT_JUICE_SPEC.md](VFX_AND_COMBAT_JUICE_SPEC.md)）：
  1. **非对称局部顿帧（Local Hitstop）**：只冻结受击敌人的骨骼动画，粒子火花/镜头震动/飘字继续运行，绝不卡死整屏。
  2. **四档标准预设**：`light` / `medium` / `heavy` / `crit_finisher`，联动 **受击高频微颤（Hit-Jitter）+ 暖白/金色 Emissive Hit-Flash + 黑体冷却方向火花（白→黄→橙→红）+ 外置 0.8m 短命点光源（80ms）+ 镜头 Trauma 微震与 FOV 弹簧 + BGM 120–200ms 侧链压音（Sidechain Ducking）**。
  3. **独立 Headshot（爆头）系统**：`2.5×` 爆头伤害倍率、金/红双层爆头准星反馈、3D 投影 `HEADSHOT` 金色飘字、五声音阶上行爆头击杀脆响、大幅 Style Rank 与 Overdrive 充能奖励。
  4. **受击紧张感**：方向性红弧 + 锐利血红屏幕边缘晕影（**严禁**对 Canvas 加模糊/色差/重影滤镜）+ `0.24s` BGM `620 Hz` 低通闷音 + 残血（`< 15% HP`）公平减伤保护。

## 6. 枪械模型朝向、缓存戳与异步波次竞态
- **枪械朝向**：`gf` 枪库 GLB 为竖直建模（`+Y` 枪管、`+Z` 握把/弹匣），在 Three.js 相机空间挂载必须使用 `rotation.order = "ZYX"; rotation.set(-Math.PI / 2, 0, Math.PI)`，使枪管朝前 `-Z`、导轨朝上 `+Y`、弹匣朝下 `-Y`。
- **模型打包缓存**：复制 `lib:` GLB 到 `public/assets/models/` 时，必须写入源路径+mtime+size 校验戳（`.<key>.src`），绝不能只比对 `mtime`（否则更换同槽位旧文件会被跳过）。
- **异步刷波保护**：`spawnWave()` 异步加载模型期间必须置 `state.spawningWave = true`，防止主循环在加载空档误判 `enemies.length === 0` 而提前触发过关结算。
- **受击禁跳空**：`Inertia` 仅做骨骼旋转平滑（`moved: []`），并在所有存活状态（含 `hurt`）将 `hipsBone.position.y` 严格钳制在 `[hipsRestY * 0.82, hipsRestY * 1.03]`；同时施加纯水平指数衰减击退（`kbVx / kbVz`），绝不让受击动作把角色弹起离地。
- **FPS 实感打击爽感必选 4 件套**：① 真实 3D 星形枪口焰（不能只有点光源）；② 3D 体积光束曳光弹（WebGL `THREE.Line` 永远只有 1px 看不清）；③ 直通 `uiGain` 的高优先级命中/爆头确认音（永不被枪声淹没）；④ 紧凑克制的 `13–14px` 爆头飘字 + 开火瞬间真实镜头 Trauma 抖动与 FOV 弹簧回弹。
- **写实工业降饱和 PBR**：Unreal 导出的龙门吊/集装箱贴图默认偏鲜红塑料感，必须套用风化铁锈降饱和色板 + 原生 `T_Crane01_N/ORM`、`T_Container_N/ORM` 粗糙度/法线（`roughness >= 0.84`）。
