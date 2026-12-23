# 俯视小队射击（现代偏科幻战争）

玩家带一名队友沿一条街往前推进：躲在掩体后对枪，用激光瞄准线瞄准，扔手雷，最后用火箭筒打坦克，走到撤离点获胜。画面和塔防用同一套战场（地面、废墟、光照、烟火）。

例子：`kits/web/specs/shooter.json`（三段交战：检查站、广场、坦克）。

## 流程（照着做，别跳步）

```bash
P=/mnt/ai/game-factory-data/projects/我的关卡
gf web-new $P --kind shooter     # 1. 得到一份能玩的例子
# 2. 改 $P/game.json，一次只改一样：先 map（街道、废墟、掩体），再 fights，最后 units 和 weapons
gf web-check $P --quick          # 3. 电脑玩家玩 16 局，约半分钟。有 problems 就改，回到 2
gf web-check $P                  # 4. 完整门禁，约 10 分钟。"ok": true 才算完成
# 5. 看 $P/shots/ 里的 firing、grenade_aim、fight_1、fight_2…… 每张都要看
```

自己玩：`gf web-serve $P`，别的电脑上玩加 `--lan`。

## 几关连成一个游戏 `levels`

每一关先单独做成一个项目，各自 `gf web-check` 通过，再合并：

```bash
gf web-join $P/合集 $P/第一关 $P/第二关     # 第一个是第 1 关，后面依次是第 2、3 关……
# 改 $P/合集/game.json 里 levels[i].intro：每关开场那段话
gf web-check $P/合集                         # 每一关都检查一遍，问题前面写着 "level 2 (Old Town): ..."
```

- 合并要求每关的 `units`、`weapons`、`chars` 完全一样（士兵、枪、人物是整个游戏共用的）；不一样会报 `its weapons differ from game 1's`，先把它们改成一样。
- 合并后的 game.json：最外层就是第 1 关，`levels` 里每项是后面一关，只能写 `title intro lighting map player allies exit supplies pickups grenade fights`，没写的沿用第 1 关。
- 玩的时候：打赢一关，结束画面写 "Click for level 2: Old Town"，点一下进下一关（页面重新加载，地面、光照、城镇都换新的）。地址后加 `?level=2` 直接玩第 2 关。
- 门禁截图按关分开：`shots/level1_fight_1.png`、`shots/level2_fight_1.png`……

Ashfall 只留一个项目：`ashfall-campaign`，九关都在里面：Ashfall Street、Ashfall Town、Old Town、Night Quarter、Container Port（码头）、River Town、The Garrison、Frozen Outpost（雪地）、Dust Road（沙漠），另有战区。每关的布局源文件在 `ashfall-campaign/levels/`。以前单独做的 ashfall、ashfall-town、ashfall-route、ashfall-night 已经移到 `/mnt/ai/game-factory-data/archive/ashfall-variants/`。改了射击 kit，只测这一个项目。

## 战区（反复玩）`operation`

一场战役打完就没了；`operation` 让同一个游戏值得反复开（设计见 `docs/ASHFALL_REPLAY_DESIGN.md`）。
标题画面按 **O**（或地址加 `?op`）进战区：

- **战区地图**：5–7 个据点连成网，打下相邻的才能打下一个；最终据点要先拿下它 `needs` 个邻居。打赢的据点给奖励（新枪进军械库、零件）。
- **每次出击都是新地图**：按据点的 `brief`（几行 `fight`/`walk`）现场生成路线，用机器人快检过了才给你打（`sortie.js` 的 `playable`，最多试 12 个种子）。
- **战前三选一情报卡**（`op/cards.js`）：夜战、装甲、老兵、孤身、空投、补给、侦察，风险越大奖励倍数越高。
- **撤离评级** S/A/B/C/D（用时、命中率、受伤、队友存活、情报箱），评级决定经验和零件。
- **小队**：3 人起，有名字和军衔，升级时二选一技能（快手/掷弹兵、硬汉/幽灵、神枪手/飞毛腿）；受伤要歇几次出击，或花零件治。
- **反击**：打下两个以上据点后，敌人可能反扑一个，限期内夺回，不然丢掉。
- 存档在浏览器（`localStorage` 的 `gf-op:<标题>`），刷新还在；`?op&fresh` 重开，`?op&bot` 让机器人自己打（门禁用）。

写法：照 `kits/web/specs/operation.json` 抄，放进合集 game.json 的 `"operation"`：

```json
"operation": {
  "title": "Ashfall Front",
  "armory": ["rifle"],
  "briefs": { "outskirts": [ {"fight": {...}}, {"walk": {...}} ] },
  "nodes": [
    {"id": "yard", "name": "Rail Yard", "at": [12, 80], "links": ["mill", "town"], "brief": "outskirts", "threat": 1, "start": true, "reward": {"weapon": "shotgun"}},
    {"id": "citadel", "name": "The Citadel", "at": [85, 12], "links": ["depot", "market"], "brief": "stronghold", "threat": 3, "final": true, "needs": 2}
  ]
}
```

- `threat` 1–3：敌人更准、反应更快（不加血）；零件 × threat。`lighting` 写了就用那种光照（必须是某一关用过的）。
- `gf web-build` 检查：id 不重复、`links` 双向、`brief` 存在、正好一个 `final`、至少一个 `start`、奖励的枪在 `weapons` 里。
- `gf web-check` 多一段 `operation`：每个据点 × 4 个种子生成地图、每个威胁等级机器人打 2 次（看胜率和评级分布），
  再在真浏览器里走一遍 地图 → 简报 → 出击 → 撤离评级 → 刷新存档还在，截图 `shots/op_1..5.png`。

