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
  {"type": "yard", "length": 44, "fight": {"tank": 1, "trooper": 2}, "cars": 3, "supply": true}]}
```

**`size`**：地图范围，单位米。
- 写法是 `[西, 南, 东, 北]`，宽 40–180 米；一条街高 16–44 米，弯曲路线（下面的 `rows`）高到 150 米。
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
| `square` | 路到这里就断了，整片铺石；浅进深的房子围着广场，中间有纪念碑，四个种着树的花坛，几辆被打坏、歪着的车 | 大场面 |
| `yard` | 一侧是带围墙的仓库院子（临街大门、后门、仓库、油罐），另一侧是房子 | 坦克战、最后一场 |

**有名堂的地方**（`level/places.js`，画面在 `placesview.js`）：每种都有一眼认得出的地标和自己的一套掩体，写法和上面的类型一样。

| 类型 | 生成什么 | 掩体 | 适合 |
|---|---|---|---|
| `park` | 草坪、十字小路、中间一座石喷泉、大树 | 一排排断开的树篱 | 宽敞的绕行战，长度 40 以上 |
| `market` | 方石广场上一排排带条纹遮阳篷的摊子 | 摊子、货箱 | 近身混战，长度 36 以上 |
| `church` | 教堂（钟楼、长椅、红地毯、祭坛），对街是围墙里的墓园 | 长椅、墓碑 | 屋里屋外都能打，长度 40 以上 |
| `camp` | 帐篷、卡车、悍马、哨塔、沙袋、路中间错开的路障 | 沙袋、弹药箱、帐篷和车（整个挡住） | 敌人的大本营，长度 50 以上 |
| `bridge` | 一条河从南到北切开地图，主街走石桥，上边还有一座木头小桥 | 桥栏杆、桥上的路障、河岸矮墙 | 守桥战，长度 44 以上；**一张图只能有一条河** |

- 新掩体种类：`hedge`、`grave`、`pew`、`stall` 是矮掩体；`solid` 是整个挡住的东西（上面盖着 `map.town.models` 里的帐篷、卡车、钟楼）；`bank` 是河岸，只拦脚不拦子弹。
- 加新的地方：在 `PLACES` 里写一个函数，掩体尽量南北向摆（玩家从西边来），两件之间留 `GAP`（2.4 米），再把名字和敌人数加进 `kits/web/tests/places.test.js`：它会拿 10 个种子各生成一张图，全部要过 `level-check` 的规则。

**每段可以写的键**：
- `fight`：这段的敌人，格式是 `{"单位名": 数量}`，单位名来自 game.json 的 `units`。
  - 载具（有 `vehicle` 的单位，比如坦克）放在路上。
  - 步兵放在**朝西的掩体后面**：墙在他和玩家来的方向之间。
  - 程序会自动让一个敌人巡逻，让一个敌人朝别处看，给玩家摸过去的机会。
- `rooms`：再加几个敌人守在屋里，例如 `"rooms": 2`。每人一栋房子，在这段的后三分之二，站在朝街的墙或窗后面；兵种用 `roomUnit`，默认 trooper。玩家得进屋清。
- `later`：开打以后从后巷来的增援，例如 `{"count": 2, "after": 18, "unit": "trooper"}`。
- `pickup`：在这段的入口放一个武器箱，值是武器名。
- `damage`：0–1，房子破损的比例，默认 0.3–0.5。
- `cars`：这段停几辆车。车是矮掩体，门禁说太难时先加车。
- `supply`：写 `true` 就在这段中间再放一个补给箱。坦克战和人多的仗用。
- `name`：交战的名字，显示在屏幕上方。默认用类型名。
- `street`：主街的南北位置，单位米。不写就随机。

**排法的规矩**：
- **两段交战之间隔一段 `street`**，否则一段的枪声会把另一段的敌人引来。检查要求两段的敌人相距 20 米以上。
- 每段交战前面会自动放一个补给箱。

## 弯曲路线：几条街来回折（`rows`）

一条直街的地图到处都是通路，几分钟就走完。同样大小的地图，把 `zones` 换成 `rows`，就变成一条来回折的必经路线，一路上是一场接一场的小仗：

```json
{"seed": 3, "size": [-80, -56, 80, 56],
 "rows": [
  [{"type": "street", "length": 16}, {"type": "checkpoint", "length": 34, "fight": {"trooper": 4}, "pickup": "shotgun"}, {"type": "street", "length": 16}, {"type": "street", "length": 28, "fight": {"trooper": 3}, "name": "Ambush"}],
  [{"type": "street", "length": 14, "supply": true}, {"type": "street", "length": 26, "fight": {"trooper": 3}, "name": "Crossroads"}, {"type": "street", "length": 16, "pickup": "sniper"}, {"type": "square", "length": 44, "fight": {"trooper": 4, "heavy": 1}, "later": {"count": 2}}],
  [{"type": "street", "length": 16, "pickup": "launcher", "supply": true}, {"type": "street", "length": 26, "fight": {"trooper": 2}, "name": "Barricade"}, {"type": "street", "length": 14, "supply": true}, {"type": "square", "length": 44, "fight": {"tank": 1, "trooper": 2}, "name": "Market", "supply": true}]]}
