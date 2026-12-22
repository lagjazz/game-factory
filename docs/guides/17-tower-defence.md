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

- `size`：`[左, 下, 右, 上]`。32 × 20 到 48 × 28 之间，镜头会自动对准整张图
- `size` 外面还有约 95 米的大地：山坡、远林、道路和河一直接到雾里（见下面“画面”）。镜头从左下角斜着看进去，滚轮拉远、按住拖动可以压低镜头看地平线
- `cell`：炮塔格子，固定写 2
- `roads`：每条路是一串转折点。**第一个点在 `size` 外面**（敌人从那里来），**最后一个点在 `size` 里面**（指挥部自动建在那里，离边缘留 3 米）
- 路的两段平行时**至少隔 10 米**，中间才放得下两排炮塔
- 只有一条路时总长 80–130 米（把每段长度加起来），两条路时每条约 50 米。太短打不完，太长没意思
- 拐 4–6 个弯最好。弯多的地方，一座炮塔能打到好几段路
- `blocked`：不许建造的矩形 `[左, 下, 右, 上]`，可以不写
- `river`：一条河，写一串点 `[[x, y], ...]`，从地图一头穿到另一头。路过河的地方自动搭桥。河里不能建造。可以不写
- `hills`：小山坡 `[x, y, 半径, 高度]`，高度 0–4 米。山上可以建炮塔。可以不写
- `woods`：树林 `[x, y, 半径]`，里面长满大树，不能建造。放在格子边缘和角上，别占掉路中间的空地。可以不写
- `theme`：`field`（默认）田野：草地、鹅卵石路、大树；`city` 被炸毁的城市：裂开的柏油路、水泥地、碎砖堆，树和草很少，路边有路障和车，场地的两边和后面自动立起炸塌的楼房，再往外是一条条街和更多废墟，有几栋在冒烟着火
- `ruins`：废墟楼 `[x, y, 半径]`，半径 2.5–9 米，里面立一栋炸塌的楼（挑放得下的最大一栋），不能建造。城市里用它代替 `woods`，放在两条路之间的街区中间，离路中心至少“半径 + 2”米。**靠前边（y 小）的只用小半径**（2.5–3），矮房子才不会挡住后面的路

小一点、弯多一点更好玩。例子（32 × 20，七道弯，一条河，三座山，四片树林）：

```json
"map": {
  "size": [-16, -10, 16, 10], "cell": 2,
  "roads": {"main": [[-24, 6], [-10, 6], [-10, -5], [-3, -5], [-3, 5], [4, 5], [4, -6], [10, -6], [10, 3], [14, 3]]},
  "river": [[-15, 16], [-16, 6], [-15, -2], [-16.5, -9], [-18, -16]],
  "hills": [[-6, 10, 4.5, 3.2], [7, -11, 4.5, 2.6], [0.5, 0, 2.2, 1.4], [15, -8, 4, 3]],
  "woods": [[8, 8.5, 3.2], [15, -5.5, 2.2], [-1, 9.5, 2.2], [-16, 9.5, 2.4]]
}
```

河要穿过路的**直的一段**，离拐角至少 4 米，不然桥会斜。地图小了，榴弹炮的近处死角（`minRange`）要改小到 2.5 左右，不然 `--quick` 会报“榴弹炮不值得买”。

直升机不走路，从路的起点**直线**飞到终点。

### 现成的路（直接抄）

| 形状 | `roads` |
|---|---|
| 蛇形（例子） | `{"main": [[-27, 7], [-13, 7], [-13, -7], [1, -7], [1, 8], [14, 8], [14, -3], [21, -3]]}` |
| 回字形 | `{"main": [[-27, -10], [18, -10], [18, 10], [-16, 10], [-16, 0], [6, 0]]}` |
| 上下两路夹击 | `{"north": [[-27, 9], [-4, 9], [-4, 1], [20, 1]], "south": [[-10, -17], [-10, -9], [10, -9], [10, 1], [20, 1]]}` |

两条路时，每个波次的组要写 `"road": "north"` 或 `"road": "south"`；不写就走第一条。

### 画面（2026-12-22 起）

以前整张图是悬在黑暗里的一块土，屏幕一大半是黑的，用户要求每一关都做得更漂亮，所以改成真正的大地。代码在 `kits/web/td/`：