## 禁令

- 不要改 `kits/web/shooter/` 里的代码来调难度，只改 game.json。
- 不要把敌人放进废墟圆圈里（门禁会报 `inside the ruin`）。
- 门禁不过就是没做完。

## 操作（写进关卡说明时照抄）

WASD 走，鼠标瞄准，左键开火，右键按住瞄准手雷、松开扔出，C 蹲下 / 站起（靠着矮掩体停下会自动蹲下，在掩体后按 C 站起来，走动后恢复），按住 Shift 冲刺（快 75%，冲刺时不能开枪，松开马上能打；躲手雷用），空格翻滚，R 换弹，1–6 换枪，E 呼叫空袭（捡到电台后），F 让队友去鼠标指的地方（在自己身边按 F 让他跟着走），滚轮缩放，P 暂停。

## 规则（写关卡要懂的）

- **视野**：没发现你的敌人站得笔直、枪口朝下，在巡逻或站岗，隔几秒换个方向看，偶尔回头。他们只看得到身前 110°：站着走动 24 米；蹲下只有一半，站着不动四分之三；3.5 米内背后也会察觉。被看到时头顶出现黄色 `?`，越看越确定，满了变红色 `!`；发现你后他们端起枪、弯腰、盯着你、找掩体蹲下。地上不画视野范围，看敌人的朝向和姿势判断。
- **呼叫**：发现你的敌人会喊，0.7 秒后同一段交战里 22 米内的同伴都知道你在哪。16 米内的枪声、26 米内的爆炸也会惊动他们。没人看见你时，他们只知道你最后出现的位置。
- **枪声叫来援兵**（`sense.js` 的 `HELP`）：敌人在自己的阵地上朝你开枪时，24 米内、而且走过去不超过 30 米（`HELP.walk`，隔着高墙要绕一大圈的不算）还没察觉的同伴会赶过来，一个掩体一个掩体地往前挪，直到看见你。自己那段的人都来；别的交战段最多来最近的 2 个（`HELP.most`），可以走出自己的地段去支援。更远的原地不动。援兵自己开枪不会再叫更多援兵（不会一路连锁把整关都叫来）。
- **弹药有限**：玩家步枪备弹有限，打死的敌人会掉弹匣，走过去自动捡。敌人也要换弹，看得见时头顶会显示 reloading，这时候是冲上去的机会。
- **中弹**：被打中的人会踉跄一下，开不了枪、走得慢；敌人被打死会向后倒。
- **矮掩体**（`cover` 里的 `[x0, y0, x1, y1]`，高 1.05 米）：蹲在后面子弹打不到；开火时人会探身，探身时有 45% 的子弹仍打在掩体上。手雷在墙后只有 35% 伤害。
- **高墙**（`[x0, y0, x1, y1, "high"]`）和**废墟**（`ruins`）：什么都挡，不能从后面开枪。
- 敌人会找掩体、探身打一阵再蹲下，有人会绕侧面；5 秒看不到人就往前挪一个掩体；你在一个地方躲太久，他们会扔手雷。
- 玩家和队友 4 秒没挨打就开始回血。
- 坦克开炮前激光会锁定你 1.2 秒，这时蹲下。坦克只怕火箭筒和手雷。
- 补给箱（`supplies`）：走过去补满手雷、火箭弹和枪的备弹，一个箱子只能用一次。捡到什么会在那个位置弹出一张卡片写清楚（"Supply crate / +2 grenades / Rifle +50 rounds"；什么都不缺时写 "Nothing was short"），武器箱写枪名、子弹数和切换键，弹匣写哪把枪加了多少发。卡片 3 秒后消失，同时捡到几样会叠起来。
- **看不见的敌人不画**：玩家视线（`sim.sees`，和敌人看你用同一套墙和掩体判断，40 米内）看不到的敌人和坦克整个隐藏，地上的红/灰圈、头顶的血条和 `?`/`!` 也不显示，枪口火光和命中火花也不画（`shooter/reveal.js`）；看到过的敌人离开视线后再留 0.25 秒。爆炸仍然看得见。

## 地图 `map`

**新关卡先用 `gf level-make` 生成地图（指南 20）**：写一份 `level.json`（几段街区、哪段有交战），它生成街道、能进的房子、车和掩体，并布好敌人。下面是手写地图的老办法，小改动时用。

单位是米，原点在正中，**x 向右，y 向上**。

```json
"map": {
  "theme": "city",
  "size": [-50, -12, 50, 12],
  "cell": 2,
  "roads": {"street": [[-58, 0], [-30, 0], [-30, -6], [10, -6], [10, 4], [44, 4]]},
  "ruins": [[-41, 8.5, 3], [0, 9, 3.4]],
  "cover": [[-34, 2, -34, 5], [16, -8, 16, -3, "high"]]
}
```

- `size`：宽 40–180 米、高 16–150 米。一条长街最好：宽 100、高 24；来回折的弯曲路线（指南 20 的 `rows`）高 112。
- `roads`：街道，第一个点在 `size` 外面。只是画出来的路，不挡人。
- `ruins`：废墟楼 `[x, y, 半径]`，半径 2.5–9。前边（y 小）只用小半径，免得挡住镜头。
- `cover`：一段掩体，长 1–12 米。**掩体要和敌人来的方向垂直**：敌人在东边，掩体就竖着放（x 相同）。
- 每段交战给玩家 2–4 段掩体，给敌人 3–4 段，中间留 8–15 米空地。
- `theme`：`city` 或 `field`；`lighting`（写在最外层）：`day`、`dusk`、`night`、`battle`。