```

- 每一行（`rows` 里的一项）就是一条街，写法和 `zones` 完全一样（类型、`fight`、`pickup`……）。
- 第 1 行在最南边，从西往东；第 2 行在它北边，从东往西；第 3 行再从西往东。玩家从左下角出发，出口在最后一行的尽头。
- 两行之间是一排关死的平房（8 米宽，两边是高墙），只有一头留着 9 米宽的拐弯街口。所以只能沿着整条蛇形路线走。
- 每行的后巷在横街口用铁丝网封住一边：后巷还能用来绕到敌人侧面，但不能绕过整段路。
- 地图高度：每行至少 32 米，加上行间 8 米。3 行用 112 米高（`size` 高可到 150 米），宽 140–180 米。
- 每行里两场仗之间也要隔一段 `street`；相邻两行的仗程序会隔开（行间那排房子），`gf level-seeds` 换种子应该全部通过。
- 敌人默认朝着这一行玩家进来的方向看。
- 一条路线连打六场，血会一路掉：每行开头放一个 `"supply": true`，最后一场前再放一个。
- 最后一场有坦克，用 `square` 不用 `yard`：一行里的 yard 是一条 40 米的光秃走廊，坦克从头打到尾；广场有树、纪念碑可以躲。
- 例子（Old Town 弯曲版，`ashfall-campaign` 第 3 关，布局在 `ashfall-campaign/levels/3_old_town.json`）：22 个敌人、六场仗，电脑玩家赢一局约 10 分钟，是一条直街版本的两倍长。
- 例子 2（Night Quarter，`ashfall-campaign` 第 4 关，夜里，布局在 `levels/4_night_quarter.json`）：168×116 米、三行、六场仗、每场带 1–2 个屋里的兵（`rooms`）。
  第一版 30 个敌人 bot 只赢 1/8（第一场就死在 4 个兵加 Depot 赶来帮忙的人手里），
  减到 Rail Crossing 2+1、Tram Stop 2+重机枪+1、Power Station 坦克+2 后赢 3/8。帮忙（指南 18）让相邻两场仗连在一起，敌人数要比没有帮忙时少一点。
- 代码：`kits/web/shooter/level/route.js`（每行用一条街的生成器在自己的坐标里做，往西走的行左右镜像）。

## 房子：建筑合同（以后换真模型照这个做）

房子按下面的尺寸画（见下一节“房子的样子”）。以后加的建筑构件也必须符合这些尺寸，地图才不用重做：

- **轮廓**：长方形，单位米。临街的一面贴着人行道边缘。相邻两栋房子之间留 0.7 米（墙不重叠）。
- **墙**：厚 0.55 米，画到 2.8 米高，在一层的高度切开，这样从上往下能看进房间。墙顶的切面露出砖。真模型可以做成 1–2 层（`storeys`），但游戏只显示切开的一层。
- **门洞**：宽 2 米。这是游戏要求的宽度：人体宽 0.9 米，加上两边墙的厚度。临街一面一个门，背面一个门。进深 8 米以上的房子，中间有一道隔墙，也开一个门。
- **窗**：宽 1.2–2 米，窗下是窗台 `sill`。窗台高 1.05 米，站着能隔窗开枪，蹲下就能躲。
- **破损** `state`：
  - `whole`：完好；
  - `breached`：一面墙被炸开 2–3 米的口子；
  - `ruin`：墙只剩齐膝高（`ruin`），只留一个墙角是完整的。
- **形状不一样**：
  - 大约三成的房子往后退 1.8–3 米，前面是院子（`map.town.gardens`），临街一道齐腰的院墙（`fence`），院门 2.2 米宽，正对房子的前门，两边也有院墙。
  - 房子后面地方够的话，一半会加一个厢房（`kind: "wing"`，4.2–5.5 米宽、3–4.5 米深），成 L 形。厢房贴着正房的那面没有墙，背面有自己的门，两侧不开窗。
  - 两层楼（`storeys: 2`）：完好的房子一半是两层，被炸过的四成是两层。楼上的墙一段在、一段塌，露出楼板的断口；临街的楼上窗大约一半带阳台。楼上只是画出来的：子弹和走路都只看一层（2.8 米）。
- **炸开的口子**只开在外面是空地的墙上：不开在挨着邻居的那面（中间只有 0.7 米），不开在接厢房的那面。
- 每栋房子都写在 `map.town.buildings` 里：`foot` 是轮廓，`front` 是临街的一面（`n` 或 `s`），`doors` 是门的位置，`storeys` 是层数，`kind` 是 `wing`（厢房）、`warehouse`（仓库）或者没有。

**掩体种类**（map.cover 每段的第 5 个值）：

| 值 | 是什么 |
|---|---|
| `wall`、`high` | 挡住一切 |
| `sill`、`ruin`、`car`、`sandbag`、`planter`、`rubble`、`crate`、`low`、`fence` | 只挡 1.05 米以下的子弹 |
| `wire` | 铁丝网：挡人走路，不挡子弹，也不算掩体 |

## 房子的样子：扫描材质 + Blender 构件

不用图生 3D 做房子：生成的楼是一整块外壳，墙厚、门宽对不上，没有内墙，墙也没法切开。做法是：

- **墙**由浏览器按上面的尺寸画（`kits/web/shooter/townkit.js`），贴 Poly Haven 的扫描材质（CC0）：外面是灰色抹灰，抹灰掉了的地方露出旧砖。掉得多的地方：炸开的口子周围、废墟、墙的切面（切面全是砖）、墙脚（返潮）。每栋房子的抹灰随机刷一种褪色的漆。炸开的口子两边，墙顶是参差不齐地塌下来的；废墟墙顶也是参差的。
- **窗、百叶窗、门框**是 Blender 做的模型（`factory/workers/townkit_blender.py`），有倒角，放进墙洞里：窗有混凝土窗台、木窗框、碎了一部分的玻璃；完好房子的临街窗一半左右有打开的百叶窗；门有混凝土门套、台阶、钢门框。窗洞和门洞上面补上墙（2.13 米到 2.8 米）。
- 外墙脚有一圈混凝土勒脚，屋里是灰色石砖地面。
- **颜色是冷色调**：抹灰用灰色的 `plaster_grey_04`，每栋房子从冷白、浅灰、蓝灰、绿灰里挑一种漆（`townkit.js` 的 `PAINTS`）；露出来的砖压暗、去掉一半饱和度。要改颜色就改 `PAINTS`，不要用暖黄、米色（用户不喜欢木头色的墙）。
- 一栋房子切开时，窗框、门套和门洞上面的墙整个沉到地下，不会被压扁挡在门口；楼上那一层整层不见。`townview.js` 的 `cutaway(材质, 模式)` 有三种模式：`squash`（墙压到 1 米，切口画成深色，像平面图上的墙）、`hide`（沉下去）、`upper`（楼上）。每个顶点带一个 `cut` 属性（属于第几栋楼、地面高度），切多少从一张小纹理读（`setCuts`），所以一栋楼总是整栋一起动。
- 院墙是抹灰矮墙加混凝土压顶，一半上面有铁栏杆（栏杆不挡子弹）。
- 材质和构件在 `gf web-build` 时自动生成，放在项目的 `public/assets/town/`（`factory/workers/town_kit.py`；配方没变就不重做）。换材质：改 `town_kit.py` 的 `SURFACES`（Poly Haven 的 id，用 `gf polyhaven search textures 关键词` 找）。
- 加新构件：在 `townkit_blender.py` 里写一个函数，零件用 `box()`，材质槽只用 `paint`、`wood`、`glass`、`concrete`、`metal`，最后 `finish("名字", parts)`。原点在洞口中心的地面上，宽度沿 +X，外面朝 -Y。然后在 `townkit.js` 的 `houseParts` 里放进去。改完先 `gf look public/assets/town/kit.glb 输出.png` 看一眼。

## 摆放规则：每样东西都有理由

`gf level-make` 生成房子以后，按下面的规则摆道具（`kits/web/shooter/level/dress.js`）。每件道具都在 `map.town.props` 里，`why` 写着它为什么在那儿。

| 道具 | 放在哪 | 理由（`why`） |
|---|---|---|
| 瓦砾堆 `rubble`（矮掩体） | 炸开的墙洞**外面的一侧**，不堵洞口 | fell out of the breach |
| 瓦砾堆 | 废墟房子里面，两堆 | the roof and floors fell in |
| 瓦砾堆 | 空地块的两边，中间留一条通后巷的路 | a house came down here |
| 碎块 `debris`（不挡） | 以上三处的周围 | 同上 |
| 电线杆 `pole` 和电线 | 北边人行道，每 26 米一根（广场没有） | power line along the street |
| 路灯 `lamp` | 南边人行道，每 18 米一根，破损重的街区有的倒在地上 | street lighting |
| 弹坑 `crater`、焦痕 `scorch` | 每辆被打坏的车下面；广场两个；破损重的街上几个 | the car was hit / shelling |
| 铁丝网 `wire` | 每个沙袋机枪位**前面**（西边，敌人来的方向）3 米 | wire in front of the gun pit |
| 弹药箱 `crate` | 每个沙袋机枪位**后面** | ammunition for the gun pit |
| 货箱 `crate` | 仓库门的**两边**，不堵门 | stores by the warehouse door |
| 油桶 `barrel` | 油罐旁边 | fuel drums by the tanks |
| 树 `tree` | 广场的花坛里 | a tree in the planter |

**所有道具都要遵守**：
- 离门洞中心 1.6 米以内不放东西；
- 横街上不放东西；
- 出了地图的不要。
- 两样东西之间的缝要么能过人（≥ 1.45 米：身体 0.9 + 墙厚 0.55），要么合上（< 0.05 米）。
  窄缝最坏：寻路以为能过，人卡在里面不动（Night Quarter 种子 2 的 bot 就卡死过）。
  铁丝网两头会接着往前拉，碰到墙就连上；连上的那堵墙和它拐角上的邻居不算缝。
- 圆的东西也一样：院子里两个油罐挨着放，不留 0.6 米的缝（Night Quarter 种子 4 的 bot 卡在两个油罐中间）。

`gf level-check` 会再查一遍：门口有挡路的东西就报错。

### 走不通的路要看得出走不通

街道、后巷、横街、拐弯的街、广场，凡是**一头伸到地图边上**（玩家走不过去）的，`gf level-make` 都在离边 0.8 米处横着摆一道路障（`kits/web/shooter/level/edges.js`）：宽路先放一辆报废车，其余用沙袋、瓦砾、铁丝网接满，至少挡住路宽的四分之三。`why` 是 `the road is closed here: the map ends`。

- 只管"伸进边里"的路：沿着地图边走的路（比如贴着东边的拐弯街）不挡，只挡它的头。
- **出口那头不挡**（离出口 14 米内的口子留空），那是玩家离开的路。
- 不会压在玩家、队友、敌人的出生点上；出口和补给照样走得到（有测试）。
- 行与行之间的封闭街区两边是高墙、里面是关着门的房子，本来就看得出走不通；后巷被铁丝网截断的地方也一样，不另加路障。

**加新规则**：在 `dress.js` 里写一个函数，从城里已有的东西（门、破口、车、机枪位、仓库）推出位置，用 `k.solid(...)`（挡路的）或 `k.put(...)`（不挡的）放下，`why` 写清楚理由，然后在 `dressTown` 里调用。不要在随便的空地上撒东西。

## 镜头和外围

- **房子整栋切开**（`cutplan.js` 决定，0.1 秒切开，原因消失后再等 0.6 秒才合上，沿着墙走不会闪）：
  - 玩家走进的房子：墙切到 1 米、楼上不显示，就是室内视角，所有房间一眼看清；
  - 挡住玩家的房子（镜头到玩家脚、胸、头的连线穿过它）；
  - 24 米内有敌人在里面、或挡住这个敌人的房子；
  - 离玩家 12 米内的房子：楼上不显示。
  - 单独的高墙（`high`）也按同样的规则切。
- **看得见、打得到的地方是亮的**（`fog.js`、`sight.js`）：从玩家枪口的高度（在掩体后蹲着就按探身开枪的高度）往四周打 360 条线，和子弹用同一个判断（`map.js` 的 `blockedAt`）；线到不了的地方变暗变灰。站着时矮掩体挡不住，后面是亮的。
- **敌人脚下的圈**：枪的射程内，红圈 = 现在开枪打得到他，灰圈 = 中间有墙（`sim.canHit`）。
- **地图外面还是城**：顶上的后巷外面和东西两头，各有一排关着门、盖着屋顶的房子（`map.town.backdrop`，进不去，也不挡子弹），街道和横街的位置留着空。镜头那一边（南边）不放。
- 写了 `flat: true` 的地图（生成的地图都有），外围也是平地，不起悬崖。
- **地面铺装**：街道是沥青，人行道是 0.6 米地砖、比路面高 14 厘米（路缘），广场是 0.9 米地砖，屋里是木地板，后巷和院子是碎石。纹理是 `townview.js` 的 `paving()` 着色器按世界坐标画的，不用贴图。铺装不要套 `weathered()`：那个着色器把物体自身的 y 当离地高度，合并后的平板会被整片涂成泥色。
- 广场纪念碑画成分层底座加一根柱子（`rounds` 里 kind 为 `monument` 的那项）。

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
| `kits/web/shooter/level/dress.js` | 摆放规则 |
| `kits/web/shooter/level/edges.js` | 伸出地图的路口摆路障（出口那头除外） |
| `kits/web/shooter/level/sizes.js` | 街宽、巷宽等尺寸 |
| `kits/web/shooter/level/fights.js` | 敌人、出生点、补给 |
| `kits/web/shooter/level/score.js` | 检查和阈值（`RULES`） |
| `kits/web/shooter/level/plan.js` | 俯视图 |
| `kits/web/shooter/townview.js` | 街道、铺装、车、道具、远景（同一种外观的合并成一个网格）；墙切开的着色器 `cutaway` |
| `kits/web/shooter/cutplan.js` | 哪栋房子切开、切多少 |
| `kits/web/shooter/level/route.js` | 弯曲路线：几行街上下叠起来、来回折，行间关死，拐弯处留口 |
| `kits/web/shooter/props.js` | 精细道具模型（`assets/props`，表在 `kits/web/specs/shooter_props.json`）套在掩体和道具上；没有模型的种类照旧画简单形状（见 18） |
| `kits/web/shooter/sight.js`、`fog.js` | 玩家看得见、打得到的范围，和画面上的明暗 |
| `kits/web/shooter/townkit.js` | 房子：扫描材质的墙、塌下来的墙顶、放 Blender 构件 |
| `factory/workers/town_kit.py`、`townkit_blender.py` | 下载材质、生成构件（`gf web-build` 调用） |
| `kits/web/shooter/map.js` | `KINDS` 和 `TALL` 是掩体种类。改了这里，要同步改 `factory/pipelines/web_shooter.py` 的 `COVER_KINDS`（有测试盯着） |

- 测试：`kits/web/tests/level.test.js`、`kits/web/tests/edges.test.js`、`kits/web/tests/townkit.test.js`、`tests/test_town_kit.py`。
- 改了生成器以后，跑 `gf level-seeds $P`（seed 1–20 全试一遍，不改 game.json），必须全部通过。只试一个 seed 不算数。
- 写关卡的人也可以用它：挑一个通过的 seed 写进 level.json。
- 寻路格子：一个格子里只要有一处站得下人，就算能走，这样 2 米的门洞不会被漏掉。
- 寻路格子只查附近 4 米内的墙（`map.js` 的 `buckets`），所以 180 米的大图也只要零点几秒。
- 地图写了 `flat: true` 时，场内地面是平的（`td/land.js`）。

## 码头（`"theme": "port"`）：集装箱堆场

`level.json` 里写 `"theme": "port"`，`zones` 换成码头的区段，生成的就是一个白天的集装箱码头，不是房子和废墟（`kits/web/shooter/level/port.js`）：

```json
{"theme": "port", "seed": 5, "size": [-90, -28, 90, 28],
 "zones": [
  {"type": "gate", "length": 26},
  {"type": "stacks", "length": 40, "fight": {"trooper": 3}, "pickup": "shotgun"},
  {"type": "apron", "length": 44, "fight": {"trooper": 4}, "supply": true},
  {"type": "stacks", "length": 30},
  {"type": "yard", "length": 44, "fight": {"tank": 1, "trooper": 2}}]}
