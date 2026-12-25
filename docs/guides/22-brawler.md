# 俯视格斗（浏览器 3D 格斗 ARPG）

> 开发思路、用户反馈过的问题和验收方法集中在 `23-action-game-playbook.md`，先读那一篇；这里是字段和参数。

`"kind": "brawler"`：俯视 3/4 视角的徒手格斗。打法来自格斗游戏（搓招、必杀、超必杀、取消、投技、浮空连段、气绝），流程来自 ARPG（一关一关的试炼、Boss、过关选强化 boon）。运行时在 `kits/web/brawler/`，例子是 **云阶台 Cloudstep Terrace**（`kits/web/specs/brawler.json`）：张家界式的石柱顶、云海、金色黄昏。

**开工前先通读** `docs/VFX_AND_COMBAT_JUICE_SPEC.md`（打击四档：顿帧、震屏、FOV、火花）和 `docs/WEB_FPS_AND_QUALITY_LESSONS.md`。人物、动作、招式名一律原创：可以借格斗游戏的**机制**（↓↘→ 搓招、升龙无敌、蓄力），不要借任何现成游戏的角色、名字、造型、场景。

```bash
P=/mnt/ai/game-factory-data/projects/my-brawler
gf web-new $P --kind brawler   # 1. 完整例子（云阶台：主角 + 两种杂兵 + 两个 Boss）
# 2. 改 game.json；新人物先 gf web-char（见 16 的"徒手格斗"）
gf web-check $P                # 3. 门禁：退出码 0 才算完成，截图在 $P/shots
gf web-serve $P                # 4. 自己玩
```

## 怎么玩（默认键位）

| 键 | 作用 |
|---|---|
| `W A S D` | 移动。摇杆方向**相对目标**：→ 永远是朝向对手。**出招时摇杆指着谁就打谁**（30° 内、6 米内，近的优先）；指着空处就朝那边打；不推摇杆才自动锁最近的目标 |
| `U` `I` / `J` `K` | 轻拳 LP / 重拳 HP / 轻脚 LK / 重脚 HK |
| `C`（按住） | 蹲；`2LP` 这类招是"蹲着按 LP" |
| `Space` | 跳；空中 `j.LP` `j.HP`（跳拳）`j.LK`（下踩）`j.HK`（飞踢），全是 overhead |
| `Shift`（按住） | 跑；方向连按两下 = 冲刺 |
| `L` + `U`（贴身） | 背摔；对方突进被防住时单按 `U` 就摔 |
| `L` 或按住背向对手 | 防御（蹲着防下段，站着防中段/上段，跳劈 overhead 必须站防） |
| `Tab` / `M` / `Esc` | 换目标 / 招式表 / 暂停（手柄 Menu 键再按一次就继续：暂停时 `input.poll()` 仍在看手柄；暂停时显示招式表：必杀、目标连段、连招规则、防御说明） |

手柄：左摇杆，X/Y 拳，A/B 脚，LB 跳，RB 防，RB + X 贴身背摔，LT 蹲，RT 跑。URL：`?bot=1` 电脑替你打，`?seed=N`，`?wave=N` 从第 N 关开始，`?skip=1` 跳过标题，`?reduced=1` 关掉震屏和 FOV 冲击（系统"减少动态效果"也会关）。

## game.json

| 键 | 说明 |
|---|---|
| `chars` | 人物名 → `kits/web/chars/*.json`（`gf web-char` 的格式，`"hold": "fist"`，攻击动作带 `"attack": true` 和 `limb`） |
| `fighters` | 每个格斗者：`char` `name` `title` `hp` `walk` `run` `stun`（气绝槽）`moves`（招式表名）；电脑控制的加 `ai: {skill, aggro}`（0..1）；`boss: true`；`tint` 染色；`palette` 火花和拖尾的颜色：`tide` 潮蓝 / `molten` 铁水 / `ember` 余烬 / `jade` 翠风 / `plain`；`call` 对白里的短名（如 `燕`），换主角时替代对白的 `as` |
| `movesets` | 招式表名 → 招式（见下） |
| `player` | 主角是哪个 fighter；他的招式里至少要有一个 `special` 和一个 `super` |
| `heroes` | 可选：可选的主角列表（含 `player`，不重复，每个都要有 `special` 和 `super`）。标题画面左右键 / 摇杆选人，`?hero=KEY` 直接指定。现有两位：金（jin，潮蓝气功）和燕翎（yan，Swiftwing，`brawler_yan`：虚幻包 Warrior Rose，`gf ue-export --meshes` + `gf unity-model` + `gf ue-mixamo`（HumanIK 骨架），去掉背上两把刀；236P 羽镖（翠绿飞行道具，`look: jade`）/ 236K 燕投 / 623K 羽升 / 214K 剪风 / 236236K 千羽，脚法型，血 1250、走跑比金快、单招伤害比金低）。新主角的门槛和金一样：电脑替她打要赢一半；动作的 `limb` 认错（扫腿认成手）或判定太低会让她够不着，打不过就先看每招的出招/命中次数 |
| `recover` | 过一关回多少血（0..1，默认 0.35） |
| `arena` | `style`（`terrace` 默认，圆台；`street` 街巷，见下）、`lighting`（`golden` `noon` `overcast` `moonlit` `neon`）、`radius`（格斗石台半径，米，≥4）、`floor` / `ground`（Poly Haven 贴图 id：石台、石柱顶）、`cliff`（崖深）、`clouds`（第一张是云海，其余是飘过的云团）、`props`（`model` `at [x, y, z]` `yaw`（度）`scale`） |
| `waves` | 一关一行：`name`，`enemies: [{fighter, count}]` 和/或 `boss` |
| `fighters.*.combos` | 目标连段 `[{name, seq: [招式键…（≥2，必须是这个人的招式）], note}]`：按顺序打中就弹出名字、最后一下伤害 ×1.1（`TARGET_BONUS`），也列在招式表里 |
| `fighters.*.routes` | 连段路线 `[{how: "2LK ▸ 2LP ▸ 236P", note}]`：只是写给玩家看的，列在招式表"Combo routes"一节。写进来之前要在真实烘焙数据上跑一遍确认真的连得上（见下面"连段工具"） |
| `boons` | 过关三选一的强化：`punch_damage`（拳肘伤害加成）`start_meter` `heal` `special_cancel`（必杀可取消成超必杀）`armor`（减伤，且削血不致死）`dash`（冲刺更远且无敌） |

### 招式

```json
"tide_palm": {"clip": "palm_cast", "input": "236P", "kind": "special", "damage": 85, "tier": "medium",
              "guard": "mid", "on_hit": "stun", "chip": 0.25,
              "projectile": {"speed": 9, "range": 14, "damage": 85, "size": 0.38, "look": "tide",
                             "by_button": {"HP": {"look": "crimson", "speed": 12.2, "damage": 98}}},
              "name": "Tide Palm 潮掌"}
```

| 键 | 取值 |
|---|---|
| `input` | 数字键盘记法 + 按键：`LP` `2HK`（蹲）`j.HK`（空中）`236P`（↓↘→ + 任一拳）`623P` `214K` `41236P` `63214P` `236236P` `[4]6P`（蓄后 0.6 秒再前）`LP+LK`。follow-up 没有 input |
| `kind` | `normal` `special` `super`（要 `meter`：100 = 一条，最多三条）`throw`（够得着才出，否则同一按键出拳）`follow`（前一招命中后自动接，用前一招的 `then` 指向它） |
| `tier` | 打击档：`light` `medium` `heavy` `crit_finisher`，决定顿帧、硬直、击退、震屏、火花数（`brawler/rules.js` 的 `TIERS`） |
| `guard` | `high`（蹲下躲得过）`mid` `low`（要蹲防）`overhead`（要站防）`unblockable` |
| `on_hit` | `stun` `knockdown` `launch`（浮空，可追打，最多 3 下）`spin` `crumple` |
| `projectile` | `speed` `range` `damage` `size`；`look`：`tide` 蓝气、`crimson` 红气（同一套贴图按亮度染红，`kiball.js` 的 `uMono`）、`ember` 火枪；`by_button`：同一个搓招按不同键出不同的球，例如 HP 出红色、更快、更痛的。气球后面有一串往后飘、打转、变淡的火苗（`WAKE`），看着是流动的 |
| 可选 | `cancel`（命中/被防后可取消成 `normal` `special` `super`）`travel`（招式带着身体前冲几米，碰到对手身体就停）`rise`（升空，出拳之后才离地）`invuln`（开头无敌的秒数，如 `[0, 0.3]`）`reach`（投技距离）`push` `chip`（被防时的削血比例）`strike_r`（这招命中判定的半径，米；不写按拳 0.17、脚 0.21。升龙这类贴身直冲向上的招用 0.32，整条上升的手臂都算打中）`meter_gain` `then`；`ex`：EX 版（见下） |
| `ex` | 只有 `special` 能有：同一个搓招同时按两个拳（P 招）或两个脚（K 招），花半条气（50）出加强版。写要改的键，盖在原招上：`damage` `tier` `on_hit` `invuln` `travel` `rise` `strike_r` `push` `cancel` `projectile`（只写要改的，例如 `{"look": "ember", "speed": 15}`；EX 版不再按 `by_button` 换球）。例：潮掌 EX 是更快更大的火色球；鹤升 EX 无敌到 0.5 秒；旋风轮 EX 打中浮空，且可取消成必杀接鹤升追打 |

招式打不打得中，看的是**烘焙出来的拳脚真实轨迹**（`chars/*.json` 里每个攻击动作的 `limbs` 和 `head`）：拳头在那一帧伸到哪、对手那一帧头有多高。所以蹲下真的躲得过高位拳，跳起来真的躲得过扫腿。回旋踢这种"脚落在身后"的动作，sim 会让人物先背过身再踢（`sim.js` 的 `contactOf`）。

## 街巷场地 `"style": "street"`

四面是楼的长方形院子（第一个例子：`projects/kowloon-night`，九龙寨城雨夜，由 `/mnt/ai/game-factory-data/arpg/tools/kowloon_layout.py` 生成）：