## 交战 `fights`

```json
{"name": "The square", "zone": [-12, -12, 22, 12],
 "groups": [{"unit": "trooper", "at": [4, -1.5]}, {"unit": "heavy", "at": [13, -2.5]}],
 "later": [{"after": 14, "from": [20, 11], "groups": [{"unit": "trooper", "count": 2, "at": [20, 11]}]}]}
```

- 这一段的敌人有一个发现你，这一段就开打（只是走进 `zone` 不算）。敌人不会离开自己的 `zone`（最多出去 3 米，来帮忙的可以进被帮的那段），也只在这块地方里找掩体——地盘外的掩体它走不到，只会贴着边上卡住。
- 发现过你的敌人丢了你 20 秒以上、这一段还没打完：它走着过来找你（`ai.js` 的 `hunt`，仍不出自己的地盘）。以前它们站着不动，躲在屋里的一组会让电脑玩家永远打不完这段。它最多每 2 秒重找一次路：大地图上一次寻路不便宜，同时可能有十几个敌人在找。
- 一颗正在冒烟的手雷（谁扔的都算）会在路上爆炸，而自己还在爆炸范围外：先停在原地，等它炸完再走（`ai.js` 的 `blastAhead`）。已经站在爆炸范围里、又正在找人的，先跑出去。坦克只等自己一方的手雷；你扔的它不知道，照样往前开。以前搜寻中的敌人扔完雷又去找掩体，去掩体的路正好穿过自己的落点，门槛就记成敌人被自己人的手雷炸到。
- **队友永远给玩家让路**，让不开时玩家可以挤过去（2026-12-22：两个队友曾把玩家堵死在窄处）。被挤进四面封闭夹缝的人 3 秒后回到最近走得到的地方（`sim.js` 的 `freeTrapped`），不然那段交战永远清不完。
- 自己人挡路：站着不动的那个往旁边让一步（不是顺着走路的方向被推着走——贴着墙那样会顶死）。Old Town 的 bot 曾被站在窗下的队友挡了 15 分钟。
- `groups`：一开始就在那里的敌人，`count` 个，散在 `spread` 米内（默认 2.5）。
- `patrol`：巡逻路线 `[[x, y], ...]`，敌人在出生点和这些点之间来回走，每个点停几秒。不写就原地站岗。
- `face`：站岗时面朝的方向，单位是度（0 = 东/右，90 = 北/上，180 = 西/左）。不写就面朝玩家出生点。**让一部分敌人背对或侧对玩家来路，给玩家摸过去的机会。**
- 两段交战之间至少隔 20 米，不然一段的枪声会把下一段也引来。隔 20–24 米的相邻两段，开打后下一段会来最多 2 个援兵，这是故意的。
- `later`：开打 `after` 秒后从 `from` 来的增援。
- 一段三到六个敌人。每段都清完，再走到 `exit`（`[x, y, 半径]`）就赢。
- 坦克单独放在最后一段，前面放一个补给箱。

## 画面：路面、光线、屋里和街上（2026-12-22，不用写，自动有）

- **路面**（`streets.js`）：街道先算成互不重叠的路、人行道、路缘石（`streetPlan`），路口里主街穿过横街的人行道，不再像棋盘格。材质是 Poly Haven 扫描（`town_kit.py` 的 `asphalt`、`pavers`、`setts`、`cobble`、`slabs`、`weeds`）；磨掉的车道线、斑马线、停车线、轮胎印、补丁、灰土、水洼由着色器画。
- **光线**（`skies.js`）：`day`、`dusk`、`night` 三套，阳光偏暖不偏橙，阴影是中性灰、不发紫、不死黑；`wet` 是积水多少，`sky` 是水洼映出的颜色。要调明暗改 `fill`、`exposure`。
- **屋里和街上**（`interiors.js`）：按地图固定摆放，同一张图每次一样，战区随机图也有。高的家具只贴墙，离墙面不超过 0.55 米（人本来就走不到那儿），避开门口；其余都是平铺的（地毯、床垫、纸、碎玻璃）。**只是画面，不挡子弹也不挡人**，所以不要在这里加看上去能当掩体的东西；要掩体就写进 `map.cover`。
- 树冠挡住玩家时会自动变疏（`props.js` 的 `under`）。镂空的材质必须 `depthWrite: true`，否则后画的地面会把整片树叶盖掉（以前街上的树都是秃的，就是这个原因）。

- **打仗留下的样子**（`warfx.js`）：爆炸炸出会弹跳、躺在地上的碎块，贴地扩散的尘环，放射状焦痕，几处烧几秒的火和一根烟柱，附近的墙往下掉灰；子弹打在墙上留弹孔（画在 0.84 米以下，墙被切开时不会悬空）。焦痕和弹孔满了就从最早的开始覆盖。
- **开打以前就在烧**（`ambience.js`）：每三辆车、每三个油桶有一个在烧；空中飘灰；`skies.js` 里 `lamps` 大于 0 时没倒的路灯会亮（离玩家最近的 4 盏是真灯，其余只有地上的光斑）。喷烟按每秒多少个算，不按帧数，180 Hz 屏幕上不会浓三倍。

**帧率**（1080p 不限帧，本机）：五关 183–277。改之前 Old Town 只有 54，慢在三处：视野扇形每条射线试遍所有的墙（现在每堵墙只试它挡得到的那些射线）、看不见的士兵每帧也算骨骼（现在 0.1 秒一次，骨架从场景里摘掉）、环境光遮蔽把所有透明的东西又画两遍（关掉）。

