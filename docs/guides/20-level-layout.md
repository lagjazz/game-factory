# 射击游戏的地图：先生成骨架，再检查，最后换模型

用于俯视小队射击游戏（`kind: "shooter"`，指南 18）。你只写一份**关卡意图** `level.json`，说清楚有几段街区、哪段打仗。程序会生成下面这些：

- 街道、横街、后巷；
- 地块和能进去的房子，房子有门、窗台和破损；
- 车、路障、沙袋；
- 敌人、补给、武器箱和出口。

然后用门禁检查这张图能不能打。

![生成的地图俯视图](img/level_plan.png)

## 流程（照着做，别跳步）

```bash
P=/mnt/ai/game-factory-data/projects/我的游戏      # 已经用 gf web-new --kind shooter 建好
cp kits/web/specs/level.json $P/level.json         # 1. 复制样例
# 2. 改 $P/level.json（见下），一次只改一样
gf level-make $P                                   # 3. 生成：改写 game.json 的 map、fights、player、allies、exit、supplies、pickups
gf level-check $P                                  # 4. 检查，并画出 $P/shots/plan.png
# 5. 看 plan.png；有问题按下面的“报错怎么改”改 level.json，回到第 3 步
gf web-check $P                                    # 6. 机器人实玩门禁（指南 18）
```

- 第一次运行 `gf level-make` 时，会把原来的 game.json 存成 `game.before-level.json`。
- `units`、`weapons`、`chars`、`sounds` 这几项不会被改动。
- 同一个 `seed` 永远生成同一张图。想换一张，就换 `seed`。

## level.json

```json
{"seed": 4, "size": [-90, -22, 90, 22],
 "zones": [
  {"type": "street", "length": 30},
  {"type": "checkpoint", "length": 34, "fight": {"trooper": 3}, "pickup": "shotgun"},
  {"type": "street", "length": 26},
  {"type": "square", "length": 44, "fight": {"trooper": 4, "heavy": 1}, "later": {"count": 2}, "pickup": "sniper"},
  {"type": "street", "length": 22, "pickup": "launcher"},
  {"type": "yard", "length": 44, "fight": {"tank": 1, "trooper": 2}}]}
```

**`size`**：地图范围，单位米。
- 写法是 `[西, 南, 东, 北]`，宽 40–180 米，高 16–44 米。
- 高度用 44 米，这样街道两边各有 9 米以上的房子。

**`zones`**：从西（玩家出生处）到东（出口）依次排开。
- `length` 是相对长度，程序会按比例铺满整张地图。
- 每段都有一条东西向的主街，主街的南北位置每段随机错开。
- 两段之间有一条贯通南北的横街，地图的上下边各有一条后巷。

**`type`**：

| 类型 | 生成什么 | 适合 |
|---|---|---|
| `street` | 两边是成排的房子，路边停着车 | 过渡、小冲突 |
| `checkpoint` | 路中间两道错开的路障，人行道上两个开口朝东的沙袋机枪位 | 第一场仗 |
| `square` | 浅进深的房子围着广场，中间有纪念碑，四个花坛，几辆车 | 大场面 |
| `yard` | 一侧是带围墙的仓库院子（临街大门、后门、仓库、油罐），另一侧是房子 | 坦克战、最后一场 |

**每段可以写的键**：
- `fight`：这段的敌人，格式是 `{"单位名": 数量}`，单位名来自 game.json 的 `units`。
  - 载具（有 `vehicle` 的单位，比如坦克）放在路上。
  - 步兵放在**朝西的掩体后面**：墙在他和玩家来的方向之间。
  - 程序会自动让一个敌人巡逻，让一个敌人朝别处看，给玩家摸过去的机会。
- `later`：开打以后从后巷来的增援，例如 `{"count": 2, "after": 18, "unit": "trooper"}`。
- `pickup`：在这段的入口放一个武器箱，值是武器名。
- `damage`：0–1，房子破损的比例，默认 0.3–0.5。
- `cars`：这段停几辆车。
- `name`：交战的名字，显示在屏幕上方。默认用类型名。
- `street`：主街的南北位置，单位米。不写就随机。

