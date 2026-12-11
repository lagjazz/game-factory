# 塔防游戏（俯视，现代战争）

先读 01（GPU 规则）。完整例子：`kits/web/specs/td.json`。

![例子](img/web_td.jpg)

本地 LLM 只看本页做的《夜袭》（两路夹击，自创重型坦克和火箭炮）：

![夜袭](img/web_llm_td.jpg)

地面、树、烟火、声音、操作、工具栏**都已经做好**。你只写一个 `game.json`：地图、炮塔、敌人、波次。

## 流程（照着做，别跳步）

```bash
P=/mnt/ai/game-factory-data/projects/我的塔防
gf web-new $P --kind td        # 1. 得到一份能玩的例子
# 2. 改 $P/game.json，一次只改一样：先 map，再 waves，最后 towers 和 enemies
gf web-check $P --quick        # 3. 机器人试玩，约 15 秒。有 problems 就改，回到 2
gf web-check $P                # 4. 完整门禁，约 4 分钟。"ok": true 才算完成
# 5. 看 $P/shots/ 里的 early、middle、late、placing 四张图
```

- **第 3 步可以跑很多次，第 4 步等第 3 步没问题再跑。** 只过了 `--quick` 不算完成。
- 第 4 步要用 GPU0；UE 编辑器开着时先关掉。
- 自己玩：`gf web-serve $P`，手机玩加 `--lan`。

## 禁令

1. **不要改 `$P/src`**，每次构建都会重新复制。
2. **键名不要自己发明。** 写错会报 `has no key`，报错里有全部可用的键。
3. **不要同时改好几个数值。** 改一个，跑一次 `--quick`，看结果。

## 地图 `map`

单位是米，原点在正中。**x 向右，y 向上。**

```json
"map": {
  "size": [-24, -14, 24, 14],
  "cell": 2,
  "roads": {"main": [[-27, 7], [-13, 7], [-13, -7], [1, -7], [1, 8], [14, 8], [14, -3], [21, -3]]},
  "blocked": []
}
```

- `size`：`[左, 下, 右, 上]`。**就用例子里的 48 × 28**，正好一屏
- `cell`：炮塔格子，固定写 2
- `roads`：每条路是一串转折点。**第一个点在 `size` 外面**（敌人从那里来），**最后一个点在 `size` 里面**（指挥部自动建在那里，离边缘留 3 米）
- 路的两段平行时**至少隔 10 米**，中间才放得下两排炮塔
- 只有一条路时总长 80–130 米（把每段长度加起来），两条路时每条约 50 米。太短打不完，太长没意思
- 拐 4–6 个弯最好。弯多的地方，一座炮塔能打到好几段路
- `blocked`：不许建造的矩形 `[左, 下, 右, 上]`，可以不写

直升机不走路，从路的起点**直线**飞到终点。

### 现成的路（直接抄）

| 形状 | `roads` |
|---|---|
| 蛇形（例子） | `{"main": [[-27, 7], [-13, 7], [-13, -7], [1, -7], [1, 8], [14, 8], [14, -3], [21, -3]]}` |
| 回字形 | `{"main": [[-27, -10], [18, -10], [18, 10], [-16, 10], [-16, 0], [6, 0]]}` |
| 上下两路夹击 | `{"north": [[-27, 9], [-4, 9], [-4, 1], [20, 1]], "south": [[-10, -17], [-10, -9], [10, -9], [10, 1], [20, 1]]}` |

两条路时，每个波次的组要写 `"road": "north"` 或 `"road": "south"`；不写就走第一条。

## 炮塔 `towers`

```json
"mg": {
  "name": "机枪", "about": "射速快，打步兵和轻车。打不动坦克。", "model": "mg",
  "cost": 100, "targets": ["ground", "air"], "weapon": "bullet", "range": 7, "rate": 6, "damage": 7, "turn": 6,
  "upgrades": [{"cost": 90, "name": "双联机枪", "damage": 10, "rate": 7.5}]
}
```

| 键 | 意思 |
|---|---|
| `model` | 外形，只有 `mg` `gun` `at` `aa` |
| `weapon` | 打法，只有下表四种 |
| `targets` | 能打谁：`"ground"` 地面，`"air"` 空中 |
| `range` `minRange` | 最远、最近射程（米） |
| `rate` | 每秒几发 |
| `damage` `pierce` | 伤害、穿甲 |
| `splash` | 爆炸半径（米） |
| `speed` `turn` | 炮弹速度（米/秒）、炮口转速 |
| `upgrades` | 最多写 2 级。只写**变了的**数值，没写的不变 |

| `weapon` | 特点 | 必须写 |
|---|---|---|
| `bullet` | 立刻命中一个 | |
| `flak` | 空中爆炸，打一片 | `splash` |
| `missile` | 追踪一个目标 | `speed` |
| `shell` | 抛物线，炸一片；打快车会打偏 | `speed` `splash` |

**护甲算法：** 实际伤害 = 伤害 −（敌人护甲 − 穿甲），最少留 15%。
所以机枪（伤害 7）打坦克（护甲 45）只有 1 点；反坦克导弹（180，穿甲 60）全额。**这就是让玩家混着造炮塔的办法。**

炮塔 4–5 种，再多手机上放不下。