## 开局卡顿怎么查（`core/warm.js`、`core/firstuse.js`、`core/perf.js`，所有游戏共用）

别的电脑上玩的时候，每 10 秒把记录发回来，写进 `项目/perf.log`。一行里要看的：

- `long`：超过 0.2 秒的停顿，`phase` 是当时的状态，`fresh` 是停顿前 1.5 秒里第一次出现的画法。
- `blamed`：浏览器自己说的长帧，`scripts` 写着哪段脚本跑了多久；停了很久但 `scripts` 是空的，就是在等显卡，不是代码慢。
- `warmed`：开局预热花了多久、几个着色器、最慢的几批；`late`：开打以后才出现的新画法有几种，**应该是 0**。
- `sharp`：像素倍率，比屏幕的小说明显卡慢，`quality.js` 自动降了清晰度（低于 45 帧连续 2.5 秒就降一档，只降不升）。

已知会让着色器在开打后重新编译的原因，都修了，别再写回去：

- `shadowMap.type` 不要用 `PCFSoftShadowMap`：three.js 第一次画阴影时会换成 `PCFShadowMap`，之前编好的全部作废再编一遍（143 个里白编了 67 个）。
- `lost`：显卡进程卡死、被浏览器重启的时刻。之后所有着色器和贴图都要在游戏里重来一遍，会连着停很多次。
- **真灯最多 4 盏**（`core/lightboard.js`）。three.js 把每盏点光源都展开写进每个受光着色器，灭着的也算。2026-12-22 在用户的 Windows 电脑上，一局预热用了 121 秒，开打后还停了好几次、最后显卡进程重启；查出场上有 19 盏灯（枪口 8、爆炸 5、火 2、路灯 4）。现在谁要发光就问 `boardOf(scene).lamp(...)` 要一盏"灯位"，每帧把 4 盏真灯分给镜头附近最亮的。不许自己 `new THREE.PointLight`，`tests/lightboard.test.js` 会拦。那次停顿时脚本空闲、没有新着色器、贴图和模型只占约 1 GB，所以不是加载也不是显存；用户当天再玩：预热降到 34 秒和 22 秒，显卡进程没再重启，第 2 关没有这类停顿，第 1 关还剩两次（4 秒、8 秒），原因未明。
- 预编译要指定游戏真正用的画布（`warmUp` 的 `canvas`），不然编的是另一个版本。
- 模型不要用第二套贴图坐标（`oneSet` 会自动挪到第一套）：所有影子共用一个材质，会随先后顺序重新编译。
- `InstancedMesh` 的颜色一开始就建好，别等第一次用。

## 枪感：不用写，自动按武器算

后坐力、枪口火焰、弹壳和动作声都由 `kits/web/shooter/feel.js` 按武器的 `damage`、`pellets`、`splash` 自动算出来，game.json 不需要新键：

- 一枪越狠（伤害 × 弹丸数），镜头往后顶得越多、枪往后缩得越多、火焰越大；霰弹枪和狙击枪还会带动肩膀后仰。
- 弹壳：普通枪抛黄铜弹壳，伤害 ≥ 60 的抛大弹壳，霰弹枪抛红色弹壳，火箭筒不抛。弹壳落地弹跳有声音，会在地上留着（最多 360 个）。
- 霰弹枪开枪后 0.32 秒自动拉一下枪栓（泵动声），狙击枪 0.45 秒。
- 子弹打到不同的东西效果不同：墙上崩出碎屑，地上溅起泥土并留下弹孔，坦克身上冒火星、偶尔跳弹，打中人会溅血，血迹留在身后的地上。
- 拿射程远的枪时，镜头往瞄准方向探得更远（射程 × 0.22，在 6–14 米之间）。

想让一把枪更“重”，就调它的 `damage` 或 `pellets`，不要去改代码。

## 武器箱 `pickups`：不同阶段换不同的枪

```json
"pickups": [{"at": [-31, -6], "weapon": "shotgun"}, {"at": [-13, -1], "weapon": "sniper"}, {"at": [17, 2], "weapon": "launcher"}]
```

- 玩家开局只给一把枪（`units.player.weapons`），后面的枪放在路上的武器箱里，走过去就拿到并换上，按 1–4 切换。
- 对付坦克的火箭筒（`pierce`）放在坦克视野外（离坦克 20 米以上），坦克前面放一个补给箱。
- 每段交战之前给一把适合它的枪：近距离巷战给霰弹枪，空旷的广场给狙击枪。

## 精细道具：车、路障、沙袋、瓦砾、铁丝网、箱子、花坛、纪念碑、油桶、水塔、树、补给箱、武器箱

`kits/web/specs/shooter_props.json` 给每种东西写一个或几个资产库里的模型（`lib:props/...`）。构建时 `gf web-build` 把有的打包进 `assets/props/`，游戏里每块掩体、每个道具套上那种模型（`shooter/props.js`：落地、居中、长边对着掩体那条线；路障、沙袋、铁丝网按长度一节一节排，车和箱子保持比例只按长度缩放，瓦砾撑满掩体的盒子；同种的所有拷贝合成一次绘制）。**挡子弹、挡人的还是 map.cover，模型只是画在上面。** 资产库里还没有的种类，构建报告里列在 `props_not_made_yet`，游戏里照旧画简单形状。

做一种新模型（一次一个，GPU0）：

