# 场景：一份 JSON 生成整个关卡

样例效果（`kits/ue5-aaa/specs/castle_court.json`）：![城堡](img/castle_court_hero.jpg)

## 步骤

1. 复制样例：`cp kits/ue5-aaa/specs/castle_court.json 我的场景.json`
2. 改 `level` 为新名字，例如 `/Game/GF/Maps/MyLevel`
3. 改内容（见下）
4. 确认编辑器开着，然后：

```bash
gf ue5-scene 项目目录 我的场景.json --shots 截图目录
```

5. **看截图。** 不好看就改 JSON 再跑第 4 步。重跑会清空重建，不会叠加。
6. 第一次要下载和编译，可能 5–10 分钟；之后约 1–2 分钟。

## 坐标

单位**米**。X 向右，Y 向前（远离镜头），Z 向上。构件正面朝 -Y，即面向站在 Y 负方向的镜头。地面 Z = 0。|X|、|Y| < 26 米是平地，外面是丘陵。

## JSON 各部分

```json
{
  "level": "/Game/GF/Maps/MyLevel",
  "lighting": "golden",
  "surfaces": {"stone": {"id": "castle_wall_slates"},
               "block": {"id": "medieval_blocks_03", "params": {"DisplacementScale": 0.3}}},
  "slots": {"wall": "stone", "trim": "block", "roof": "block"},
  "ground": {"surface": "stone"},
  "models": {"tree": "island_tree_02",
             "grass": {"id": "grass_medium_01", "resolution": "1k", "pick": ["large", "tall"]}},
  "pieces": [{"piece": "wall", "at": [-8, 0, 0], "repeat": {"count": 5, "step": [4, 0, 0], "skip": [2]}},
             {"piece": "wall_gate", "at": [0, 0, 0]}],
  "props": [{"model": "tree", "at": [10, -5, 0], "yaw": 30, "scale": 1.2}],
  "scatter": [{"model": "grass", "area": [-26, -26, 26, -1], "count": 8000, "seed": 3,
               "keep_out": [[-4, -26, 4, 0]], "scale": [1.2, 2.2]}],
  "lights": [{"at": [0, -2, 3], "candela": 60, "kelvin": 2100}],
  "cameras": {"hero": {"at": [-9, -27, 1.7], "look": [1, 0, 6], "fov": 58}}
}
```

- `gameplay`（可省略）：让关卡能玩。单位米，`start` 是出生点，所有点必须在 `arena` 里

```json
"gameplay": {"start": [0, -17, 90], "enemies": [[-3, -8], [3, -6]], "arena": [-16, -22, 16, -1]}
```

搭完跑 `gf ue5-playtest`（见 06）。报 `not on walkable ground` 就挪那个敌人。

- `surfaces`：材质。`id` 来自 `gf polyhaven search textures stone wall`（可选的 id 见下面“可用的材质和模型”）
- `ground`：必填，`{"surface": "earth"}`。**地面不能用墙的材质**
- `slots`：构件默认材质，键为 `wall` `trim` `roof` `floor`（地板专用，可省略）。某个构件想不同，就在它里面写 `"slots": {"wall": "别的"}`
- `lighting`：`noon` `golden` `overcast` `moonlit`
- `repeat`：排成一行。`skip` 里的序号留空（好给门让位）
- `scatter`：随机撒。`area` 是 [x 小, y 小, x 大, y 大]；`keep_out` 是不许撒的矩形（路、建筑、镜头前）
- `params`：`DisplacementScale`（石头凹凸，细构件用 0.3）、`NormalStrength`、`RoughnessScale`、`MacroDark`、`MacroLight`

## 可用的材质和模型

**id 不能猜，猜的一定是错的。** 不想搜就从这里选（都存在）：