## 敌人 `enemies`

```json
"tank": {"name": "坦克", "model": "tank", "hp": 800, "armor": 45, "speed": 1.5, "bounty": 45, "leak": 3, "size": 1.3, "lane": -0.8, "spread": 0.1}
```

| 键 | 意思 | 步兵 | 吉普 | 坦克 | 直升机 |
|---|---|---|---|---|---|
| `model` | 外形，只有这四种 | `soldier` | `jeep` | `tank` | `heli` |
| `hp` | 血 | 70 | 190 | 800 | 330 |
| `armor` | 护甲 | 0 | 3 | 45 | 4 |
| `speed` | 米/秒 | 1.9 | 4 | 1.5 | 2.6 |
| `bounty` | 打死给多少钱 | 6 | 14 | 45 | 30 |
| `leak` | 漏过去扣几条命 | 1 | 1 | 3 | 2 |
| `size` | 被打中的大小 | 0.3 | 0.9 | 1.3 | 1.2 |
| `air` | 会飞 | | | | `true` |
| `lane` | 靠左几米走 | 0 | 1 | −0.8 | 0 |
| `spread` | 左右散开几米 | 1.3 | 0.2 | 0.1 | 2.5 |

想要新敌人，用现有外形改数值，例如"重型坦克"：`"model": "tank", "hp": 2000, "armor": 60, "speed": 1.1, "bounty": 100, "leak": 5`。

## 波次 `waves`

```json
{"bonus": 70, "groups": [
  {"enemy": "soldier", "count": 12, "every": 0.8},
  {"enemy": "jeep", "count": 2, "every": 3, "delay": 8, "hp": 1.2}
]}
```

`count` 几个，`every` 隔几秒来一个，`delay` 等几秒才开始，`hp` 血量倍数，`road` 走哪条路。`bonus` 是守住后的奖金。

### 十波的写法

| 波 | 目的 | 内容 |
|---|---|---|
| 1 | 学会建造 | 8 个步兵 |
| 2 | 加一种 | 步兵 + 2 辆吉普 |
| 3 | 考验速度 | 7 辆吉普 |
| 4 | 第一辆坦克 | 步兵 + **1** 辆坦克 |
| 5 | 第一次空袭 | 3 架直升机 |
| 6–8 | 两种混着来，数量渐多 | |
| 9 | 预演决战 | `hp` 1.2–1.3 |
| 10 | 决战，所有敌人一起上 | `hp` 1.5–2.6 |

**一波只介绍一种新敌人。** 新敌人第一次出现时数量要少。

## 其他

```json
"title": "钢铁防线", "intro": "一两句话的任务说明。",
"lighting": "day", "money": 450, "lives": 20, "rest": 15,
"strike": {"name": "空袭", "cooldown": 45, "delay": 1.6, "radius": 4, "damage": 260}
```

`lighting`：`day` 白天、`dusk` 黄昏、`night` 夜晚。`rest`：两波之间休息几秒。`strike`：玩家的空袭，可以整段不写。

## 平衡：看 `--quick` 的报告

- `smart`：会打的机器人，打 3 局
- `novice`：乱造的新手，打 3 局
- `one`：只造一种炮塔，每种打 1 局
- `lives_after_each_wave`：每一波过后还剩几条命。**哪里掉得多，哪一波就难**

**目标：`smart` 赢 3 局、最后剩 5–18 条命；`novice` 死在后半场。**

| 报告里写 | 怎么改 |
|---|---|
| `too hard` | 看 `lives_after_each_wave` 是哪一波；把那一波的 `count` 减两成，或它前一波的 `bonus` 加 50 |
| `easy: a good player loses no life` | **只加最后一波的 `hp`，每次乘 1.05**，直到开始掉命。一次加太多会从不掉命直接变成全输 |
| `too easy` | 加最后三波的 `count` |
| `towers.X alone wins` | 减它的 `damage`，或多放一种它打不了的敌人 |
| `towers.X is never worth buying` | 减它的 `cost`，或多放只有它能打的敌人 |
| `the first waves are too hard` | 加 `money`，减前两波的 `count` |
| `never ended` | 有敌人谁也打不死：检查 `armor` 和 `targets` |

## 门禁报错

| 报错 | 怎么改 |
|---|---|
| `has no key` | 键名写错，用报错里列出的名字 |
| `must start outside` / `must end inside` | 挪路的第一个 / 最后一个点 |
| `flies, but no tower` | 至少一种炮塔的 `targets` 里要有 `"air"` |
| `built nothing` | 地图正中没有空地，挪一下路 |
| `fps with 200 enemies` | 先确认没有别的程序占 GPU0，再跑一次 |
| `error:` / `console:` | 再跑一次；还在就原样报告给用户 |

## 看截图检查

1. 整条路和指挥部都在画面里，没有被工具栏挡住
2. 路边有地方放炮塔，不是全被路占满
3. `late.png` 里能看到激烈的战斗，又能分清敌人和炮塔

## 换音效

不用写，已经配好。想换：`"sounds": {"mg": "名字"}`，名字在 `/mnt/ai/game-factory-data/staging/sfx_combat`。键：`mg cannon missile flak boom build alarm deny ambience far rifles engine rotor fire jet debris`。