```bash
gf concepts 清单.txt 概念图/ --seeds 11,23 --prefix "isolated game asset, plain light grey background, even light,"
gf gen3d 概念图/wrecked_car_23.png 车_原始.glb --kind static_prop     # 约 3 分钟，12 万面、30 MB
gf prop-prep 车_原始.glb 车.glb --tris 14000   # 减面、贴图压成 1024 webp：车 14000，沙袋瓦砾 8000，箱子 6000，油桶 3000
gf look 车.glb 车_look.png            # 缺块？贴图在？减面后还像不像？
gf assets add 车.glb --kind prop --name wrecked_car_1 --license ai-made --source "gf concepts + gf gen3d + gf prop-prep" --tag car --tag wreck
```

树用 `gf tree` 长（见 03），不用图生 3D。

### 老地图换装：`gf map-dress`

手写的老地图（比如 Ashfall 第一关）掩体只写了矮（不写种类）和高两种，所以游戏里全是路障，路边也是空的。一条命令换装：

```bash
gf map-dress PROJECT       # 第一次运行把原来的留在 PROJECT/game.before-dress.json；再跑一次结果一样
gf web-check PROJECT --quick
```

- 矮掩体按长短和位置换成：沙袋 1/4、废车 1/5（只放在 2.5 米以上的）、木箱 3/20（最短的）、瓦砾 3/20（离废墟最近的），剩下的还是路障。高度、厚度在模拟里都一样，**打法不变**，只是样子变了。
- 在空地上摆实心的布景（`map.props`）：树 6 棵、油桶 4 组（两三个一组）、储油罐 2 个。离路 3 米以上、离掩体 2 米以上，也离出生点、补给、武器箱、敌人、出口都 3 米以上，先摆在地图边上。摆完检查每个要去的地方都还走得到，走不到就拿掉最后摆的。
- 路（`map.roads`）从地图边伸出去的地方，横着摆一道路障（废车、沙袋、铁丝网，`edges.js`，见 20「走不通的路」），出口那头不挡。这几段加在 `map.cover` 的最后，原有掩体不动。
- 用 `gf level-make` 生成的城镇地图不用换装（本来就有）；对它运行会报错。
- 代码：`kits/web/shooter/level/redress.js`。

## 单位 `units` 和武器 `weapons`

照抄例子，只改数字。常用的：

- `hp` 血，`speed` 米每秒（人走 3 左右，别超过 3.5），`sight` 看多远（默认 24 米），`skill` 0–1 枪法，`react` 看见人后几秒才开火，`grenades` 手雷数，`armor` 0–0.95 挡掉多少子弹伤害。
- 玩家用 `"weapons": ["rifle", "launcher"]`（1、2 键换）；载具要 `vehicle`、`radius`、`height`、`model`（`tank`、`apc`、`ifv` 等塔防的模型名）。
- 武器：`damage` 每发伤害，`rate` 每秒几发，`spread` 散布 [最小, 最大] 度，`mag` 弹匣，`ammo` 备弹（不写是无限；玩家的枪要写），`splash` 爆炸半径，`pierce` 穿甲，`pellets` 一枪几颗弹丸（霰弹枪），`laser` 玩家激光的长度（米；`true` = 3 米，狙击枪写 45）。激光只有玩家有，落点有红点；敌人没有激光，被打中后头顶出现生命条。

### 兵种、老怪、道具：每局都不一样（2026-12-22）

用户要求"士兵、武器、场景、老怪、道具都更多样"。地图里仍然只写 `trooper`、`heavy`、`tank`，**真正来的是谁由 `mix` 抽签**，同一关每次开局都不同，同一个种子结果相同。

```json
"mix": {"trooper": {"trooper": 14, "sniper": 0.7, "shield": 1, "dog": 1}},
"arsenal": {"shotgun": {"shotgun": 3, "smg": 3, "flamer": 2}},
"loot": {"medkit": 4, "vest": 1, "stim": 1, "radio": 1}, "drums": 2
```

- 这四个键每一关都可以写自己的。单位里的 `most` 是一段交战最多几个；第一段最多 1 个特殊兵，第二段 2 个，之后 3 个，让玩家一样一样地认识。
- `arsenal`：武器箱里换成哪把枪。`launcher` 不要放进去，坦克关靠它。
- `loot`、`drums`（每段交战几个红油桶）散落在交战区里的掩体旁，位置每局不同。

| `role`（`kinds.js`） | 打法 | 怎么对付 |
|---|---|---|
| `sniper` | 红色激光锁定 1.35 秒才开枪（`lock`） | 看到激光就躲 |
| `rusher` | 突击手、喷火兵，直冲过来（`close` 停在几米外） | 趁远先打；喷火兵死了会炸 |
| `shield` | 正面 `shield` 度打不穿 | 绕后、扔雷、磁轨枪；打够 260 伤害盾会碎 |
| `grenadier` | 隔着掩体抛射 | 别停在一个地方 |
| `medic` | 绿线连着伤员回血 | 先打他 |
| `charger` | 机器狗，贴身自爆（`bomb`） | 趁它还在敌人堆里时打爆 |
| `drone` | 飞过掩体绕圈（`fly` 是离地几米） | 很脆，鼠标指着它就能打 |
| `sentry` / `blinker` / `core` | 不动的炮台；打一枪换个地方；不离开原位的大脑 | 等它换气时打；听声辨位；先躲光束 |
| `exo` / `gunship` | 两种老怪；蜘蛛坦克和攻城坦克用普通坦克打法 | 转枪管、锁定是预警，之后是空档 |