| 文件 | 管什么 |
|---|---|
| `land.js`（`shapeLand(map, n, open)`） | 地形。`open` 时路和河延伸到远处，交叉处自动架桥；海岸关三面沉进海里，背后是大陆 |
| `beyond.js` | 外面的地面（和场地边缘逐点对齐，没有接缝）和远林。远林是开局给主题里的真树拍一张照，几千棵只要几次绘制 |
| `airs.js` | 四个时段的光：上午、金色斜阳、黄昏、月夜。夜里也要看得清路和敌人，不能是黑的 |
| `wildlife.js` | 成群的飞鸟；夜里草地上的萤火虫 |
| `../shooter/warfx.js` | 爆炸掀起的碎块、尘环、焦痕、余火（和俯视射击共用，塔防按 0.6 倍画） |

- 主题配色在 `factory/workers/td_env.py` 的 `THEMES[...]["paint"]["open"]`，**只在塔防里生效**，俯视射击共用这些主题但不读它：`first` 第一层地面、`earth` 第二层、`rock` 和 `rockSat` 崖壁的颜色和饱和度、`puff` 爆炸扬起的尘土颜色（雪地是白的，沙漠是黄的）、`frost` 树上积雪、`woods`（`count` 棵数、`tall` 米高、`thick` 0–1 越小越密、`tint` 颜色）。
- 海面用 `ocean.js`：波纹先扭弯再叠加，远处压平，不然从高处看是格子、从低处看是斑马纹。
- 改完画面先看图：每一关开局、打到一半、压低镜头各一张。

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
| `model` | 外形，见下面的外形表 | `soldier` | `jeep` | `tank` | `heli` |
| `hp` | 血 | 70 | 190 | 800 | 330 |
| `armor` | 护甲 | 0 | 3 | 45 | 4 |
| `speed` | 米/秒 | 1.9 | 4 | 1.5 | 2.6 |
| `bounty` | 打死给多少钱 | 6 | 14 | 45 | 30 |
| `leak` | 漏过去扣几条命 | 1 | 1 | 3 | 2 |
| `size` | 被打中的大小 | 0.3 | 0.9 | 1.3 | 1.2 |
| `air` | 会飞 | | | | `true` |
| `lane` | 靠左几米走 | 0 | 1 | −0.8 | 0 |
| `spread` | 左右散开几米 | 1.3 | 0.2 | 0.1 | 2.5 |

想要新敌人，选一个外形再改数值，例如"重型坦克"：`"model": "heavy_tank", "hp": 2000, "armor": 60, "speed": 1.1, "bounty": 100, "leak": 5`。

外形只能从这张表里选。数值决定强弱，外形只管样子：

| 外形 | 样子 | 像哪种敌人 |
|---|---|---|
| `soldier` | 步兵（端枪走路） | 步兵 |
| `jeep` | 悍马（带机枪） | 轻车 |
| `technical` | 武装皮卡 | 轻车 |
| `mrap` | 防地雷车 | 轻车 |
| `truck` | 军用卡车 | 轻车 |
| `apc` | 8 轮装甲车 | 轻车、装甲车 |
| `rocket_truck` | 火箭发射车 | 轻车 |
| `tank` | 主战坦克（艾布拉姆斯） | 坦克 |
| `heavy_tank` | 主战坦克（豹 2） | 坦克、重坦克 |
| `ifv` | 步兵战车（布拉德利） | 坦克、装甲车 |
| `aa_tank` | 自行高炮 | 坦克 |
| `heli` | 武装直升机（阿帕奇），要配 `"air": true` | 直升机 |
| `walker` | 机械蜘蛛（八条腿，红眼睛，走起来一颠一颠） | 老怪 |
| `hover` | 悬浮坦克（白灰装甲，浮在青色推进器上） | 老怪 |
| `siege` | 超重型攻城坦克（四条履带，双管炮） | 老怪 |
| `bomber` | 隐形轰炸机，要配 `"air": true` | 飞行老怪 |

一种敌人也可以轮流换几种外形，数值不变，游戏结果也不变：`"model": ["jeep", "mrap", "technical"]`。

真模型来自资产库（`/mnt/ai/apps/asset-library/military`），`gf web-build` 会自动转好放进游戏。机器上没有资产库时，游戏用方块模型代替，照样能玩。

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
| 1 | 学会建造 | 28 个步兵 |
| 2 | 加一种 | 60 个步兵 + 10 辆吉普 |
| 3 | 考验速度 | 35 辆吉普 |
| 4 | 第一辆坦克 | 70 个步兵 + **5** 辆坦克 |
| 5 | 第一次空袭 | 15 架直升机 + 60 个步兵 |
| 6–8 | 两种混着来，数量渐多 | |
| 9 | 预演决战 | `hp` 1.2–1.3 |
| 10 | 决战，所有敌人一起上 | `hp` 1.5–2.6 |

