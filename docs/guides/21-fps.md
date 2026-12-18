# 第一人称射击（浏览器 3D FPS）

`"kind": "fps"`：第一人称、多波生存 + 离线 6 人机混战（FFA）、Boss、强化（augment）、Overdrive、手柄和手机横屏触控。运行时在 `kits/web/fps/`，例子是 IRON RIFT（`kits/web/specs/fps.json`）。

**开工前先通读** `docs/VFX_AND_COMBAT_JUICE_SPEC.md` 和 `docs/WEB_FPS_AND_QUALITY_LESSONS.md`（绑骨动作、防滑步、PBR、真实录音的硬红线）。

```bash
P=/mnt/ai/game-factory-data/projects/my-fps
gf web-new $P --kind fps      # 1. 完整例子（IRON RIFT）
# 2. 改 game.json
gf web-check $P               # 3. 门禁：退出码 0 才算完成，截图在 $P/shots
gf web-serve $P               # 4. 自己玩
```

## game.json

| 键 | 说明 |
|---|---|
| `title` | 标题，必填 |
| `player` | 只认 `hp` `armorMax` `armorRegen`（每秒）`armorDelay`（秒）`damageMult`（只乘玩家伤害）。写别的键会报错 |
| `weapons` | 必须有 `rifle` `shotgun` `rocket`，每把都要 `damage` `rpm` `mag`（>0）。可选：`pellets`（霰弹数）、`splash`（火箭半径）、`spread` / `adsSpread`（腰射 / 开镜散布）、`recoil`（开枪时枪口上跳） |
| `chars` | 人形敌人：`kits/web/chars/*.json`，`gf web-char` 那套格式（绑骨 + 至少 7 个动作：`idle aim walk run fire hurt death`） |
| `models` | `lib:` 或项目内的 GLB：三把枪、`robot_dog`、场景道具（集装箱、龙门吊……） |
| `textures` | 一个目录一套 PBR 贴图（`lib:textures/...`） |
| `ui` | `loadingBg`、`favicon` 图片 |
| `music` | `title` `combat` `boss` 三首 |
| `waves` | 每波 `enemies: [{"type", "count"}]`；`"boss": true` 标 Boss 波 |
| `sounds` | 可选，覆盖默认音效（见下） |

敌人 `type` 只有：`wolf_merc` `boar_merc` `white_robot` `robot_dog` `exo_boss`（定义在 `kits/web/fps/entities.js` 的 `ENEMY_DEFS`），写错会报错。

`ui`、`music`、`models`、`textures` 写了但文件不存在 → `web-build` 直接报错，不会悄悄跳过。

## 声音

默认全部取自 `/mnt/ai/apps/asset-library/ready/sounds/combat`（真实录音，见 07），表在 `factory/pipelines/web_fps.py` 的 `SOUNDS`。换某个：`"sounds": {"rifle": "war_carbine"}`。

## 门禁查什么（`kits/web/fps/check.mjs`）

| 报错 | 处理 |
|---|---|
| `expected armorMax=…` | 护甲上限没按 game.json 生效 |
| `Enemy missing real skeletal AnimationClips` | 角色 json 动作不足 7 个，或模型没绑骨（`gf rig`） |
| `missing gf gait/FootLock anti-slide solver` | 敌人没接 `core/anim` 的防滑步 |
| `Real combat sound buffers too low` | 声音没加载上，看控制台 404 |
| `Enemy jumped in air on hit` | 受击把胯骨顶起来了 |
| `shotgun too slow` | 霰弹枪 `rpm` 太低 |
| `canvas has blur/filter at low HP` | 低血只能用红色边缘晕影，不能模糊/色差 |
| `Pause did not pause audio engine` / `Game Over did not stop music` | 音频生命周期（见经验文档第 4 条） |
| `Wave N Exoskeleton Boss or Boss Bar missing` | 最后一个 Boss 波没刷出 Boss 或血条；没有 Boss 波就不查 |
| `FFA expected 6 bots` / `Mobile landscape touch controls hidden` | 混战人机或手机触控坏了 |
| `model … failed to load` | 控制台报的 GLB 路径打不开 |