- **老怪**：单位里写 `"boss": {"rage": 0.3, "adds": [{"below": 0.6, "unit": "dog", "count": 2}]}`，血低于一定比例就叫增援、发怒（更快），屏幕上方有大血条。
- **武器新字段**：`arc` 抛射（榴弹）、`burn` 着火后每秒伤害、`through` 穿过所有人、`quiet` 枪声传多远（0.25 = 四分之一）。
- **道具**（`gear.js`）：急救包 +60 血、防弹衣挡 60 伤害、兴奋剂快 12 秒、电台按 **E** 呼叫空袭。
- **场景**：关卡文件写 `"theme": "snow"` 或 `"desert"`，雪或沙会盖在屋顶、车和街上（`coat.js`，屋里不盖），阳光自动调暗（`skies.js` 的 `DIM`）。
- 全部数值在 `tools/ashfall_variety.py`，改完运行它，再量难度：

```bash
python tools/ashfall_variety.py 工程
node tools/ashfall_bots.mjs 工程 8        # 每关胜率、死在哪、被谁打死、来了哪些兵
```

加新关：写 `工程/levels/N_名字.json`，`node tools/campaign_levels.mjs 工程 N`，在 `ashfall_variety.py` 的 `LEVELS` 加一行，再跑上面两条。

### 科幻部分：机甲、老怪的本事、技能、可开的机器、过场（2026-12-23）

Ashfall 第 10 到 19 关用的。数值全部在 `tools/ashfall/machines.mjs`。

- **机甲 `mechs`**：`{"strider": "lib:vehicles/mech_strider.glb"}`，单位里写 `"mech": "strider"`，可加 `scale`、`tint`。用 `gf mech kits/web/mechs/名字.json 输出.glb` 从导出的虚幻包制作（动作名：idle walk back left right hit cast fly die）。虚幻包先 `gf ue-export`，**路径必须指到包的资源根目录**（里面直接是 Meshes、Animations 的那一层），指高一层会只导出一个空模型。
- **老怪的本事 `arts`**（`arts.js`）：`stomp` 踩地、`strike` 连环落点、`beams` 旋转光束（蹲在矮掩体后可躲）、`blink` 闪现、`dive` 钻地、`ward` 有节点（`"node": true`）就打不动。每一招都先在地上画一个会填满的橙色圈，圈满才伤人。
- **技能（V 键）**：护罩、电磁脉冲、哨戒炮、闪步，一次带一个，用后冷却。关卡里写 `"gear": [{"at": [x, y], "kind": "dome"}]` 放在开头。
- **可开的机器（E 键）**：`"rides": [{"at": [x, y], "unit": "ride_strider", "yaw": 0}]`；`fixed` 的单位是固定重机枪。机甲打爆后人会弹出来，血量是进去之前的。
- **武器新字段**：`chain` 电弧跳到旁边几个人、`glow` 弹道颜色 `[r, g, b]`。
- **过场 `scenes`**（`film.js`）：`when` 写 `start`、`boss:房间`、`win`；镜头、机器演员、爆炸都是数据，见 `tools/ashfall/scenes.mjs`。一段不超过 12 秒，每个镜头最多一行字，任意键跳过，同一段只放一次。网址加 `?nofilm=1` 不放。
- **开始页的画 `art`**：`lib:textures/...png`，本地 ComfyUI 画的。
- 每关只加载用得上的人和枪（`roster.js`），关数再多也不会变慢。

## 真人士兵和真枪 `chars`

单位写了 `"char"` 就用真人模型（扫描的人物，绑了 Mixamo 骨骼，30 个持枪动作），没写的用方块小人。武器写了 `"model"`，拿到这把枪时手里的模型会换过来。

```json
"chars": {"trooper": "kits/web/chars/soldier_trooper.json"},
"units": {"trooper": {"char": "trooper", ...}},
"weapons": {"shotgun": {"model": "lib:guns/shotgun_1.glb", ...}}
```

枪和人都在资产库里（`gf guide 19`）：`gf assets list --kind gun` 看 38 把枪（突击步枪、冲锋枪、霰弹枪、狙击枪、机枪、火箭筒，都已摆正、真实长度），`gf assets search soldier` 看人物。

现成的四个（写实现代兵）：`soldier_player`（绿色林地迷彩、头盔）、`soldier_ally`（绿迷彩、圆边帽）——我方；
`soldier_trooper`（灰色城市迷彩、防毒面具）、`soldier_heavy`（灰色数码迷彩、面具加头盔）——敌方。两边颜色要分得开，俯视时一眼认出敌我。
库里还有 18 个同一套的士兵（`gf assets search soldier modern`），换人时挑同一颜色的一组。

人物骨架有三种来路，都要变成 Mixamo 骨骼名：
- Mixamo 绑好的：直接用；
- Rigify（Blender）：`gf rigify-mixamo`（下面第 2 步）；
- 虚幻 Mannequin（UE4/UE5，很多 Unity、Fab 包也用它，骨骼叫 pelvis、spine_01、upperarm_l……）：
  `gf ue-mixamo 原.glb 新.glb`——改骨骼名，A 姿势改成 T 姿势，骨骼朝向改成 Mixamo 的样子。
  也认 HumanIK 骨架（`Character1_Hips` 这类，MotionBuilder 导出的很多商城角色），去掉前缀就是 Mixamo 的名字。
  动作也一样：虚幻骨架的动作 FBX 先 `gf ue-anim`，包里只有 .uasset 先 `gf ue-export`（见 19）。
  不做这步，动作会躺倒或胳膊下垂。看 `gf look`：两臂水平，身上没有撕裂。

做新的（每步一两分钟，全程绝对路径）：