**排法的规矩**：
- **两段交战之间隔一段 `street`**，否则一段的枪声会把另一段的敌人引来。检查要求两段的敌人相距 20 米以上。
- 每段交战前面会自动放一个补给箱。

## 房子：建筑合同（以后换真模型照这个做）

现在房子是灰盒。以后做的建筑模型只要符合下面的尺寸，就能直接替换灰盒，地图不用重做：

- **轮廓**：长方形，单位米。临街的一面贴着人行道边缘。相邻两栋房子之间留 0.7 米（墙不重叠）。
- **墙**：厚 0.55 米，画到 2.8 米高，在一层的高度切开，这样从上往下能看进房间。墙顶的切面是深色。真模型可以做成 1–2 层（`storeys`），但游戏只显示切开的一层。
- **门洞**：宽 2 米。这是游戏要求的宽度：人体宽 0.9 米，加上两边墙的厚度。临街一面一个门，背面一个门。进深 8 米以上的房子，中间有一道隔墙，也开一个门。
- **窗**：宽 1.2–2 米，窗下是窗台 `sill`。窗台高 1.05 米，站着能隔窗开枪，蹲下就能躲。
- **破损** `state`：
  - `whole`：完好；
  - `breached`：一面墙被炸开 2–3 米的口子；
  - `ruin`：墙只剩齐膝高（`ruin`），只留一个墙角是完整的。
- 每栋房子都写在 `map.town.buildings` 里：`foot` 是轮廓，`front` 是临街的一面（`n` 或 `s`），`doors` 是门的位置。

**掩体种类**（map.cover 每段的第 5 个值）：

| 值 | 是什么 |
|---|---|
| `wall`、`high` | 挡住一切 |
| `sill`、`ruin`、`car`、`sandbag`、`planter`、`low` | 只挡 1.05 米以下的子弹 |

## gf level-check 查什么（门禁：退出码不为 0 就是没过）

| 查的项 | 要求 | 报错怎么改 |
|---|---|---|
| 能走到 | 出口、补给、武器箱、每个敌人、每个房间都能从出生点走到 | 换 `seed`；还不行就把这段的 `damage` 调高，炸开的墙多了，路就多 |
| 玩家的掩体 | 每场交战，在敌人西边 25 米内，至少 3 个朝东的掩体位 | 在前一段加 `cars`，或者把前一段换成 `checkpoint` 或 `street` |
| 敌人在掩体里 | 至少 60% 的步兵站在朝西的掩体后面 | 敌人太多、掩体不够：减少 `fight` 的人数，或者加长这一段 |
| 开阔地 | 玩家最后一个掩体到最近的敌人 5–25 米 | 太远：加 `cars`；太近：加长这一段 |
| 不止一条路 | 从交战入口到敌人，至少 2 条互不重叠的路（后巷、横街、穿房子都算） | 加长这一段，或者换 `seed` |
| 两场仗分开 | 不同交战的敌人相距 20 米以上 | 中间加一段 `street` |

`plan.png` 图例：
- 蓝点：玩家；红点：敌人；大红点：坦克；
- 绿方块：补给；黄方块：武器箱；绿圈：出口；
- 红虚线框：交战范围；实线和虚线：检查找到的几条进攻路线；
- 浅色块是房子：越暗破损越重。

## 改代码的人看

| 文件 | 内容 |
|---|---|
| `kits/web/shooter/level/town.js` | 街区、地块、房子；新的区域类型加在 `ZONES` 里 |
| `kits/web/shooter/level/fights.js` | 敌人、出生点、补给 |
| `kits/web/shooter/level/score.js` | 检查和阈值（`RULES`） |
| `kits/web/shooter/level/plan.js` | 俯视图 |
| `kits/web/shooter/townview.js` | 游戏里画灰盒（同一种外观的合并成一个网格） |
| `kits/web/shooter/map.js` | `KINDS` 和 `TALL` 是掩体种类。改了这里，要同步改 `factory/pipelines/web_shooter.py` 的 `COVER_KINDS`（有测试盯着） |

- 测试：`kits/web/tests/level.test.js`。
- 寻路格子只查附近 4 米内的墙（`map.js` 的 `buckets`），所以 180 米的大图也只要零点几秒。
- 地图写了 `flat: true` 时，场内地面是平的（`td/land.js`）。
