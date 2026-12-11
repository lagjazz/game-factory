# 2D 横版游戏

先读 13。完整例子：`kits/web/specs/2d.json`。

![例子](img/web_2d.jpg)

本地 LLM 只看这些指南做的：

![雪村](img/web_llm_2d.jpg)

## 关卡（单位：米）

```json
"level": {
  "start": [2, 0],
  "goal": 86,
  "ground": [[0, 18, 0], [20.5, 38, 0], [38, 50, 1.2]],
  "platforms": [[25, 29, 2]],
  "enemies": [{"fighter": "skeleton", "x": 12}],
  "lights": [{"x": 8, "z": 2.2, "radius": 3}],
  "healOnKill": 12
}
```

- `ground`：`[左, 右, 顶面高度]`。两段之间空着就是坑。坑最宽 3.2 米，台阶最高 1.7 米
- `platforms`：能从下面跳上去的平台，`[左, 右, 高度]`。高度比地面高 1.8–2 米
- `goal`：终点 x。**敌人全杀光**并走到这里才算赢
- 长度：60–120 米是一关

## 画面

```json
"art": {
  "sky": "#1a1d24",
  "layers": [
    {"prompt": "misty ancient dead forest at dawn, distant ruined abbey, side scrolling game background", "depth": 0.06},
    {"prompt": "a dense row of tall dark bare trees standing side by side, side view", "depth": 0.25},
    {"prompt": "a row of broken gothic stone arches, side view", "depth": 0.5, "scale": 0.8}
  ],
  "ground": {"block": "rock_wall_08", "top": "forrest_ground_01"},
  "pictures": {"torch": {"prompt": "a tall iron standing brazier torch with burning fire, side view", "height": 2.3}},
  "props": [{"picture": "torch", "x": 8}, {"picture": "torch", "x": 30, "flip": true}]
}
```

- `layers`：从远到近，3 层最好。第一层是整张背景；后面的是**透明图**，只描述"一排东西"（树、拱门、柱子），不要描述天空和地面
- `depth`：移动速度，远 0.05，中 0.25，近 0.5
- `ground`：两个扫描材质，`block` 是地块本身，`top` 是表面。用 `gf polyhaven search textures 关键词` 找，或从这里选：石 `rock_wall_08` `medieval_blocks_03`，砖 `castle_brick_01` `red_brick_03`，林地 `forrest_ground_01`，雪 `snow_02`，沙 `sand_01`，泥草 `brown_mud_leaves_01`，卵石 `cobblestone_floor_08`，木 `weathered_brown_planks`
- `pictures`：物件图，`height` 是真实高度（米，人高 1.8）：灯笼 0.5，墓碑 1.1，火把 2.3，船 2.5，大树 6.5。`props` 摆放它们，`"front": true` 表示挡在人物前面（只用于草这种矮的）
- 提示词写**英文**，结尾加 `side view`。画过的图存在 `项目/art/`，不满意就删掉那张再跑，或加 `"seed": 7`

## 看截图检查

1. 人物和背景分得开吗？背景要比人物**更暗或更淡**
2. 同一个物件别挨着放两次，中间隔 10 米以上，或者用 `flip`
3. 每 15 米要有一处灯光或大物件，别全是空地