```bash
S=/mnt/ai/game-factory-data/staging
# 1. 枪：从买的 Unity 包里取出来，摆正（枪管朝前、枪口在前、手握的地方是原点）
gf unity-extract "/mnt/mybook/Assets/model/PBR Weapons Pack Low Poly1.0.unitypackage" $S/guns -m "*ShotGun_2*"
gf gun-prep "$S/guns/PBR Weapons Pack Low poly/Models/ShotGun_2/Models/ShotGun_2.FBX" $S/shooter_guns/shotgun2.glb --length 1.0
gf look $S/shooter_guns/shotgun2.glb /tmp/look.png   # 看图：枪托在前就加 --flip 重做
# 2. 人：Rigify 绑好的人物 .blend -> Mixamo 骨骼的轻模型（权重用原作者的）
gf rigify-mixamo 人物_Rigged.blend $S/shooter_chars/新人.glb
gf look $S/shooter_chars/新人.glb /tmp/look.png
#    虚幻骨架的人（比如 Unity 包里做出来的，见 19）：
gf ue-mixamo /mnt/ai/apps/asset-library/ready/chars/soldier_modern_b05.glb $S/shooter_chars/新人.glb
# 3. 看过没问题，放进资产库（许可如实写，见 19）
gf assets add $S/shooter_guns/shotgun2.glb --kind gun --name shotgun_5 --license bought --source "PBR Weapons Pack Low Poly via gf gun-prep" --tag shotgun --set length_m=1.0
gf assets add $S/shooter_chars/新人.glb --kind char --name scifi_新名字 --license bought --source "包名 via gf rigify-mixamo" --tag soldier
# 4. 复制 kits/web/chars/soldier_trooper.json，model 和 weapon 写 lib: 引用，写进 game.json 的 chars
```

- 人物 JSON 里 `"hold": "gun"`：右手握枪、枪管穿过左手；动作原地播放（游戏自己移动人）。
- 动作名固定（`idle` 放松端枪、`aim` 举枪、`walk*`、`run*`、`crouch*`、`fire`、`reload`、`grenade`、`hurt`、`death*`、`roll`），游戏按状态自己挑：没发现你时是 `idle`（枪口朝下），发现了是 `aim`。
- 长度：步枪 0.9，冲锋枪 0.75，霰弹枪 1.0，狙击枪 1.25，机枪 1.05，火箭筒 1.1 米。

### 脚不打滑

做法来自 Daniel Holden 的 Motion-Matching 演示（github.com/orangeduck/Motion-Matching，MIT）。只用了它脚和过渡的部分，没用动作匹配本身（那要一大段连续的动作捕捉）。代码在 `kits/web/core/anim/`，射击游戏（`shooter/troops.js`）和 3D 动作游戏（`three/fighters.js`）都用，自动生效，game.json 不用写什么：

| 文件 | 做什么 |
|---|---|
| `gait.js` | 加载人物时量每个 `walk*`、`run*`、`crouch_*` 动作：哪几帧哪只脚踩地（脚要低、而且相对地面不动，拖着走的瘸腿不算踩地）、一秒走多远、从哪帧开始迈左脚。播放速度按量出来的算，不再靠猜（以前猜的后退跑 3.4 米/秒，实际只有 1.55） |
| `inertia.js` | 换动作不交叉淡入，当帧就换，两个姿势的差用弹簧慢慢消掉（inertialization），不会把两个步子混成滑步。走和跑之间换时接着同一步 |
| `footlock.js` | 动作里踩地的脚钉在世界里，腿用两骨 IK 去够；脚抬起就放开。身体离开超过 25 厘米（起步、急转）时，脚抬起来迈一小步回到身体下面，不在地上蹭 |
| `warp.js` | 斜着、侧着走：腿转向真走的方向，上身转回来，枪和剑还对着原来的方向（orientation warping）。射击游戏有四个方向的动作，最多转 45°；动作游戏只有向前跑，最多转 70°，往后退就倒放 |
| `spring.js` | 上面用到的弹簧，任何帧率都准、不会冲过头 |

`gf web-check` 会量踩地的脚平均滑多快（输出的 `feet`，厘米/秒），超过 25 就报问题：射击游戏按人物和方向量，3D 动作游戏让机器人打一分钟按敌人种类量，另给 `steps`（跑动时脚迈步回位的时间占比，正常 0.1 以下）。换了人物或动作，看这一项：接近 0 才对。现在都在 0–3。

## 声音

枪声、子弹飞过、打中身体和墙、爆炸、喊叫、痛叫都是真实录音，来自买来的虚幻音效包，用 `gf sfx-carve` 切成 wav 放进音效库，`gf web-build` 自动带上。换音效包时：

```bash
gf sfx-carve <解压后的包目录> kits/web/specs/shooter_carve.json
```

`shooter_carve.json` 里每一行是"游戏里的名字: 包里文件名的通配符"。想单独给一关换声音，在 game.json 的 `sounds` 里写 `"rifle": "war_mg"` 这样的名字。

## 调难度：看 `--quick` 的报告

| 报告 | 怎么改 |
|---|---|
| `too hard: … died most in 某段` | 那段少一个敌人，或者给玩家多一段掩体，或者前面放补给箱 |
| `first fight … too hard for a beginner` | 第一段敌人减到 2–3 个，`skill` 降到 0.3 |
| `never finished … stuck before 某段` | 那段有敌人被围死或看不到：挪开它，或者挪开它旁边的掩体 |
| `too easy` | 加一个敌人或一组 `later` 增援 |