| 字段 | 意思 |
|---|---|
| `bounds` | `[宽, 深]` 米，格斗范围（≥6），以原点为中心；人出不去 |
| `yard` | `[宽, 深]` 铺地的范围（≥ bounds），楼和摊位站在 bounds 和 yard 之间 |
| `camera` | `{"distance": 7–18, "pitch": 30–70}`：院子窄、墙要入画时把镜头拉远一点（九龙用 13 / 50°） |
| `lights` | 最多 12 盏：`at` `color`（`#ff2bd6`）`power` `range`，`streak: true` 时湿地上画一条朝镜头的倒影 |
| `cables` | 头顶电线，每条 `[x1, y1, z1, x2, y2, z2, 下垂米数]`；别高过镜头（约 11 米） |
| `steam` | 冒蒸汽的点 `[x, y, z]`（锅、蒸笼） |
| `rain` | 0（干）到 1（大雨）：雨丝和落地涟漪 |
| props 的 `glow` / `glow_power` | 让模型自己的颜色发光（霓虹招牌、亮着的窗）；同一个模型同一种 glow 是一批 |
| props 的 `cast: false` | 不投影、不发光的道具（墙、卷帘门、窗、垃圾）**在构建时烘焙成一个模型** `arena_static.glb`：同材质合并、相同贴图只存一份。九龙 300 多块墙从 70 多个 draw call 降到 24 个 |

从 Unreal 包导出的玻璃、室内材质会变成不透明的纯白（半透明导不出来）。烘焙模型里没贴图、名字带 glass / interior / pure_white 的材质，
载入时改成深色反光玻璃和昏暗的室内（`view.js` 的 `staticOf`）。不改的话，每扇窗都是一块白板。

摆楼：模块朝向先用 `gf look` 看（九龙的墙模块正面朝本地 −x、沿本地 z 排；招牌正面朝 +z）。南面（镜头那边）不放墙。
`lighting: "neon"`：月光很弱，场景靠灯和招牌照亮，泛光阈值低。

## 长关卡 `"level"`（一章连续走完，`kits/web/brawler/level.js`、`chapter.js`）

有 `level` 就不用 `waves`：主角从起点沿路线一路走过去，前面那一群敌人早就站在路上（还在画面外时就放好），主角走近或者打到其中一个，这一群就冲上来；全倒下就继续走，最后一群打完就通关。**没有圈，没有边界**：打的时候主角想走就走，敌人追过来（用户要的是开放的连续场景，圈住打"很难受"）。能走的范围只有街面本身。

推荐做成横版：街道沿 x 往东（屏幕上从左往右），镜头在南边低低地看着北边的楼面，跟着主角走。

```json
"level": {
  "name": "Kowloon Walled City", "chapter": "Prologue", "start": [2, 0],
  "route": [[0, 0], [236, 0]],
  "walk": [{"route": true, "width": 5}, {"rect": [-6, -5.6, 63, 3.9]}, {"rect": [62, -4.9, 114, 8.6]}],
  "encounters": [
    {"name": "Rent Collectors", "at": [26, 0], "r": 9, "from": [[30, -2.4], [31.6, 0.6]], "enemies": [{"fighter": "lotus_a", "count": 2}], "boon": true},
    {"name": "Kade Varga", "at": [218, 1], "r": 10, "boss": "kade", "from": [[226, 2]]}
  ],
  "recover": 0.25
},
"arena": {"camera": {"distance": 10, "pitch": 16, "lift": 2.1}, ...}
```

- `route`：主路，[x, y] 折线，米，+y 朝北。电脑主角沿它走（`heroWay`），HUD 的箭头指向下一群。
- `walk`：能走的地面，几块拼起来：`{route: true, width}` 沿主路的通道，`{path, width}` 岔路，`{circle, r}` 广场，
  `{rect}` 院子或房间。走不出这些块（`arena.js` 的 kind `"walk"`）。没写就是 8 米宽的主路。
- `encounters`：依次一群一群。`at` 这一群的位置；主角离它 30 米内时这群人就站到各自的位置上（`from`，不写就在 `at` 远侧 5 米散开），站着不动；主角走到 `r` 米内（默认 8，最多 20），或者打中其中一个，整群冲上来（`chapter.js` 的 `postGroup` / `startEncounter`）。`boon` 打完给选增益。
  以前的 `ring`（印界圈）去掉了，game.json 里还写着会报错提示删掉。
- 检查点：输了从上一群打完的地方重来（`checkpoint`），血回满；每群打完回 `recover`（默认 0.15）。
- 场景：地面铺满整条路线的范围（`groundOf`），影子跟着主角。右下角小地图（`map.js`）画出地面、路线、前面的几群和人。
- 镜头：`arena.camera` 的 `pitch` 可以低到 15 度、`lift`（看向多高，0.5–3 米）——横版用 `distance 10, pitch 16, lift 2.1`：人物大、背后的楼面占上半屏。近处（南边）不要放楼，低镜头下一层楼就挡住人的腿；只在街边放矮的凳子箱子。电线顺着后面的楼面挂，别横跨街道（会挂在镜头和人中间）。
- `?wave=N` 从第 N 群前的检查点开始。门禁里主角走路的时间不算"没打中"。

长场景（一章两百多米）和单个场地的不同：
- **道具不烘焙**：`cast: false` 的道具在长关卡里不合成一个大模型（会有上千万顶点每帧都画），
  而是按 56 米见方的地块各自实例化（`view.js` 的 `propsOf`，`lamps.js` 的 `chunkKey`），看不见的地块整块跳过。
  同一种模型在每个看得见的地块里各占一个 draw call，所以模型种类要少：门禁对长关卡的上限是 260（场地是 200）。
- **灯**：`arena.lights` 最多 240 盏，真光源不限数量，但运行时只有 5 盏真光源，每帧交给离主角最近的灯，
  距离 10–18 米之间渐暗，换灯时看不出来（`lamps.js` 的 `lampPool`）。
- **楼体** `arena.blocks`：`[x0, y0, x1, y1, 高]`，楼面后面的实心楼体（合成一个网格），投下整块的楼影，从上面看是屋顶。
  楼面模块本身 `cast: false`。楼体不能压到街面上，不然会挡住旁边街的楼面。
- **白天**：`lighting: "noon"`、`rain: 0`、`wet: false`（干地面，没有反光水洼），不挂灯，招牌和窗户不发光。
- 九龙序章的布局脚本：横版 `/mnt/ai/game-factory-data/arpg/tools/kowloon_side.py PROJECT`（街沿 x，五段：大排档、菜市场、窄巷、拳馆、拳场）；原来的竖向版本 `kowloon_chapter.py`（`DAY = True` 是白天），楼、摊位这些零件横版也用它的。
- **可打坏的道具** `arena.props[i].break`：`{"hp": 25, "r": 0.45, "h": 0.6, "drop": "bun", "color": "#6b4a2b"}`。`hp` 打掉多少才碎，`r` 多粗、`h` 多高（米），`color` 碎块的颜色，`drop: "bun"` 碎了掉一个包子，主角走上去回四分之一血（满血时不吃）。拳脚碰到它就扣血（拳头比它高出 0.4 米以内都算，胸口高的拳能打碎齐腰的箱子），出拳的人顿 3 帧；被打飞、击倒、硬直中速度超过 4 米/秒的人撞上去，不管剩多少血直接撞碎。没碎的道具挡路，人会被推开。代码在 `brawler/breakables.js`（模拟）和 `brawler/debris.js`（碎块、包子）；画面上被打的道具晃一下，碎时模型隐藏、飞出二十多块碎片，镜头抖一下。声音 `prop_knock`、`prop_smash`（`fight_sfx.wood_takes` 从 Sonniss 的木头撞击和木块散落录音切素材，`fight_sfx.smashes` 叠成：木头闷响、碎块落地、底下一个低频，和出拳声一样压在 4 kHz 以下）。带 `break` 的道具不会被烘进静态模型。九龙序章的布局脚本给街上和街边的木箱、纸箱、塑料凳都加了 `break`，每段街上还放了几堆木箱（`PILES`），有五堆藏着包子。
- **过场对白** `level.scenes`（`brawler/scenes.js`）：`{"start": [...], "meet:N": [...], "after:N": [...]}`，每句 `{"who": "narrator" 或 fighters 里的键, "say": "话", "as": "显示的名字（可省）", "by": {"主角键": "换这个主角时说的话"}}`。主角的台词（`who` 是任何一个 heroes 里的键）由当前主角说，名字用他的 `call`。`start` 开场，`meet:N` 第 N 组敌人出来前，`after:N` 第 N 组打完后；每个只放一次。放的时候画面上下加黑边、镜头推近说话的人，人都站着不动；A 键或任何攻击键下一句（每句至少停 0.3 秒，防止连按跳过），View / Tab 整段跳过。电脑玩（`?bot=1`）自动按字数读完。九龙序章的对白在布局脚本 `SCENES` 里。

## 活的街（`arena.alive`、`crowd`、`shafts`，2026-12-21）

例子：`tools/sealbreaker_street.py`（生成 `projects/sealbreaker`）。全部只是画面，不挡人。

- **光**：`"lighting": "sunset"` 傍晚斜阳，暖光冷影，带电影调色（`grade.js`）。`shade`：`[x0, y0, z0, x1, y1, z1]` 画面外的屋顶，只投影子，街上就有一块明一块暗；`shafts`：`[x, y, 宽, 强度]` 光柱的落点。`"wet": "puddles"`：石板路加水洼。道具写 `"tint": "#e8c48a"` 给墙面上色，一栋楼一个颜色。
- **群众 `crowd`**（`crowdplan.js` 行为，`crowd.js` 画面）：`{who, at, yaw, do: talk | stand | watch | walk, path, back}`。`who` 是 `lib:chars/crowd_*.glb`（34 个市民）。打架时 17 米内的人转头看，重击、KO、超必杀会叫好；人打到跟前 2.3 米就往后躲到 `back`，打完回来。最近的 26 个才画。
- **`alive`**（`alive.js`）：`sign`（中文招牌，`text` 直接写字）、`washing`、`lanterns`、`pigeons`（走近惊飞）、`cat`（招财猫）、`fan`、`wok`（炒锅火苗）、`crackers`（附近有人挨打就炸）、`shop`（开着的铺面里的内景图，图在 `arena.shops`）。重击有风（`gust`）：招牌、灯笼、晾衣会荡，地上的纸会飞。
- **煤气罐**：`break` 里写 `"boom": {"r": 2.7, "damage": 170}`，打爆会炸飞周围所有人（主角只吃一半伤害）。
- 动作文件里的坑：路人动作的根骨骼是米，模型是厘米，`crowd.js` 乘了 100；不乘人会陷进地里。

## 桥和水（`level.bridges`、`level.water`，2026-12-21）