**一波只介绍一种新敌人。** 新敌人第一次出现时数量要少。

**队伍要长，节奏要慢**：一波几十到几百个敌人排成长队慢慢走，玩家有时间欣赏。所以单个敌人血少（步兵 22 左右、吉普 60、坦克 250）、赏金低（步兵 2、吉普 3、坦克 10）、速度慢（步兵 1.3、吉普 2.8、坦克 1.0）。最后一波 400 多个敌人没问题，门禁会测 400 个敌人同时在场的帧数。一局打下来 15–17 分钟正合适，`--quick` 报告里每局的 `seconds` 就是时长。

### 老怪（每波一个）

先在 `enemies` 里写老怪：普通敌人加一段 `"boss"`，再加 `"scale"` 让它画得大一点（0.5–3）。

```json
"walker": {"name": "Spider Walker", "model": "walker", "hp": 1800, "armor": 12, "speed": 0.7, "bounty": 70, "leak": 4, "size": 1.8, "scale": 1.3,
           "boss": {"regen": 0.006, "escort": {"enemy": "soldier", "every": 8, "count": 2}, "room": 4}}
```

- `regen`：每秒回血的比例，0–0.05。0.006 就是每秒回 0.6%
- `escort`：每 `every` 秒在身后放 `count` 个护卫（最多 6 个），护卫算进本波人数
- `room`：老怪前后留出几秒的路（0–12），别的敌人不会挤在它身边。没写就是 3

然后在波次里写 `"boss"`，名字或者带血量倍数的写法都行：`"boss": "walker"`、`"boss": {"enemy": "walker", "hp": 0.4}`。老怪在这一波的正中间出场，屏幕上方会出现它的大血条。

老怪的模型是用本机的 AI 生成的（先画概念图，再图生 3D），放在模型库的 `generated/td_bosses/`，旁边留着概念图。要再做一个新老怪：

```bash
gf gen2d --mode 3d_concept_prop --seed 23 "一句英文描述：什么东西、什么颜色、什么装备, seen from above three-quarter" 新老怪.png
gf gen3d --kind hero_prop 新老怪.png 新老怪.glb      # 几分钟，GPU0 要空闲
```

然后把 GLB 复制进 `generated/td_bosses/`，在 `factory/workers/td_units.py` 的 `CATALOGUE` 里照着 `walker` 加一行（`length` 是游戏里的长度；车头不朝 -y 就写 `turn`），在 `factory/pipelines/web_td.py` 的 `ENEMY_MODELS` 和 `kits/web/td/models.js` 的 `BOX` 里各加名字。每个概念图换两三个 `--seed`，挑最好看的。

经验：
- 前几波老怪的 `hp` 倍数写小（0.25–0.5），装甲低，机枪打得动
- 重装甲老怪（比如 `siege` 加 `"scale": 1.3`、`"armor": 60`）放到有反坦克导弹以后
- 飞行老怪要放在已经出现过直升机的波次以后，玩家才会去建防空炮
- 老怪赏金给得太多，好的玩家会越打越富、一条命都不丢。`--quick` 报 easy 时先把老怪的 `bounty` 减半

## 其他

```json
"title": "钢铁防线", "intro": "一两句话的任务说明。",
"lighting": "day", "money": 450, "lives": 20, "rest": 15,
"strike": {"name": "空袭", "cooldown": 45, "delay": 1.6, "radius": 4, "damage": 260}
```

`lighting`：`day` 白天、`dusk` 黄昏、`night` 夜晚、`battle` 从金色斜阳打到黄昏再打到夜里（随波次变化，推荐；斜阳的长影子最能显出地形起伏，路边的路灯天黑后会亮）。`rest`：两波之间休息几秒。`strike`：玩家的空袭，可以整段不写。

## 平衡：看 `--quick` 的报告

- `smart`：会打的机器人，打 3 局
- `novice`：乱造的新手，打 3 局
- `one`：只造一种炮塔，每种打 1 局
- `lives_after_each_wave`：每一波过后还剩几条命。**哪里掉得多，哪一波就难**
- `reach_each_wave`：每一波里走得最远的敌人到了路的百分之几。**只看命数会骗人**：敌人全死在入口也是“不掉命”，玩家会觉得太容易。前几波要 40–60%，中间几波 60–95%，最后一波 100%（有敌人冲到指挥部）

**目标：`smart` 赢 3 局、最后剩 5–18 条命；`novice` 死在后半场。**

**改波次用 `gf td-waves`，不要手改一个个数字**（它先把旧的存到 `game.json.bak`，改完列出每一波多少敌人）：