| 用途 | `surfaces` 的 id |
|---|---|
| 石墙 | `castle_wall_slates` `medieval_blocks_03` `medieval_blocks_05` `old_stone_wall_02` `castle_brick_01` `stone_brick_wall_001` |
| 石板、卵石地 | `cobblestone_floor_08` `mossy_cobblestone` `stone_tiles_02` |
| 屋顶 | `grey_roof_tiles_02` `roof_09` |
| 土、草、雪地 | `forrest_ground_01` `rocky_terrain_02` `brown_mud_leaves_01` `snow_02` `sand_01` |
| 木 | `weathered_planks` `wood_floor_deck` |

| 用途 | `models` 的 id |
|---|---|
| 草、蕨 | `grass_medium_01` `fern_02` |
| 树 | `island_tree_02`（阔叶）`fir_tree_01`（冷杉）`pine_tree_01` |
| 石头 | `rock_moss_set_01` `rock_moss_set_02` `boulder_01` |
| 物件 | `Lantern_01` `wooden_lantern_01` `Barrel_01` `wine_barrel_01` `wooden_crate_01` `treasure_chest` `gothic_statue` |

## 构件（网格 4 米）

| 名字 | 尺寸 | 说明 |
|---|---|---|
| `wall` `wall_buttress` `wall_window` | 4×1×5 高 | 普通墙 / 带扶壁 / 哥特窗 |
| `wall_gate` | 4×1×5 | 尖拱门，门洞 2.6 宽 |
| `battlement` | 4 宽 | 城垛，放在墙顶：Z = 5 |
| `pillar` | 高 5 | 圆柱 |
| `floor` | 4×4 | 地板，铺路时 Z = 0.03 |
| `stairs` | 4×4，升 2.5 | 楼梯 |
| `tower` | 直径 6.6，高 10.4 | 圆塔 |
| `tower_roof` | 高 9.6 | 尖顶，放在塔上：Z = 10.4 × 塔的 scale |
| `roof_gable` | 4 长 5 宽 | 坡屋顶，放在墙顶：Z = 5 |

墙是 4 米宽，所以 X 用 -8、-4、0、4、8 这样的数。第二层 Z = 5，第三层 Z = 10。
墙转 90 度：`"yaw": 90`。

## 拼一间房子（屋顶必须有两堵墙托着）

`roof_gable` 宽 5 米，屋脊沿 X。**不能放在单独一堵墙上**，会像一顶悬空的帽子。正确做法：前后两堵墙相距 4 米，屋顶放中间：

```json
{"piece": "wall_gate",   "at": [0, 0, 0]},
{"piece": "wall",        "at": [0, 4, 0], "yaw": 180},
{"piece": "wall_window", "at": [-2, 2, 0], "yaw": 90},
{"piece": "wall_window", "at": [2, 2, 0], "yaw": 90},
{"piece": "roof_gable",  "at": [0, 2, 5]}
```

更高大的教堂正面：门 Z=0，窗 Z=5，城垛 Z=10，两侧各一座 `tower` + `tower_roof`（见样例）。独立院墙顶上放 `battlement`，不放屋顶。

## 撒东西的规矩

- 院子和室内用 `keep_out` 圈出来，否则树会长在屋里
- 高于 60 厘米的植物和石头会自动避开镜头视线，不用你管
- 数量参考：草 8000–15000，蕨 100–300，石头 10–25，树 5–15，远处森林 60–100

## 好看的要领

1. 镜头放在人眼高度（Z = 1.7），朝向主体，`fov` 50–62
2. 前景（石头、草）、中景（主体）、远景（树、山）三层都要有
3. 主体要高低错落：门楼最高，城墙低，边塔次之
4. 每个场景 3–5 种材质，颜色相近；不要一红一绿
5. 镜头前 3 米内不要有大石头
6. 下载新材质后先看颜色：`gf polyhaven get id --surface`，打开 diff 图看一眼

## 验收

- 命令退出码 0，所有镜头打印 `shot:` 不是 `MISSING:`
- 截图里：没有灰白棋盘格（= 材质没编译好）、没有漂浮物、树有叶子、门洞通透