- **桥**：`{"at": [x, y], "half": 6.5, "width": 6.2, "rise": 1.8}`，沿 x 方向拱起。战斗仍在平地上算（`z` 是离脚下地面的高度），只有画面抬高：人、特效、血条、镜头、地裂、碎块、看客都经过 `brawler/ground.js` 的 `stand(x, y, z)`。以后新写的特效也要用它，不要自己写 `new THREE.Vector3(x, z, -y)`。桥模型的桥面要和 `water.js` 的 `heightOf` 同一条曲线（`rise * (0.5 + 0.5 cos(πx/half))`）。
- **水**：`{"rect": [x0, y0, x1, y1], "z": -1.1}`，可以有几块，高度必须一样（只有一面镜子）。铺地自动避开水面；`level.margin` 是走道外铺地的宽度，要够到对岸。走道边缘 0.9 米内有水，被打飞、击倒的人（速度过 2 米/秒）就掉下去：普通敌人直接出局，主角和头目抓住岸边、掉 25 + 45 点血（45 点不会打死人）。最后一个人沉下去才算打完。规则在 `brawler/water.js`。
- **画面**：`brawler/canal.js`。倒影是一面真镜子，但只画图层 `FAR`（对岸的房子、柳树、船、河灯），街和打架的人不重画。涟漪、水花、`arena.river`（`{"x": [..], "y": [..], "n": 26}` 漂流的河灯）、水面晨雾；道具写 `"float": true` 就随水摇（船）。落水声 `water_splash`（`fight_sfx.splashes`）。
- **合批**：道具写 `"merge": true`，同一套模型按材质名合成一块（`brawler/masonry.js`），十几栋房子只花一栋的绘制调用；材质名叫 `leaves` 的会随风摆。合批的道具不能打碎、不能摇。
- **同材质的部件自动合成一块**（`parts.js`）：一块店招拆成 5 个同材质的网格，就要画 5 次；加载时合并，画面不变。
- **灯光** `"lighting": "mist"`：日出不久，低低的淡金色太阳加晨雾。**地面** `"wet": "flagstones"`：错缝青石板，缝里有青苔。
- **看不见的墙**：身体离每块地的边缘至少 0.4 米，两块地重叠不到 0.8 米，中间就过不去。构建时 `brawler_walk.py` 沿主路逐点检查，有断口直接报错。
- 徽州水乡的模型由 `tools/water_town_textures.py`（调色）和 `tools/water_town_blender.py` 生成，在素材库 `lib:buildings/hz_*`、`lib:props/hz_*`；街上的小道具 `lib:props/town_*` 来自虚幻商城，`ue_only`。

## 捡来的武器（`arena.arms`，2026-12-22）

- `"arms": {"spots": [[x, y], ...], "kinds": ["pole", "bamboo", "bench", "umbrella"], "chance": 0.6}`：每局开始，每个点按 `chance` 随机放一件。数值在 `brawler/arms.js` 的 `ARMS`（伸出多长、挥和砸的伤害、能用几下）。
- **敌人**：手空、不是头目、6.5 米内有、别人没在捡，就跑去捡；拿着够得更远、打得更疼；被打倒或击飞就脱手掉在地上，打够次数会断。**主角**：站在旁边按轻拳捡（头上有提示），轻拳变成挥，重拳变成砸，腿法和必杀照旧。
- **自带武器**：人物写 `"arm": "spear"`（或任何一种），被打倒不脱手，打败了才掉在地上，主角可以捡。
- **动作**：人物规格里要有 `arm_idle`、`arm_walk`、`arm_run`、`arm_swing`、`arm_smash`，写 `"armed": [右手, 左手]`，是两只手绕手指方向转正的角度（Frank 枪法 `[-85, 0]`，Oriental 枪法 `[-64, 42]`）；不写的话棍子会从手背穿过去。烘焙时记录棍梢轨迹（一米长），游戏里按武器长度拉长，所以打得到的地方就是看得见的地方。
- 模型由 `tools/street_arms_blender.py` 做，沿 z 轴、拳头在原点，一件一种材质（多材质、双面材质都会多花绘制调用或在打斗中新建着色器）。

## 高跷（`"stilts": 0.85`）

人物写 `stilts`（米）。打上身只让他晃，伤害减半、不会倒；打到腿（高跷顶往上 0.15 米以内）就从上面摔下来，之后是普通人。规则在 `sim.js` 的 `hit`、`topple`，画面在 `stilts.js`。

## 主角自己的武器：铁骨伞（`arms.js` 的 `iron`）

带着它时轻拳横扫、重拳下劈，脚、必杀、超必杀都还在；昏倒、倒地也不会脱手。

- **挡**：防守（RB / L）时撑开，正面 170° 的拳脚和气功都挡住，不掉血，上段下段都算。连挨 7 下会被打落，2.5 秒后恢复；摔投和"不可防"的招照样中。数值在 `ARMS.iron.shield`，规则和铁叔的伞是同一套（`umbrella.js` 的 `shieldOf`）。
- **刺**：推着摇杆按重拳，往前冲 1.5 米直刺，打倒。
- **滑翔**：跳起后按住跳，伞撑在头顶慢慢落，摇杆能带方向（`glide` 落速，`drift` 横移速度）。

撑开的伞在 `ironbrella.js`，收起的用路边那把油纸伞的模型（`looks`）。

直刺的动作写 `"point": true`（只能用在 `armed` 的动作上）：棍子横在拳里，手臂伸直了也指不向前方，所以这种动作整段都让武器指着正前方，烘焙的打击点和画面用同一条规则。

## 时辰（`arena.hours`）

`[{"x": 0, "look": "mist"}, {"x": 80, "look": "forenoon", "over": 26}, ...]`：走到哪儿就是几点，灯光、雾、水色、曝光在到达前 `over` 米内慢慢变过去。灯光表在 `brawler/looks.js`。

有 `hours` 的场景会自动画天（`kits/web/brawler/sky.js`，一次绘制）：地平线用雾色，屋脊才能融进去；头顶用 `looks.js` 里的 `zenith`；太阳周围的亮度用 `glow`；再加几道长云。云用正弦叠加，不用噪声格子（拉长以后会看出方块）。

`arena.seen`（4–40，整数）是同时画出来的路人上限，离镜头近的优先，其余从场景里摘掉，不再更新骨骼。第一章用 16，第二章用 26。

## 穿戴、龙灯、挂灯（`factory/pipelines/brawler_fair.py`）

- 人物写 `"wear"`：`mask_red`、`mask_black`、`mask_gold` 挂在脸上；`lion` 是狮头加布身子，后面自动跟一个弓着腰的舞者（`wear.js`）。
- `arena.dragon: {"home": [x, y, z], "from": x}`：一条龙灯在那儿盘旋，走过 `from` 才出现（`dragon.js`）。头目的 `phases` 里 `"hazard": {"kind": "dragon", "every", "warn", "r", "damage"}` 会叫它从主角站的那条线冲过来，先敲锣（`gong`），侧移或跳起能躲。
- `arena.alive` 的 `{"kind": "hung", "model": "lt_fish_carp", "at", "size", "yaw"}`：挂着的灯模型，重击会晃。`arena.river` 可以是几段河的列表。
- 双刀：`"arm": "blades"`，人物要烘 `dual_*` 动作；没有这些动作的人捡到就当一把刀用。必杀写 `"armed": true` 就按武器长度算。

## 过场：只有画，没有人说话（2026-12-22 起）

用户听过配音版：语气不对，凑近了看模型粗糙、没有表情，台词也没吸引力。所以现在的规矩是：

- **谁都不开口**，没有配音；字幕最多 12 个字，只写事实（"门，是从里面开的"），不抒情。
- **镜头不凑近模型**：离人至少 6 米。要讲人的事，用插画（`panel`）或者远景。
- 一章的过场加起来一分钟左右，只在开头、中间一两处、头目出场和结尾；普通打斗前后不停下来。
- 剧本两章都在 `tools/sealbreaker_story.py`（`ONE`、`TWO`），`tests/test_sealbreaker_story.py` 守着上面这几条。

引擎能写的键：`level.scenes` 的一句可以带 `shot: {on, from, to, look, lookTo, fov, sec}`（镜头相对某人的位置，x 东、y 北、z 上，米）、`act: {hero 或角色: 动作}`、`panel`（全屏插画，图在 `panels`；`""` 收起）、`cue`（`rain` / `clear` / `memory` / `now` / `music:名字`）、`title`（`大字|小字`）、`wait`（停几秒）。带这些的句子自己往下走，任意攻击键也能翻。

- **配乐**：`music: {title, street, fight, boss, finale: [文件...]}`，跟着战况切换，每个场合可以有几个版本；暂停菜单里按 X 或 T 换一首，选择会记住。

## 动作要看得清、打得着（2026-12-22）

用户说"跳帧太厉害，根本看不清动作就结束了"、"感觉够不到敌人"。量出来的原因和现在的规矩：

- **导出帧率**：每读一个 FBX，Blender 的场景帧率就变成那个文件的；导出按场景帧率换算秒数，所以最后读的是 60 帧的文件时，**整个角色的动作都快一倍**。现在导出前固定成烘焙帧率，`char_worker.off_speed` 比对模型里的时长和游戏数据，对不上就报 `clips play at the wrong speed`。
- **60 个姿势一秒**：`hold: "fist"` 的角色默认 `fps: 60`（以前 30，一记快拳出手只有 2 个姿势）。
- **画面跟着屏幕走**：位置和姿势都在两步之间插值（`tween.js` 的 `drawnAt`、`clipTimeAt`、`yawAt`）。只插位置不插姿势，身体在滑、手脚一格一格跳。
- **时间曲线没有折角**：`timing.py` 的 `_flow` 用单调三次曲线连起蓄力、出手、停顿、收招。蓄力和停顿比街霸的帧数长一半左右，3D 身体要这么久才看得清。
- **伸到最直才算打中**：`strikes.landing` 只取手脚伸到八成以上的那几个姿势；`sim.js` 里还在往前伸的拳脚先不结算，所以顿帧定格的是拳头贴着人。
- **自动上步**：`rules.js` 的 `stepIn`，普通招按到敌人的距离决定迈多远，轻、中、重最多多迈 0.6、0.85、1.15 米，敌人只有三成半。够不到就只迈自己那点。
- **超必杀会追人**（`CHASE`）：连打每一下都把人推开一点，它跟上去，不然判定收紧后后几下全落空。
- **挨打的人定格时已经歪了**（`sim.js` 的 `REEL`）：受击动作从 0.13 秒处开始，顿帧里看到的是被打弯的身体，不是还摆着架势。
- 换动作先量再看：手最多伸出约 0.9 米，腿约 1 米，差别在蓄力拉多开、转体到不到位。**不要靠放大关节来加大幅度**，会畸形。