- `min_wins`（1–8，默认 3）：好电脑玩家 8 局里至少赢几局才算不太难。敌人加倍的硬核关卡可以写 1。
- `hurt_by_own_grenades`（门禁报告）：被自己一方的手雷、炮弹炸到的敌人数。敌人只在手雷不会碰墙弹回、落点离自己和队友都够远、爆炸能波及目标时才扔（`ai.js` `safeThrow`）；坦克在自己的步兵站在落点附近时不开主炮（`clearShot`）。炮弹的爆炸在事件里叫 `shell`，不算手雷。

门槛的 16 局电脑对局（好、新手各 8 个种子）在 worker 线程里并排跑（`botgame.mjs`），结果和一局一局跑完全一样，只是快。

碰撞、视线和寻路的每次测试都先拿墙的包围盒排除远处的墙（`map.js` 的 `apart`）。第 3 关那样近 800 面墙的地图，模拟因此快了约 10 倍，一次寻路从 27 ms 降到 1 ms。以前第 3 关第一段测出过 16 fps，就是因为这个。

电脑玩家所有枪都打空了，会先去捡死人掉的弹匣或最近的补给箱，路上看见敌人就扔手雷（`ai.js` 的 `playerBot`）。电脑玩家开始偷袭一个没发现它的敌人后，6 秒内就算被门框挡住看不见，也继续朝那个敌人走（`STALK`）。以前它在 Ashfall Town 的一扇门口来回挪了 15 分钟：看得见远处那个就走过去，看不见又转去近处那个。以前它会蹲在原地，和同样蹲着的敌人一直耗下去，门槛就记成卡住。一局电脑对局最多 max(900, 320 × 战斗段数) 秒（`botgame.mjs` 的 `longest`）。敌人翻倍后一段能打 10 分钟，原来按每段 250 秒算不够打完。

`fights` 里的 `cleared` 是电脑玩家 8 局里有几局打过这段，`cleared_by_second` 是平均第几秒打完。一段平均 30–90 秒最好。

## 门禁报错

| 报错 | 意思 |
|---|---|
| `holding D did not walk the player` | 玩家出生点被围住了，挪开 |
| `… fps …; needs 45` | 废墟太多，减几座 |
| `the game never finished loading` | 先跑 `gf web-build $P` 看哪里出错 |
| `the first grenade built N new shaders while playing` | 有东西第一次出现时才编着色器，Windows 浏览器会卡一两秒：在 `shooter/view.js` 的 `warm()` 里让它开局就出现一次 |
| `the first grenade froze the game for … ms` | 同上，或者第一次用到时做了很重的事（建模型、解码），挪到加载时 |
| `on a 180 Hz screen a body's hips went … from it` / `… no body walked with planted feet` | 门禁最后用 180 Hz 的帧率（`core/fastscreen.mjs`）再看一遍士兵：在 60 Hz 两步之间加在动画上的东西（惯性、转腿、脚锁）会越积越多，或者防滑步没接上 |
| `on a 180 Hz screen the game did not start` | 那一页游戏没起来，后面跟着页面的报错。常见的是 `WebGL context … blocked`：GPU0 被别的程序（ComfyUI 空闲时会占着 22 GB）占满，Chrome 丢了几次 WebGL 后整站封掉；先 `nvidia-smi` 看 GPU0，ComfyUI 空闲就 `curl -X POST 127.0.0.1:9091/free -d '{"unload_models":true,"free_memory":true}'` |
| `Shader Error … VALIDATE_STATUS false`（日志为空） | 同上，WebGL 上下文丢了，不是着色器写错 |

## 不卡顿：加载时预热（改 kit 代码的人看）

浏览器第一次画某种东西（新材质、新贴图、Sprite、带骨骼的人）时要编着色器、传贴图。Linux 上很快，Windows 的 Chrome 要几百毫秒，
玩家看到的就是"第一次开枪 / 第一次扔手雷 / 坦克出来时卡一下"。所以：

- `view.warm()` 在加载画面里跑：把隐藏的东西都显示、每种兵（`troops.kits`）和每把枪各放一个、每种载具画一次，
  `compileAsync` 编着色器，`initTexture` 传贴图，关掉视锥裁剪画一帧，再全部恢复。`main.js` 在 `loading.done()` 前 `await view.warm()`。
- 新加一种效果、模型或材质：它必须开局就在场景里（隐藏也行），不能第一次用时才 `new`；否则 `gf web-check` 报上面那条。
- 援兵一次来很多：`soldiers.js` 每帧最多新建 `NEW_PER_FRAME`（3）个真人士兵，其余顺延。
- 排查办法：门禁里的 `grenadeNewShaders`、`grenadeFrameMs`；要看整局，记录 `renderer.info.programs` 有没有在游戏中变多。

## 激光和曳光弹（`shooter/view.js` 顶上的常数）

- 玩家激光从手里那把枪的枪口出来（`troops.js` 的 `tipOf`：枪模型沿 +Y 最远那几厘米的中点），宽 `BEAM_WIDTH`（0.9 厘米），长度看武器的 `laser`。
- 枪管对着激光：动作只是大致把枪端平，每帧 `point.js` 绕握把把枪转到正对瞄准线的落点（最多 30°，换弹、扔雷、翻滚、冲刺、放低枪巡逻时不转）。冲刺时激光整条不画（冲刺不能开枪，枪也没端平）。往后走、往后跑的 Mixamo 动作单手拎枪，`troops.js` 的 `GUN_DOWN` 让它们只管腿，胸口、手臂、头用 `aim` 的姿势。`gf web-check` 量每个人物每个姿势枪管偏离瞄准线多少度（输出的 `aim`），超过 3° 报问题。
- 曳光弹每颗是 `TRACER`（0.5 米）长的一段光；火箭弹 0.8 米。