```

- 北边是码头岸线（地图的上边），外面是海和货轮（只是画出来的）；沿岸留 3 米通道，敌人援兵从这里来。
- 中间一条 10 米宽的运输道，从西通到东，出口在东头。
- 南边是集装箱堆场。集装箱 2.5 米宽，长 6 米或 12 米，一到三层高，每个都是一圈高掩体（`container`，挡人也挡子弹）。
- 区段类型：
  - `gate`：入口，南边几排矮堆，路上一道路障弯道；
  - `stacks`：集装箱迷宫，路两边都是；
  - `apron`：岸边有龙门吊，吊下零散放着几个集装箱；
  - `yard`：空场，停着卡车，零散几个集装箱，适合放坦克。
- 集装箱成排摆：一排是 2–4 个首尾相接，中间留 2.5–4 米的通道；两排背靠背，排与排之间是 3.2–4.2 米的过道。**每块堆场随机顺着路摆或横着路摆**，换一个 `seed`，七成以上的集装箱位置都不一样（有测试）。
- 有交战的区段，路上半边放竖着的木箱、路障或卡车，敌人能从西边躲在后面；另半边总是空的。
- 两个集装箱之间要么贴死，要么至少 1.45 米（人能过），和房子的规则一样。
- 画面（`kits/web/shooter/portview.js`）：集装箱按 `tint` 上色（贴图去色后乘每个的颜色，一种模型八种颜色），一到三层叠起来；岸线外是海、海堤和靠岸的货轮，`apron` 区段有岸边龙门吊，岸边一排高杆灯。
- 高的东西（叠起的集装箱、吊车）会挡住玩家：从镜头到玩家这条线周围 3.2 米、比玩家脚高 1.3 米以上的部分不画，玩家总看得见自己（`seeThrough`）。
- 岸线以外（`dryLand`）：主题自带的地面、树、石头在岸边截断；主题的海面保留，但水深改成 12 米，否则浅水会画成沙滩。离镜头 16 米以内的东西不画（吊车顶会糊满屏幕）。
- 货轮模型是半边船壳：长 18 米沿模型的 z 轴，只有 -x 一面有板，没有甲板。所以要转 90 度让船壳朝岸，甲板和甲板上的集装箱另外画。
- 模型来自资产库的 `lib:props/port_*`（Container Yard Environment Set，虚幻包，只限自己玩），写在 `kits/web/specs/port_props.json`。只有地图里有码头的游戏才打包这些模型。

## 往合集里加一关

把 `level.json` 的内容加上 `title`、`intro`、`lighting`，存成 `项目/levels/N_名字.json`，然后：

```bash
node tools/campaign_levels.mjs /mnt/ai/game-factory-data/projects/ashfall-campaign 6 7   # 生成并写进 game.json 的第 6、7 关
gf web-check /mnt/ai/game-factory-data/projects/ashfall-campaign
```

`ashfall-campaign` 第 6 关 River Town（集市 → 石桥 → 教堂，白天）、第 7 关 The Garrison（公园 → 军营 → 车场坦克，黄昏）就是这么加的。

## 据点（`"theme": "works"`）：迂回的室内和平台地图（2026-12-23）

用户要求"迂回曲折的路线，同样大小的地图可以玩更久，路线要巧妙"。街道地图是一条线走到底；据点是**手画的平面图**，路线会折返、隔着深坑对射、回到老地方时门已经开了。Ashfall 第 10 到 19 关就是这样做的，走完一趟是起点到终点直线距离的 2.5 到 10 倍。

```bash
# 1. 在 tools/ashfall/plans.mjs 里画图（只写坐标），一关一个"路线把戏"（trick）
node tools/ashfall/check_plans.mjs 输出目录 [关号]    # 程序自己走一遍：每道门都按顺序打得开吗？要走多少米？并画出 SVG，要看
# 2. 写进游戏（人物、武器、老怪数值在 machines.mjs，过场在 scenes.mjs）
python tools/ashfall_variety.py 工程 && node tools/ashfall/works.mjs 工程 [关号]
node tools/ashfall_bots.mjs 工程 8 10 11             # 8 局胜率；出现 stuck 就是有人打不到或路不通，必须修
gf web-build 工程 && GF_LEVELS=10,11 gf web-check 工程 --no-build   # 只查这几关
```

| 键 | 写什么 |
|---|---|
| `size` `start` `exit` `look` | 米；整数坐标。`look` 选一种样貌（`kits/web/shooter/looks.js`：canyon drain foundry cryo array metro garden reactor deck crown） |
| `rooms` | `{id: {at: [x0,y0,x1,y1], name, fight: {兵种: 个数}, from: [从哪进来], cover: 1 或 0, dense, flow: "x"/"y", supply, pickup, bossAt, later, hold: 要守住的秒数, trigger: "key:东西"（碰了才冒出来）}}`。不写 `fight` 就只是有掩体的过道 |
| `halls` `pits` `wells` `blocks` | 过道；看得过去走不过去的深坑；房间里的坑；房间里留的一块石头或机器 |
| `gates` | `{id, at, open}`，`open` 写 `clear:房间`、`switch:开关`、`key:钥匙`，用 `&` 连接；`time:关几秒/开几秒/错开几秒` 是自动门 |
| `switches` `keys` | `{id, at, name, needs: "clear:房间"}`；开关可带 `ambush` |
| `pits` 写成 `{at, drain: "switch:x"}` | 扳了阀门水就退，水道变成路 |
| `lasers` `pads` `belts` | 定时激光栅；`{ends: [[x,y],[x,y]], needs}` 传送台，带着全队走；传送带 |

画图时的规矩：

- **先想好把戏再画房间**：折返四层、排水、枢纽三翼、向内的螺旋、三层反向的环、只能看不能去的小岛。每关只用一两样，不要全堆上。
- 房间清完才开下一道门，但**深坑两边要互相看得见**：玩家先隔着坑看到后面要去的地方。
- 起点到第一间房之间要有掩体；一条直走廊没有掩体，开局 30 秒就会死。
- 走廊和房间的边如果贴着另一间房，就等于开了一扇没画的门。`check_plans` 会报 "can be entered before"。
- 两块掩体之间要么走得过，要么完全堵死（代码里的 `PINCH`），半宽的缝会把人卡住。
- 老怪只在玩家进厅后才醒，玩家退出去他就回到厅中央：不许堵门。
- 每清一间房自动存一个检查点（`checkpoint.js`），阵亡后从那里继续。电脑玩家不用检查点，所以这些关 `min_wins` 写 2。