## 一拳一脚地打（2026-12-22）

用户说"被逼得只有用快冲或远程才能打倒敌人"、"大家都用突进，飞来飞去"、"一脚踹到一大片，两脚全部杀掉，没乐趣"。量过：当时主角 20–41% 的伤害、敌人 25–37% 的伤害来自突进，拳脚只占 25–38%，气功波从没被防住过。现在的规矩：

- **一次只上一个**：`ai.js` 的 `TOKENS` = 1，其余站在 3.4 米外等；倒在地上的不算，Boss 永远在前面。打完一轮歇 `TURN_GAP`（55×(1.4−aggro) 帧）。
- **突进很少**：前冲 1.4 米以上的必杀都算突进（`grapple.js` 的 `LONG`）。全队 18 秒最多一次，同一个人 30 秒一次，开打 8 秒内没有；Boss 减半。
- **防住就不掉血**：突进和气功波被防住一点血都不削，只有超必杀还削。敌人看得见飞来的球和冲来的人，至少七成会防（`SEEN`）；连招里打出去的球照样命中。
- **防住突进，对方露空门**：敌人的突进撞在防御上会踉跄约 1.1 秒（`OPEN`，事件 `open`），这时头顶出现大字"Ⓧ 背摔"，**按一下轻拳就摔**，1.95 米内都够得到。
- **背摔**：平时贴身按 `RB + Ⓧ`（键盘 `L + U`）也能摔，对方举着防御时头顶有小字提示；原来的轻拳加轻脚仍然有效。动作是一对一起捕捉的过肩摔（iClone 包 `23/shoulder_throw__aggressor`、`16/shoulder_throw__victim`）：主角的 `throw` 和敌人的 `thrown` 用同一个时钟，`grapple.js` 按 `PLACES` 摆两个人的位置，期间谁也插不了手，对方从肩上翻过去砸在身后。没有这对动作的角色走老的投技。
- **一招打一个人**（`rules.js` 的 `MOST`）：普通招 1 个，必杀 2 个，超必杀 4 个，长杆 2 个。被打飞的人撞到同伴只是碰一下（`BUMP`：6 血，不倒地），以前会把一排人都带倒。
- **拳脚是主要伤害**：`tools/sealbreaker_street.py` 的 `JIN_HITS`、`YAN_HITS`。普通招约提高三到五成，突进、气功波、超必杀降低；主角的长距离必杀也缩短（旋风腿 2.6 → 1.5 米，燕子俯冲 3.6 → 1.9 米）。
- **出招更慢**：`TEMPO` 加了 `back`（收招速度）；敌人的普通招再乘 `FOE_PACE` 0.86。顿帧 6/9/12/14，受击时间跟着加长，连招照样接得上。

改完再量（机器人各打 8 局）：拳脚占主角伤害 49–63%、敌人 52–77%，双方突进从每分钟 5–9 次降到 1–3 次。

烘焙选项 `turn`（度）：动作录的时候朝着别处，绕竖轴转到正面。`slam`（`[从, 到]` 秒）：配对投技里摔人的那一半，对方在这个时刻落地。动作结束时身体自己转过身的，`sim` 用 `f.spun` 告诉画面，`Inertia.turn` 让身体在换朝向时不甩一圈。

## 节奏（`pace`，2026-12-21）

`game.json` 的 `"pace": 0.9` 让整场打斗慢一成（0.6 到 1.2，过场不受影响，台词照原速）。敌人耐打程度在 `tools/sealbreaker_street.py` 的 `TOUGHER`（血）和 `SOFTER`（伤害）调：用户 2026-12-21 说"打斗太快就结束了"，血加到 1.55 倍，伤害降到 0.7。

## 残影、弧光、地裂

`ghosts.js`（必杀、超杀、冲刺、主角重击留残影）、`vfx.js` 的弧光改成毛笔笔触（预乘透明，白天也看得见）、`scars.js`（重击地裂）、必杀名用毛笔字写在画面上（`hud.js` brush）。

残影必须用 `AttachedBindMode`：用 `Detached` 时 three.js 每帧按 `bindMatrix` 重算逆矩阵，残影会偏到"离地图原点两倍远"的地方（`tests/brawler_ghosts.test.js` 守着）。残影按离镜头远半米来比前后，所以只从身后和轮廓外露出来，不盖住身体。

## 规则（`kits/web/brawler/`）

| 文件 | 作用 |
|---|---|
| `inputs.js` | 摇杆 → 相对朝向的数字（6 = 朝向目标）；搓招识别（反向绕 896 也算 236）；按键缓冲 8 帧 |
| `rules.js` | 打击四档、重力、浮空、气绝、能量槽、超必杀定格 34 帧、连段伤害递减 |
| `sim.js` | 60 Hz、同 seed 同结果：取消、防御、投技、飞行道具（一次一个，对撞抵消）、浮空连段、倒地/起身无敌、波次、boon |
| `ai.js` | 电脑：轮流出手——同一时间只有一个敌人真打，打完歇 `TURN_GAP`（55×(1.4−aggro) 帧）才轮下一个；主角倒地、起身、起身无敌时谁也不出手；击倒类招式全队 420 帧（`KNOCK_GAP`）最多一次、开场 420 帧内不用。只有一个敌人上前（其余站开等），反应延迟随 `skill`，会防、会对空、会确反、会用超必杀；同一个必杀要歇一会儿，蓄力招要等蓄力时间，指令投很少用 |
| `vfx.js` | 黑体冷却火花、白热核心、冲击环、0.9 米外的打击光、拳脚拖尾（同一条烘焙轨迹）、潮球/余烬枪、超必杀光柱、尘土 |
| `arena.js` | 场地形状：圆（`radius`）或长方形（`bounds`）；限位、出生点、飞行道具出界，sim 和 view 共用 |
| `street.js` | 街巷场地（`style: street`）：湿地面（水洼几乎是镜面、霓虹倒影拖影）、灯、头顶电线、雨和涟漪、摊位蒸汽 |
| `view.js` | 石台（地砖做了磨损和泥土混合，避免一眼看出平铺）、石柱和悬崖、云海、道具（叶片贴图有透明就自动裁切）、跟随镜头（超必杀和 Boss KO 拉近）、震屏 + FOV 冲击 |

接触帧 = 顿帧 = 闪白 = 特效：都在同一个 sim 步里发生，门禁逐个检查。

### 连招（chain）、目标连段、搓招宽容度

- **轻 → 中 → 重**：打中（或被防）的普通技可以取消成更重一档的普通技（`RANK`），LP LP HP、LK HK、2LP 2LP 2HK 都成立；同一个轻招自己连最多 3 下（`LIGHT_CHAIN`），所以不能无限轻拳压制。
- **接上去的那一下要快**：从命中的招取消出来的普通技跳过重招的慢起手（`rules.js` 的 `LINK_WIND` = 1.6 倍速起手），否则轻招 14 帧硬直早就过了、重拳永远连不上。用真实烘焙数据量过：LP LP HP、LK HK、2LK 2HP、HP→236P 的连段计数都不断。
- **搓招**：识别相对朝向，且 8 个方向的旋转都试（朝向的那个先试），所以摇杆没对准对手也搓得出。时间窗口：236/214/623/421 20 帧，41236/63214 30 帧，236236 40 帧。对照 Ikemen GO（开源 MUGEN 引擎，`command.time` 默认 15 帧）更宽，偏向手柄上好出招。

### 连段工具（照街霸 SF4/SF5/SF6 补齐，`kits/web/brawler/combo.js`）

已有的轻重 chain、目标连段、取消成必杀、伤害递减、浮空追打之外，又照街霸补了这些：

| 机制 | 街霸里叫 | 怎么出 | 规则 |
|---|---|---|---|
| EX 必杀 | SF4 EX / SF6 OD | 搓招 + 两个拳（或两个脚）同时按；第二个键晚 2 帧也算（`EX.late`） | 花 50 气（半条），招式换成 `ex` 写的加强版；没气就出普通版、不扣气。金色闪光 + "EX" 字 |
| 冲刺取消 | SF6 Drive Rush | 可取消的普通技打中或被防时，朝对手方向连推两下（66） | 花 50 气，向前冲 18 帧，3 帧后就能出招；冲刺里出的普通技起手快（同 `LINK_WIND`），命中多 4 帧硬直、被防多 4 帧防御硬直（`RUSH.stun`）；冲刺开始时还在硬直里的对手，硬直再延长 5 帧，所以 LP ▸ 冲 ▸ HP ▸ 623P 连得上。绿色烟尘 + "RUSH" 字 |
| 反击 / 惩罚反击 | Counter / Punish Counter | 打在对手出招起手 / 挥空后的收招 | 硬直多 2 / 4 帧（`COUNTER_STUN` `PUNISH_STUN`），原来的伤害、顿帧加成照旧。这些多出来的硬直（反击、冲刺、跳入）只加在敌人身上：主角一个人打一群，敌人不该因此连得更长 |
| 跳入 | 深跳攻击 | 跳起来在下落时出空中技打中站着的人 | 对手硬直多 10 帧（`JUMP_IN.stun`），落地 24 帧内出的普通技起手快，所以 j.HP ▸ HP ▸ 236P 连得上 |
| 超必杀终结技必中 | 超必杀全段确定 | 自动 | 带 `then` 的招，最后一下打出 0.1 秒后就接终结技（不等动作播完）；每一下都不把人打远，硬直加上终结技的起手帧，所以 LP LP HP ▸ 236236P 是完整 8 连。Boss 的超必杀也一样必中（用户 2026-12 定的）：门禁机器人 40 局赢 36 局（原来只给主角时 39 局），Boss 难一点是有意的；飞行道具打中不算 |
| 轻脚连打 | 蹲轻脚 ▸ 蹲轻拳 | 2LK ▸ 2LP | Jin 的 LK、2LK 也能 `cancel` 成普通技 |

几个容易出错的地方：