```bash
gf td-waves $P --waves 4-9 --hp 1.25            # 第 4–9 波每组的血 ×1.25
gf td-waves $P --waves 10 --hp 1.2 --boss 1.2   # 最后一波和它的老怪
gf td-waves $P --waves 1-9 --at-least 200       # 每波至少 200 个敌人，各组按原来的比例一起加
gf td-waves $P --level 2 --waves 9-10 --boss 0.8  # 第 2 关
gf td-waves $P --waves 3 --count 0.8 --every 1.2  # 少两成、排得更开
```

敌人数量加很多以后，钱也跟着多（每个敌人都给赏金），玩家能在入口堆满炮塔，敌人一出来就全死，**加血没用**。先砍赏金，再调血：

```bash
gf td-enemies $P --names soldier,jeep,tank,heli --bounty 0.5   # 普通敌人赏金减半（所有关通用，老怪不动）
gf td-enemies $P --names tank --hp 1.2 --speed 0.9               # 也能改血和速度
```

然后每次只改一两波，跑一次 `--quick`，同时看 `lives_after_each_wave` 和 `reach_each_wave`。钱的影响会连锁：前面一波稍难，后面几波会难很多，所以每次的倍数要小（×1.1–1.3）；改过头就用倒数改回去（×1.25 改回用 `--hp 0.8`）。

两条路的关：组拆成两路以后，每组的队伍变稀，机器人会觉得榴弹炮不值得买（报 `towers.gun is never worth buying`）。用 `--every 0.6` 让两路的队伍密一些。

| 报告里写 | 怎么改 |
|---|---|
| `too hard` | 看 `lives_after_each_wave` 是哪一波；把那一波的 `count` 减两成，或它前一波的 `bonus` 加 50 |
| `too easy early: in wave …` | 那几波 `gf td-waves $P --waves N --hp 1.2`；还不行就先 `gf td-enemies --bounty 0.7` |
| `easy: a good player loses no life` | `gf td-waves $P --waves 10 --hp 1.05`，**每次只乘 1.05**，直到开始掉命。一次加太多会从不掉命直接变成全输 |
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

### 城市的废墟楼

`city` 主题的楼房来自 `/mnt/ai/apps/asset-library/generated/td_ruins/` 里用图片生成的模型（公寓、商店、办公楼框架、仓库、教堂、加油站、排屋、旅馆）。那里一个都没有时，自动改用方块拼出来的楼。废墟本来就歪歪扭扭，又是从上往下看，所以这里**可以用图生 3D**（指南 03 不许的是能走近看的完整楼房）。

加新楼（GPU0 空闲时做）：

```bash
echo "bank|bombed bank building with broken stone columns, rubble on the steps, war-torn modern city" > 新楼.txt
gf concepts 新楼.txt 新楼图 --prefix "isolated single building ruin game asset, three-quarter view from above, whole building in frame, realistic, plain light grey background,"
# 看 新楼图/sheet.png 挑一张：底下有瓦砾、没有细高尖顶、背景是浅灰（不是深灰）
gf gen3d --kind hero_prop 新楼图/bank_11.png /mnt/ai/apps/asset-library/generated/td_ruins/bank.glb   # 约 10 分钟
gf look /mnt/ai/apps/asset-library/generated/td_ruins/bank.glb bank_look.png                      # 整栋都在、有贴图
```

然后在 `factory/workers/td_ruins.py` 的 `GENERATED` 里加一行 `{"name": "bank", "w": 10.0, "tris": 15000}`（`w` 是最宽一边的米数，6–12），再 `gf web-build`。楼房会立在 `ruins` 圆圈里，以及场地两边和后面空着的地方；每个地方挑放得下、用得最少的一栋。

## 多关卡 `levels`

第 1 关就是 game.json 本身。往后的每一关写在 `levels` 里，**只写和第 1 关不同的东西**；炮塔、敌人、空袭、音效所有关通用：

```json
"levels": [
  {
    "title": "Old Town",
    "intro": "Two columns are coming: down the west street and through the north gate.",
    "lighting": "dusk", "money": 520,
    "map": {"theme": "city", "size": [-19, -12, 19, 12], "cell": 2,
            "roads": {"west": [[-29, -4], [-13, -4], [-13, 5], [-4, 5], [-4, -3], [6, -3], [6, 6], [17, 6]],
                      "north": [[1, 21], [1, 10], [-4, 10], [-4, -3], [6, -3], [6, 6], [17, 6]]},
            "river": [[12.5, 22], [11.5, 9], [12.5, -3], [11, -19]],
            "ruins": [[-8.5, 0.5, 3.2], [1, 5.5, 4.2], [-16, 10, 3.4], [-8, -9.5, 2.6], [16.5, -1, 2.8]]},
    "waves": [ ... ]
  }
]
```