- 双击冲刺从输入记录里找（`inputs.js` 的 `doubleTap`），顿帧里推的也算；一次双击只冲一次（`tapUsed`）。之前用的是逐帧状态机，顿帧时不运行，打中瞬间推两下会丢。
- 搓招先按朝向本身识别，认不出再试 8 个旋转。否则 214K 之后马上搓 623P，窗口里还留着 214 的 2，旋转后会被认成 236P。
- 路线要在真实数据上量：临时写一个 vitest 读 `dist/assets/game.json` 和 `chars/*.json`，按"上一下打中就输入下一下"跑，看每一下的连段数是否递增，跑完删掉。这次量过的（kowloon-night，Jin）：2LK▸2LP▸236P 3 连，j.HP▸HP▸236P 3 连，LP▸冲▸HP▸623P 3 连，2HP▸623P 浮空 2 连，EX 214K▸623P 2 连，HP▸EX 236P 2 连，LP LP HP▸236236P 8 连（终结技在内）。
- AI：电脑（含门禁里的主角机器人）气快满（≥250）才用 EX，早用的话半条半条地花掉，超必杀就放不出来（机器人胜率从 16/16 掉到 13/16）；主角机器人和 `ai.rush: true` 的敌人会在打中后冲刺取消，再接重一档的普通技。

### Boss：铁伞（`kits/web/brawler/umbrella.js` 规则，`ironbrella.js` 画面）

fighters 里给 Boss 加两项：

- `"shield": {"arc": 150, "breaks": 6, "rest": 150}`：一把撑开的铁伞。他站着、走、防的时候伞是开的，正面 `arc` 度以内来的拳脚和气功波全挡住（不掉血、不硬直，只发一声闷响 `knock`）；出招、挨打、倒地时伞收在右手。从背后打、投技能打进去；同一把伞连挨 `breaks` 下（两秒没挨打就重新数）伞被打落 `rest` 帧，这时随便打。电脑（包括 `?bot=1` 的主角）对着开伞的人优先用投技（`ai.js` 权重 ×8）。
- `"phases": [{"below": 0.5, "hazard": {"every": 150, "warn": 66, "r": 1.4, "damage": 70}}]`：血量低于一半进入第二阶段（镜头推近他一下），之后每 `every` 帧在主角脚边（1 米以内随机）叫下一块招牌：地上先出红圈，`warn` 帧里从中心填满，最后 0.4 秒招牌从 9 米高落下，砸中圈里的所有人（他自己的手下也算）`damage` 伤害并击倒，碎片、震屏、`smash` + `fall` 声，招牌在地上躺两秒再沉下去。招牌是程序画的木框字牌（跌打、押、茶、當）。

九龙序章的拳场最后一关是铁伞老汉（`tie`，人物 `kits/web/chars/brawler_tie.json`），在凯德之后；布局脚本的 `FIGHTERS`、`MOVESETS`、`CHARS` 把他（和 `lotus_runt`）写进 game.json。

### 敌人：会防、冲刺有预警

- **挨打后会防**：电脑被打中后 90 帧内（`ALERT`）是警觉状态，防御概率按 `skill` 加成（最高 95%），所以连续轻拳压不住有本事的敌人；`skill` 0 的木桩不受影响。
- **冲刺招**（`travel ≥ 1.4` 的必杀）：先站定 32 帧（`RUSH_WARN`），喊一声（`warn` 音效），然后才冲。地上不画任何预警：用户 2026-12-21 说凭这一声就够了，红扇形（`telegraph.js`）整个删掉；全队 1080 帧内只冲一次，同一个人 1800 帧一次，Boss 减半。玩家按住 `L` / RB 或背向对手就能防。

### 场景要开阔

以后的场景做成**连续的开阔空间**，不要四面封死的小院子：多个敌人时要有地方绕开、不被堵在角落。九龙院子的格斗范围也从 10×7.5 放大到 11×8。

## 打击感（照 `docs/VFX_AND_COMBAT_JUICE_SPEC.md` 附录做，逐条对）

| 手段 | 在哪 | 数值 |
|---|---|---|
| 顿帧 | `rules.js` `TIERS.stop` | 轻 6 / 中 9 / 重 12 / 终结 14 帧（100–235 ms），攻守双方都冻，火花照走 |
| 前摇和收势 | `rules.js` `TEMPO`、`tempoAt` | 只对普通技：命中前片段放慢（轻 0.85、重 0.76），命中后在最远处停一下（重 0.48 速，0.1 秒）再慢慢收（0.8–0.85 速）。必杀/超必杀不放慢，否则取消接不上 |
| 冲步 | `rules.js` `LUNGE`、`travelOf` | 普通技向前带身体：轻 0.15 / 中 0.3 / 重 0.45 米；招式自己写了 `travel` 用自己的；空中技不冲 |
| 动作放大 | `core/anim/exaggerate.js`，角色 json 写 `"exaggerate": true` 才开 | 出招时背、肩、臂、腿相对站姿的转角乘以 轻 1.15 / 中 1.3 / 重 1.4 / 终结 1.45（最多 170°）。默认关：胯不在里面，放大后上身转过头、胯和腿没跟上，重腿看着上下身拧开（用户反馈"上半身和下半身是分离的"）；要更大的动作就换更大的动作片段 |
| 打击火花 | `hitfx.js` + 库里的 `lib:effects/spark_*.png`、`hit_*.png`（`HIT_FX`） | 主火花是 Eric VFX 包里画好颜色的序列帧：金色方向爆点（顺出招方向）、白色星爆、重击加橙色火团、放射光线、一道横向闪光；格挡是蓝色爆点。大小按 1.8 m 的人算（轻击约一个头大，重击到胸口），只亮 0.15–0.3 秒。同一点叠的加色层要少、颜色压在 1 以下，不然 bloom 会糊成白球 |
| 受击闪白 | `three/fighters.js` | 被打的人身上加一层自发光，从 0.4 往下退（随 `flash`），不是整身 0.9 的纯白：那样在 bloom 下成了白剪影，把火花和招式都盖掉了。命中灯也从 30×档位降到 6×档位 |
| 受击形变 | `view.js` `squash` | 受击方横向压扁再弹回，约 0.25 秒 |
| 伤害数字 | `hud.js` `number()` | 从打点弹出上飘，重击大而金，主角挨打是红的 |
| 连击升调 | `main.js` `climb` | 主角连段里的轻、中拳每一下升 5%，最多 1.26 倍（大三度）；重拳和终结技不升，保住低沉的份量 |
| 敌人重击预警 | 只有声音（`warn`，冲刺招） | 地上的红扇形 2026-12-21 按用户要求删掉 |
| 挥空惩罚 | `rules.js` `PUNISH`，`sim.hit` | 打在对方挥空后的收招里：伤害 ×1.25，顿帧 +3，飘 "PUNISH"（命中前打中仍是 COUNTER ×1.2 +2） |
| 残血减伤 | `rules.js` `MERCY` | 主角血量低于 25% 时每下只吃 75% |
| 镜头顺击退方向 | `view.js` `KICK` | 命中/格挡时镜头沿击打方向被推一下再弹回（弹簧，轻 3 cm → 终结 14 cm，反击/惩罚 ×1.3），和震屏叠加 |
| 火球 | `kiball.js`，贴图 `ki_*` / `ember_*` | 不是着色球体：素材包的能量核心 + 光晕 + 旋涡 + 缠绕气流 + 电弧闪烁 + 两条拖尾（蓝焰 + 彗尾，按屏幕上的飞行方向转），打中或飞完炸开一圈蓝色冲击，出手时掌心先闪一下；起手时（`chargeOf`）气在出招那只手上聚起来，跟着手走、随起手进度变大变亮，球一出手就没了。颜色压成深蓝，只在层层交叠的中心发白（以前叠出来一颗奶白球）；一套着色器、4 颗对象池。格挡、对波、超必杀起手也用这些贴图，不再画发光球和圆环 |
| 挥拳风声 | `fight_sfx.whiffs`，`sim` 的 `swing` 事件 | 每一下出手（连打每拳一下）在攻击判定开始的那一帧放风声，不是起手就放。声音从录好的风声里切出最响的那一段（轻 ≤0.22 秒、中 ≤0.3 秒、重 ≤0.45 秒）；音调随机 ±6%。风声原料在声音库 `_raw/whoosh_takes/<轻中重>_NN.wav`，用本机 MOSS-SoundEffect（`/mnt/ai/apps/MOSS-SoundEffect`，Apache-2.0）按"快拳划破空气""重拳""武术重踢"生成后挑的（看频谱：只要一个干净的鼓包）。原来用噪声合成，频谱平坦，听着是沙沙声，不要再用 |
| 打击音效 | `web_brawler.SOUNDS`，`fight_sfx.hits`，`kits/web/specs/brawler_carve.json` | 命中声按份量叠层做成 `hit_<轻中重终>_NN.wav`（`python -m factory.workers.fight_sfx` 一起生成）：轻 = `punch_light`（拳打肉）+ 一点 `punch_deep`；中 = `punch_deep`（`punch_low_deep_impact`）+ `punch_light`；重 = `punch_huge`（`punch_heavy_huge_distorted`）+ `punch_deep` 放慢 + `punch_light`；终结 = `punch_huge` 放慢 + `thud_deep`（`impact_deep_thud_bounce` 低通 900 Hz）+ `punch_deep`；每层都低通，再加一记合成的下滑低频，整体 4 kHz 以上切掉（实测 4 kHz 以上能量 < 0.1%，重心 100–250 Hz）。不要再叠 `punch_crack`（`punch_slap_whack_hit`，34–64% 的能量在 4 kHz 以上）：用户听到的"重拳打中有尖锐的高频沙沙声"就是它，现在只在火球命中时用；`punch_heavy`（`punch_grit_wet_impact`）重心 0.6–1.1 kHz、偏脆，不再用。每一记轻、中拳脚底下再垫一层压低的重击声（`main.js`），拳拳有分量。连击音调只给轻、中拳往上走，最多大三度（原来五声音阶一路升到 2 倍速，低沉的拳声变成了细的沙沙声）。原料都从虚幻包 ProSoundCollection 切：`Punches/` 和 `Miscellaneous/ObjectDeepThud/` 解压到 `/mnt/ai/game-factory-data/sfx_src/prosound`，`gf sfx-carve /mnt/ai/game-factory-data/sfx_src/prosound kits/web/specs/brawler_carve.json`，再跑 `fight_sfx`。格挡 `punch_block`。必杀喊声 `kiai`、火球出手 `ki_fire` 从 Sonniss 包里切。火球命中：`ki_hit`（Magic Spell 包的 `Magic_Explosion_5_*`，`gf sfx-carve /mnt/ai/game-factory-data/sfx_src/magicspell kits/web/specs/brawler_magic_carve.json`）+ `crack`，旧的 `ki_blast` 小声当尾音 |
| 撞人、撞墙 | `brawler/bump.js` | 被打飞、击倒的人速度超过 4 米/秒撞上别的敌人，对方被碰得晃一下（6 伤害，不倒地；2026-12-22 前是 35 伤害加倒地，一脚能放倒一片），飞的人减速四成；同一次飞行每人只撞一次。撞上墙或楼面再吃 25 伤害，顿 8 帧、反弹三成，镜头抖、扬尘、`heavy` + `fall` 声和手柄震动 |
| 冲击帧 | `view.js` `IMPACT` | KO 和必杀终结那一下，画面反相成黑白高对比 0.05 秒（CSS 滤镜，不重画） |
| 空中挨打竖向抖 | `view.js` | 被打的人离地时，镜头推的方向加一份竖向的 |
| 小喽啰成群 | 关卡 `fighters.<键>.size`（0.8–1.2） | 人物整体缩放；九龙序章的 `lotus_runt` 0.9 倍、150 血、技能 0.2，四五个一起上，撞成一串 |
| 已有的 | — | 闪白、震屏、FOV 冲击、受击抖动、拳脚拖尾、连击计数、挨打红边、手柄震动 |

## 招式动作从哪来

### 帧数节奏（像街霸那样干脆）

动捕动作是按演员的速度动的，格斗游戏不是：起手几帧、一下打出去、在伸满的位置定一下（让人看清这个姿势）、再收回来。Jin 的普通技都写了 `timing`（见 `gf guide 16`）：

| 档 | 起手 / 出招 / 定住 / 收招（60 Hz 帧） | 用在 |
|---|---|---|
| `light` | 4 / 3 / 2 / 8 | LP 刺拳、2LP |
| `medium` | 7 / 3 / 3 / 14 | MK 前踢 |
| `heavy` | 10 / 4 / 4 / 20 | HP 重拳、HK 高扫腿、2HP |
| `sweep` | 8 / 3 / 3 / 24 | 2HK 扫堂腿 |

**比 `timing` 更舒展的做法（2026-12-25，待用户看对比视频）**：用户说这个游戏的动作"总是有点生硬不舒展"，俯视 ARPG 的骑士却舒服。量出来三个原因：主角的动作来自十多个包，站法不一样；`timing` 把一招切成四段变速；运行时 `rules.js` 的 `TEMPO` 又变速一次。改法，每招可以单独开：

- 架势、走路、连段都从**同一个包**拿。连段用包里本来就编好的 `ComboA_1`、`ComboA_2`…，后一段从前一段的收势起步。
- 角色里写 `"attack": true, "windup": 9, "recover": 9`，不写 `timing`：整段留下。
- 招式里写 `"flow": true`：按原来的速度播，不再变速；打击感只靠命中定格。
- 招式里写 `"clips": ["jab", "jab2"]`：同一个键连着按，依次换动作。第一个要和 `clip` 一样。

必杀技、超必杀、跳踢、投技、蹲踢不写 `timing`：必杀技的节奏是招式本身（升龙离地、旋风腿转两圈），蹲踢是手 K 的、本身就是收膝再弹。蹲踢写了 `timing` 会让小臂拧过 90°，烘焙会报错。数值是经典正统派角色普通技的量级，不是照抄哪个游戏的帧数表。看效果：`limbs` 里打击点离肩/胯的距离逐帧看，应该是"缩 → 一下弹满 → 停两三帧 → 回到起点"。

主角 Jin 按街霸里"波动拳 / 升龙拳 / 旋风腿"那一类正统空手道角色配招（名字和外形都是原创）：

| 招式 | 动作 | 说明 |
|---|---|---|
| 待机 | `lib:anims/mixamo_fight/bouncing_fight_idle.fbx` | 原地小幅弹跳的格斗待机 |
| LP 刺拳 | `lib:anims/ue_punch/A_jab_01.fbx`，`timing: light`，`elbows: down` | 拳击刺拳，一出一收共 0.3 秒；原来的 KB 刺拳伸出后停太久，显得慢 |
| HP 重拳 | `lib:anims/fighting_animset_pro/KB_Superpunch.fbx`，`limb: rfist`，`elbows: down`，`timing: {startup 12, active 4, hold 12, recovery 18}` | 大幅重拳：右拳先甩到身后蓄力、转身，再整条手臂打直到正前方 0.84 米，伸直停 12 帧（0.2 秒）让人看清，再收回架势。自定帧数：preset 的 heavy 只停 4 帧，看着又快又短。连段 LP LP HP 仍然连得上（轻拳取消出来的重拳起手 ×1.6 速）。之前用过的 Kimodo `k_reverse_punch`（加 `torso twist -40` 扭正）幅度小、太快；`ue_martial/attacks_punch_chargestyle` 伸出去的是左手 |
| MK 前踢 | `lib:anims/kimodo_fight/k_front_kick.fbx`，`limb: rfoot`，`timing: medium` | 先提膝再弹出，脚踢到腰高、身子站直，两手一直护着脸（Kimodo 生成，不加约束）。烘焙自己找会认成右拳，要写 `limb: rfoot`（写 `lfoot` 找不到出招）。不要用：KB `MidKickFront` 踢的时候身子往后仰；Mixamo `kicking` 两手垂下来；MT `kneekick01` 是膝撞，脚几乎不离地 |
| HK 高扫腿 | `lib:anims/fighting_animset_pro/KB_m_HighKickRound_R_1.fbx`，`limb: rfoot`，`timing: heavy` | 右腿回旋踢到头高，支撑脚踩实、跟着转，两手一直护脸，踢完收回架势。不加 `torso` 扭转：原来加的 `twist 25` 加上运行时的动作放大，让上身转得比胯多，看着上下身分离；动作按原片段放，上下身一起转。原来的 MT `kick01` 两手像僵尸一样平伸、脚底朝前蹬，支撑腿脚尖朝后，看着是畸形的。TKD 包（`/mnt/mybook/Assets/new/TKDstyle AnimSet`）的踢腿多是跳踢、转身踢，转过来骨盆是歪的，没有能用的站立回旋踢 |
| 236P 潮掌（火球） | `lib:anims/kimodo_fight/k_palm_push.fbx`，`speed` 1.6 | 低马步双掌并拢推到胸前（Kimodo 加关键姿势生成）；原来的 Mixamo `fireball` 两手推出去是分开的 |
| 623P 鹤升（升龙） | `lib:anims/kimodo_fight/k_rising_upper.fbx`，`speed` 1.4，`limb: rfist` | 右拳直冲向上、身子跟着离地（Kimodo 加关键姿势生成）；烘焙把身子按回地面，腾空由招式的 `rise` 做 |
| 214K 旋风轮（旋风腿） | `lib:anims/kimodo_fight/k_hurricane.fbx`，`flying: true`，`limb: rfoot`，`windup` 0.1，`recover` 0.35 | 离地 0.35 米，右腿伸直、左膝收起，0.8 秒转两圈落地；脚扫在胸口高度（约 1 米），对手蹲下躲不过（扫在头的高度时 AI 一蹲就躲开，自动对打会输）。不是动捕，是 `tools/kimodo/held_spin.py` 按一个定格姿势转出来的（格斗游戏的旋风腿本来就是手 K 的，动捕做不出人悬在空中）。`flying` 让烘焙不把空中的身子按回地面。原来的 Mixamo `hurricane_kick` 贴着地面、腿是弯的，看不出是旋风腿 |
| 236236P 百潮（超必杀） | `quad_punch.fbx`，`hits: 4` | 四连快拳，接 `tide_final` 终结 |
| 防御 block / block_hit | `lib:anims/ue_punch/A_block.fbx`（block_hit 取前 0.5 秒） | 双拳双前臂并拢挡在脸前；原来的 `KB_Block_Loop` 是两手抱头侧身。按住防御键（L / RB）立刻举起防御；只按住背向对手时，敌人出手才举（`sim.js` 的 `guardButton`）。iClone 包的 block 动作骨架转过来是倒的，不能用 |
| j.LP / j.HP 跳拳 | `fighting_animset_pro/KB_JumpPunch.fbx` | 空中收腿出拳；j.HP 用同一段，档位更重 |
| j.LK 跳踩 | `fighting_animset_pro/KB_Jump_Loop2Kick.fbx` | 空中先收腿再往斜下踩出去。UE 的 `attacks_Jump_*` 是从站着起跳的整段，不能当空中招 |
| j.HK 坠鸥（跳踢） | `flying_kick.fbx`，`flying`、`level`、`trim: [0.28, 0.62]`，`limb: lfoot` | 大幅飞踢。整段里起跳前先深蹲（胯降到 0.48 米）、落地又蹲成一团，放在空中看着是驼背缩成一团；只留起跳到收腿那一段，胯保持一个高度，上下由游戏自己的跳跃负责 |
| 2HP 蹲下勾拳 | `lib:anims/fighting_animset_pro/KB_crouch_p_Uppercut_R.fbx`，`limb: rfist`，`timing: heavy` | 蹲着起身打上勾拳。原来的 `KB_crouch_m_Uppercut_R` 收招时背对镜头、胳膊甩到脑后 |
| 2LK 蹲踢 | `lib:anims/kimodo_fight/k_low_kick.fbx`，`limb: rfoot`，`windup` 0.3，`recover` 0.4 | 蹲下、身子立着、两手护脸，右膝收起再贴地弹出（`keyed_moves.py low_kick`）。原来的 KB `crouch_p_LowKick_L` 弯腰驼背、两手垂到地上 |
| 2HK 扫堂腿 | `lib:anims/kimodo_fight/k_sweep.fbx`，`limb: rfoot`，`timing: sweep` | 左腿深蹲、右腿伸直贴地，绕着左脚转一圈再站起来。`tools/kimodo/held_sweep.py` 按一个定格姿势转出来，转的时候根骨跟着挪，支撑脚不滑。`timing` 用整段动作，站起来那段一定在。不要用：KB `crouch_m_LowKickRound` 收招两腿劈开摊在地上；Mixamo `leg_sweep` 是站着往后扫；Kimodo 文字生成的"扫堂腿"都是站着踢 |
| LP+LK 退潮摔（投技） | `lib:anims/kimodo_fight/k_toss.fbx`，`limb: rfist`，`windup` 0.6，`recover` 0.6，`speed` 1.2 | 两手往前抓、拉回，身子拧过去弯下，两手并在一起往下斜甩。`tools/kimodo/keyed_moves.py toss` 按四个关键姿势插出来，只转上身，脚不动。命中判定在甩的那一下，对手正好那时倒地。原来的 KB `Backelbow_Uppercut` 两手举过头顶；Kimodo 文字生成的"摔"像挥拳加招手 |