- 一关里能改的只有：`title`、`intro`、`lighting`、`money`、`lives`、`rest`、`map`、`waves`。`map` 和 `waves` 要整段写全
- 玩家打赢一关，下一关才解锁；开始画面有每一关的按钮，浏览器会记住打到了哪一关。地址后面加 `?level=2` 直接进第 2 关（解锁后才有效）
- 每关换一个 `theme` 和 `lighting`，看起来才像新地方
- 两条路的关：每个 `group` 用 `"road": "west"` 指定走哪条路。把第 1 关的每组拆成两组，各 55% 的数量、间隔 ×1.6，北门那组晚 3 秒出发
- 门禁每一关都检查：报错前面写着 `level 2 (Old Town): `，就是第 2 关的问题；`--quick` 报告里 `later_levels` 是后面各关的机器人战绩；截图 `level_2.png` 是第 2 关
- 后面的关最后两波常常太难：先把那两波老怪的 `hp` 乘 0.7–0.8，再把各组 `hp` 乘 0.85

## 看截图检查

门禁的截图之外，想看哪一关、哪一波、哪个地方，用 `gf web-shot`（先 `gf web-build`）：

```bash
gf web-shot $P shot.png --level 2 --wave 3            # 第 2 关第 3 波，整个战场
gf web-shot $P boss.png --wave 6 --boss --near 16     # 对准第 6 波的老怪拉近看
gf web-shot $P post.png --at 17,6 --near 20            # 对准某个点（米）
gf web-shot $P spider.png --unit walker --near 10 --frames 4   # 只放一只大蜘蛛在路上走（不会死、没有波次），连拍 4 张（间隔 0.2 秒）拼成一张：看腿有没有动、关节有没有裂开
gf web-shot $P side.png --level 2 --turn 120            # 先把视角转 120 度（游戏里按住右键拖动；R 复位）
gf web-shot $P end.png --wave 3 --end perfect         # 第 3 波直接按“一条命没掉”结束：end.png 是烟花，end_screen.png 是结算画面（也可 --end win / lose）
```

1. 整条路和指挥部都在画面里，没有被工具栏挡住
2. 路边有地方放炮塔，不是全被路占满
3. `late.png` 里能看到激烈的战斗，又能分清敌人和炮塔
4. 每个 `level_N.png`：新的场景真的换了（城市里有楼房、柏油路），废墟楼没有挡住路

## 换音效

不用写，已经配好。想换：`"sounds": {"mg": "名字"}`，名字在 `/mnt/ai/apps/asset-library/ready/sounds/combat`。键：`mg cannon missile flak boom build wave boss leak deny ambience far rifles engine rotor fire jet debris`。

`wave`（每波开始）、`boss`（老怪出场）、`leak`（敌人到终点）是从录音库里剪的，清单在 `kits/web/td/sfx_recorded.json`。新机器上先跑一次：

```bash
gf sfx-set kits/web/td/sfx_recorded.json /mnt/ai/apps/asset-library/ready/sounds/combat
```

这三个提示音一局要听几十次，**要低沉、短、不刺耳**，别用警报喇叭和尖锐的蜂鸣。

## 完美胜利

一条命没掉打赢一关，叫“完美胜利”：指挥部上空放金色烟花、响奖励音效，结算画面标题变金色（Perfect defence ★），关卡按钮上记一颗金星（浏览器记得），**下一关开局多 20% 的钱**（`kits/web/td/levels.js` 的 `PERFECT_BONUS`）。机器人检查不拿这笔钱，所以平衡按没有奖励来算。看效果：`gf web-shot $P end.png --end perfect`。

## 会走路的大蜘蛛

`walker` 老怪的 8 条腿是 `gf web-build` 时在 Blender 里自动切开的（`factory/workers/td_units.py` 里 walker 的 `spider: {"legs": 8, "cut": 0.34}`：身体两侧宽度超过 34% 的面算腿，按绕身体的角度分成 8 条）。游戏里两组腿交替迈步：每条腿绕髋部前后摆 15°，往前摆时抬起 12°（`kits/web/td/realunits.js` 的 `SWING`、`GAIT`）。

换一个蜘蛛模型后，先 `gf look` 看腿是不是从身体两侧伸出来；再 `gf web-shot $P s.png --unit walker --frames 4` 看走路。腿切得不对（一条腿分成两块、身体的边被切进腿里），就调 `cut`：身体宽就调大，腿长在身体下面就调小。