`ue_punch`、`ue_martial` 两包是虚幻商城的（Punch! Animation Pack、MartialArtsFightGame，`gf ue-export` + `gf ue-anim` 转来）：授权只许用在虚幻引擎里，**只能个人测试**，卡片上有 `ue_only=true`，公开发布前要换掉。直拳类不要写 `limb`：写了 `limb` 按相对胯的速度找出拳，会把收拳认成出拳；不写按往外伸找，直拳才对。看动作好不好先在侧面近景逐帧看（侧面看不出就是镜头在身后，透视会让平伸的手臂看着往上翘）。

### 拳头、手腕、手肘（`factory/workers/fist.py`）

动作从哪个包来，手指就是哪个演员的样子：Kimodo 生成的拳是张开的平手、手腕往后掰，打出去像扇巴掌。所以 `hold: "fist"` 的人物烘焙时：

- **握拳**：每一节手指按自己的静止姿势朝掌心弯（食指到小指 80–90° / 100° / 70°，拇指压在外面），所有片段都是拳头。掌心朝哪边由食指根和小指根算，左右手镜像。片段写 `"hands": "open"` 的不握（掌推火球 `palm_cast`、投技 `throw`）。
- **直腕**：出招片段的手腕只留绕小臂的转，去掉弯折，拳头和小臂成一条线。在找出招之后做（拳头位置会动一点，先做会让多段招少找一下）。
- **手肘朝下**：片段写 `"elbows": "down"`，每一帧把上臂绕"肩→腕"这条线转，让手肘落在正下方往外 20° 以内（往里最多 15°）。拳头还在原来的位置，只是手肘不再往外翻（翻出去看着就是胳膊装反了）。量过：几个直拳原始动作在弯臂时手肘偏 25–55°，Kimodo 逆突最多，改完都在 20° 以内。Jin 的 LP、HP、2LP、2HP 都写了。

看效果用侧面和镜头方向的近景逐帧看，或者在 Blender 里量：肩、肘、腕三点，手肘偏离"肩→腕"线的方向。

### 3ds Max Biped 骨骼的动作（`tools/anim/biped_to_mixamo.py`）

Unity/Max 的动作包（比如 TKD 踢腿包）骨骼叫 `Bip001 R Forearm` 这种名字。`blender -b -P tools/anim/biped_to_mixamo.py -- 输出目录 a.fbx b.fbx ...` 把骨骼改成 Mixamo 的名字再写出来（名字对照在 `factory/workers/biped.py`），烘焙就能直接用。导入时要让 Blender 自动摆骨骼方向（Biped 的骨骼沿 X 轴，不改的话人是躺着的）；导出的帧范围按动作本身，不是场景默认的 250 帧。

### iClone / Reallusion 动作包（`tools/anim/iclone_to_mixamo.py`）

`/mnt/mybook/Assets/new/iClone_Animation`（72 个文件夹，约 2900 个 FBX）和 `Maxion_Animation` 用同一副 53 根骨骼，名字已经是 Mixamo 的（没有 `mixamorig:` 前缀，多一根 `Neck1`）。问题是骨骼的静止朝向全是单位矩阵，也就是每根骨骼在骨架空间里都"朝上"，腿和胳膊也一样。烘焙器拿骨骼的 Y 轴当肢体方向，所以直接用的话人是倒立的，两臂乱甩。转换器导入时让 Blender 把骨骼顺着肢体摆好，再写出来：

```bash
blender -b -P tools/anim/iclone_to_mixamo.py -- /mnt/ai/game-factory-data/cache/newpacks/iclone_mx \
    /mnt/mybook/Assets/new/iClone_Animation/31/Standing_Block_Idle.fbx  /mnt/mybook/Assets/new/iClone_Animation/23
```

- 参数可以是文件，也可以是文件夹（会递归找 `.fbx`）。
- 输出文件名带包的文件夹号，例如 `31_Standing_Block_Idle.fbx`，因为不同文件夹里常有同名动作。
- 每个包里的 `Beta.fbx` 是只有两帧的角色模型，会跳过。
- 缺躯干或四肢骨骼的文件也会跳过，并说明缺哪根。
- 单个文件坏了只记 `ICLONE FAIL`，不会中断整批；有失败时退出码为 1。

名字和判断逻辑在 `factory/workers/iclone.py`。转出来的文件和别的 Mixamo 动作一样，写进角色 spec 的 `fbx` 就行（素材不进仓库，用绝对路径）。

### 手 K 的华丽动作（2026-12-21 起主角用这些）

`lib:anims/ue_rpg_fighter`、`lib:anims/ue_stylish_fighter`：手 K 动作，弓步、侧踹、升拳都拉满，比动捕舒展得多。金和燕翎的主要招式都换成了它们。七种黑帮敌人的招式在 `tools/sealbreaker_chars.py`。连打认成一长段时写 `"blows": 7`，拆成 7 下。

### 动作包里没有的招：用 Kimodo 生成

NVIDIA Kimodo（本机 `/mnt/ai/apps/Kimodo`，模型 Kimodo-SOMA-RP-v1.2，NVIDIA Open Model License）按一句话生成动作，可以加"关键姿势"约束，输出 BVH，`gf ue-anim` 直接转成 Mixamo 骨骼。

```bash
K=/mnt/ai/game-factory-data/cache/kimodo
cd /mnt/ai/apps/Kimodo/repo
# 必须 CUDA_VISIBLE_DEVICES=0：不写会用到 GPU1（Strata 的卡），爆显存
CUDA_VISIBLE_DEVICES=0 TEXT_ENCODER_DEVICE=cpu HF_HOME=/mnt/ai/hf_cache /mnt/ai/apps/Kimodo/.venv/bin/kimodo_gen \
  "A martial artist in a low stance throws a hard straight punch with his right fist, pulling the left fist back to the hip." \
  --model Kimodo-SOMA-RP-v1.2 --duration 1.6 --num_samples 4 --output $K/punch --bvh --bvh_standard_tpose --seed 7
```

- 提示词只写动作本身，不写任何游戏或人物的名字。
- 只用文字时，双掌推出会两手打架，升龙拳不离地。办法是从一个好样本里取一帧，改成想要的姿势当约束，再生成：
  ```bash
  /mnt/ai/apps/Kimodo/.venv/bin/python tools/kimodo/kpose.py $K/punch/punch_02.npz $K/palms_c.json palms   # 双掌并拢
  /mnt/ai/apps/Kimodo/.venv/bin/python tools/kimodo/kpose.py $K/rising/rising_00.npz $K/rise_c.json rise   # 出拳最高时身子抬 0.55 米
  /mnt/ai/apps/Kimodo/.venv/bin/python tools/kimodo/check_pose.py $K/palms_c.json   # 先看约束姿势里两手在哪，再花 75 秒生成
  ```
  然后在 `kimodo_gen` 后加 `--constraints $K/palms_c.json`。
- 动捕做不出的定格招（人悬在空中转圈的旋风腿）用 `tools/kimodo/held_spin.py`：取一个样本第一帧当架势，定一个姿势，抬起、绕竖轴转几圈、落地，直接写成同样的 BVH。
- 扫堂腿、投技这类文字生成出不来的招也手 K：`tools/kimodo/held_sweep.py`（深蹲伸腿、绕支撑脚转一圈，根骨跟着挪所以脚不滑）、`tools/kimodo/keyed_moves.py <toss|low_kick>`（几个关键姿势之间插值，只转上身；新招就往 `MOVES` 里加一组关键姿势）。姿势写成"每根骨头指向哪"（面朝 +z，左边是 +x），改数字就能调；改完 `gf ue-anim` 转 FBX，进游戏侧面近景逐帧看。手 K 的动作烘焙时 `windup`/`recover` 要写够，不然默认值会把起手或收招切掉。
- 挑好的样本放进一个目录，执行 `gf ue-anim 目录 输出目录`，再用 `gf assets add 输出目录 --kind anim --license ai-made` 入库（`kimodo_fight` 就是这样来的）。
- 每个样本先画成火柴人逐帧看，进游戏后再用侧面近景看。

Mixamo 的动作头尾有很长的站姿，烘焙自动按出拳的快慢切掉；`windup` / `recover` 是留在出拳前后的秒数。找不到出拳时（报 "no blow found"）：动作太慢就加 `speed`；`limb` 写错了手（Mixamo 有的招是左手）会把向后蓄力认成出拳，去掉 `limb` 或改成另一只手，再看烘焙出的 `hits[0].window` 那几帧拳头是不是在往前、往上走。

## 几章合成一个游戏（`factory/pipelines/web_chapters.py`）

项目里放 `chapters.json`：`{"title": "Sealbreaker 破印", "chapters": [{"dir": "one", "number": "第一章", "name": "还伞", "about": "...", "picture": "/图.png"}, ...]}`，每个 `dir` 是一个完整的游戏项目（自己的 `game.json`）。`gf web-build 项目` 把每章都构建好放进 `dist/`，入口是选章页（`kits/web/chapters/index.html`）。构建时把下一章写进 `game.json` 的 `next`，打通后按 Ⓐ 直接过去，主角不变。`"reward": {"arm": "iron", "name": "铁骨伞", "note": "一句说明", "after": "two"}`：打通 `after` 那章后，每一章的标题画面都多一个开关（E / Ⓨ / 点一下），两位主角带着它开打；没打通时加 `?carry=1` 可以试。`gf web-check 项目` 逐章跑门禁。

## 门禁查什么（`kits/web/brawler/check.mjs`）

先用这个游戏自己的人物在 node 里跑（不开浏览器）：

| 报错 | 处理 |
|---|---|
| `inputs that do not give their move` | 两个招式的输入互相吞了（例如 `236P` 和 `2363P`），改输入 |
| `combo "..." did not land` | 普通技取消成必杀、浮空追打、超必杀接终结技、飞行道具、投技，有一个打不中：看 `got`。多半是 `cancel` 没写，或动作的出拳太慢/太近 |
| `the computer-played hero won x/6 runs (needs half)` | 太难了：降低敌人 `skill`/`hp`，提高 `recover`，或给主角更好的招 |
| `specials the hero never used` | 这个必杀电脑都不用：射程或出招时间不合理 |
| `s without a blow landing` | 有一场打了 40 秒没人打中：两边站桩或打不到 |
| `hitstop not the tier's` | 顿帧和档位对不上 |
| `the same seed did not play the same fight` | sim 里用了 `Math.random` 之类不定的东西 |

然后真 Chrome 截图：标题、开打、超必杀定格、Boss VS、Boss 战、boon 选择、招式表、减少动态效果。console 不能有错误，draw call 不能超过 200。

另外三项真人和真机器的检查：

| 报错 | 处理 |
|---|---|
| `keyboard: ...` / `pad: ...` | 键盘或 Xbox 手柄（假手柄注入 `navigator.getGamepads`）开不了局、走不动、出不了招、倒地按键 1.5 秒内起不来、选不了 boon：看 `input.js`、`hud.js` |
| `on a 180 Hz screen a body's hips went ...` / `planted feet skate ...` / `no body walked with planted feet` | 180 Hz 屏幕（每个 60 Hz 的 sim 步画 3 帧）上人物飞走。three 的 mixer 只在片段值变了时才写骨骼，两步之间的帧骨骼还是上一帧画出来的姿势，惯性偏移、腿转向、脚 IK 又叠一次。凡是用 `Inertia` 的身体，都用 `inertia.mix(mixer, dt)` 代替 `mixer.update(dt)`：先把片段姿势放回去再更新 |

开局卡顿：`view.warm()` 在加载画面里把每个人物、每种火球和一条拳脚拖尾（`vfx.stand()`）都摆出来一次，编译着色器、上传全部贴图、走一遍阴影和后期，再收走。Windows 上 Chrome 走 ANGLE→Direct3D，编译比 Linux 慢得多，没预热的话第一帧会卡好几秒。场景里不要临时 `new PointLight`：灯的数量一变，所有受光材质都要重编译。火球的灯是开局建好的一盏，用时调亮度。街巷的灯最多 5 盏真灯（`MAX_REAL_LIGHTS`），其余写 `"light": false`，只在地上画一片光晕：每盏真灯都要在每个受光着色器里算一遍，Windows 上编译时间跟着涨。门禁查开打后有没有新编着色器（`new_shaders` 必须是 0）。

走路用 mobility 包的正常走路（`MOB1_M1_Walk_F_IP` / `Walk_B_IP`），不要用格斗包的 `KB_WalkFwd1`：那是架势垫步，前脚迈、后脚拖，俯视看就是一条腿伸不直被拖着走。手柄左摇杆推满就跑（RB 防御时除外），轻推是面向敌人走，十字键走。

## 加一个新人物

1. 模型：写实的人形（`lib:chars/`），`gf web-char` 规格里 `"hold": "fist"`。主角 Jin 现在用 Mixamo 的 Brute（`lib:chars/mx_brute.glb`）：原来的 `brawler_hero_g` 左肩上有个凹坑（蒙皮问题）。Mixamo 角色转成 glb：`blender -b -P tools/anim/mixamo_char_glb.py -- 角色.fbx 输出.glb BattleAxe,Icosphere`（导入 FBX、删掉动画和名字以这些开头的网格，比如 Brute 背上的斧头，再导出）。烘焙对 Mixamo 骨架自动做两件事（`char_blender.py`）：
   - `hand_tails`：手骨的尾巴放到中指根。glTF 不存骨骼尾巴，导入器猜的手骨有几米长，拳头被算在 4 米外，一下都打不中。
   - `forearm_twists`：没有小臂扭转骨时，给每条小臂加一根 `LeftLowerArmTwist`，小臂皮肤从肘到腕按距离分给它，再按手转的一半转它。不然整条小臂的转动全压在手腕上（倒地动作 171°），手腕的皮像拧毛巾，烘焙会报错。
   - `solid_skins`：皮肤、衣服、鞋画成实心（OPAQUE），头发、睫毛、胡子用镂空（MASK），什么都不半透明混合。Mixamo 的 FBX 把每张贴图的 alpha 都接到了材质上，导出的 glTF 里身体是 BLEND，混合的表面挡不住后面的东西，胳膊和腿就透过身体露出来。`tests/test_solid_skins.py` 检查最近一次烘焙。
   - 画面插值（`brawler/tween.js`）：模拟每秒 60 步，屏幕可能 180 Hz。每个角色画在上一步和这一步之间（`f.was` 到当前位置，按时钟进到下一步的比例），镜头也跟插值后的位置。不插值时，跑动的主角每三帧跳一次，镜头却在平滑跟随，看上去像重影。一步内移动超过 1.5 米（复活点、传送）就直接画在新位置。
   - 动作走样先查源动作：逐骨比较源 FBX 和主角每一帧肢段（上臂、小臂、大腿、小腿、脚）的世界方向，重定向本身误差为 0°；走样来自两处。一是选的源动作不对：`KB_Superpunch` 是张开双臂的飞扑，`KB_m_HighKickRound_R_1` 踢完整个身子转到背对镜头。重拳改用 `ue_punch/A_rightcross`（手臂完全伸直再收回），重腿改用 `KB_m_RoundhouseKickRight`（腿水平踢出，不转身）。二是 `elbows: "down"`：它绕肩到腕的连线转上臂，在重拳上把手臂扭离原动作 70°，所以重拳不再用它。换动作前先在 Blender 里渲染每 1/8 段的联系表，看源动作本身对不对。
   - 必杀技也换了源动作：鹤升（飞龙拳）用 `ue_martial/attacks_Jump_UpperCut01`（真正跳起的上勾拳）；旋风轮用 mixamo `hurricane_kick`（空中旋转、两腿伸直），`speed: 0.75` 放慢，出招的是左脚（`limb: "lfoot"`）；潮掌用 mixamo `fireball`（双掌推出）。原来的 kimodo 生成动作里，旋风轮的支撑腿像坐椅子一样弯成 90°。旋风轮的脚一直以同样速度绕身体转，找招点的程序只看到一整段，所以加了 `"blows": "front"`：脚每转到身前一次算一下（`strikes.front_blows`），三下各自能打中。源动作在离地很近的高度转，`"lift": 0.45` 把整段抬高 0.45 米（只用于 `flying` 的动作）。
   - 肩、胯扭转骨（`twists.py`，`limb_twists`、`turn_back`）：Mixamo 骨架的上臂和大腿各只有一根骨头，动作让手臂内旋（勾拳）或大腿外旋（回旋踢）时，肩膀、胯部的皮跟着远端一起转，像拧毛巾。烘焙时给每条上臂加 `LeftUpperArmTwist`、每条大腿加 `LeftThighTwist`（挂在上臂、大腿根上），关节处的皮全归它、到肘和膝归零（平滑过渡），每帧把肢体绕自身轴的转动反转一半给它：关节处的皮只转一半。
   - 脚背不绷直（`feet.py`，`relax_feet`）：动作捕捉的演员穿袜子，脚一离地就像跳舞一样绷脚尖，套在穿鞋的模型上像脚折断了。每只离地的脚（脚踝高过 0.16 米开始，0.30 米以上全量），脚踝最多离开站立姿势 25°，脚趾 15°，沿原动作弯的方向截断，所以抬脚时不会突然一跳。只用于徒手格斗角色（`hold: "fist"`）。
   - 大拇指（`fist.py`）：拳头的大拇指第一节先横过来（`THUMB_MIX` 0.3：只有三成往掌心弯，七成横过手掌）、弯 50°，压在食指和中指外面；原来只往掌心弯 15°，大拇指从拳头下面岔出去。
   - 蹲下上勾拳（`low_upper`）的源动作本身没问题，畸形来自 `elbows: "down"`，它把出拳的手臂甩到侧面，已去掉。空中轻踢（`jump_lkick`）改用 `ue_martial/Inplace_Jump_atk1`（空中侧踢，腿伸直）：这是一整个原地跳，`"trim": [0.27, 0.73]` 只留空中那段，`"level": true` 让髋部保持同一高度——游戏自己会让身体沿跳跃弧线走，不然跳的高度会叠两次（只用于 `flying` 的动作）。原来的 `KB_Jump_Loop2Kick` 两腿交叉缠在一起。
   - 敌人的招式也逐个渲染过（2026-12，每招 5 帧联系表）。两个源动作不能用：`KB_crouch_p_LowKick_L` 踢的时候整个人折下去，头碰到膝盖；`KB_crouch_m_LowKickRound_R` 扫到一半整个人趴在地上。Bram、Kade 的蹲踢换成主角用的 kimodo `k_low_kick`，Kade 的扫腿换成 `KB_crouch_p_LowKickRound_R`（转身扫，不趴下），两人的跳踢换成主角的 mixamo `flying_kick`（`flying` `level` `trim`）。`test_web_games.py` 不许任何角色再用这两个源动作，所有 `jump_kick` 都要裁掉起跳和落地。小喽啰、铁伞老汉的招式没有问题（重摆拳收招时弓背转身是原动作，不是骨骼出错）。Jin 的 LP、2LP 留着 `elbows: "down"`：对比渲染过，去掉后蹲刺拳的拳头会翻成拇指朝下。
2. 动作：`lib:anims/fighting_animset_pro/`（235 个原地动作，60 帧），每个攻击动作写 `"attack": true`，`limb`（`rfist` `lfist` `rfoot` …）指明哪只手脚在打；烘焙会量出每一击的时间窗。看 16 的"徒手格斗"。
3. `fighters` 加一行，`movesets` 加一张招式表，`waves` 里用上；`gf web-check`。

## 必杀键（O / 手柄 RT）

像 SF6 的现代操作：一个键出必杀，不用搓招。招式的 `"assist"` 写摇杆方向：`"5"` 单按，`"6"` 朝敌人，`"4"` 背向敌人，`"2"` 蹲着（只给超必杀，需要满一格气，不够时出 `"5"` 的招）。只有必杀和超必杀能带 assist，同一套招里方向不能重复（`web_brawler.py` 检查）。原来的搓招照样能用。手柄 RT 改成必杀键后，跑步靠摇杆推到底。

## 示范模式（`?demo=1`）

`brawler/demo.js`：主角对着一个不动、不会倒下的木桩，把每一招按顺序打一遍：普通技、必杀、超必杀、投技，然后是角色的目标连段，再加两套示范连段（轻拳链接重拳再接升龙；挑空再追打）。招是照玩家的输入打出来的（摇杆和按键进输入记录），所以示范的就是真实的出招。默认 1/10 速度。手柄：LB / RB 慢一档 / 快一档（0.05 到 1 倍），→ 下一招，← 上一招，Ⓐ 再来一次，Menu 暂停。键盘：`[` `]` 调速度，N、B、R，P 暂停。屏幕下方显示招名和按法。蹲着的连段在两下之间一直按着蹲。
