# 2.5D 和浏览器 3D 游戏

先读 13。完整例子：`kits/web/specs/3d.json`、`kits/web/specs/2.5d.json`。

3d：![3d](img/web_3d.jpg)

2.5d：![2.5d](img/web_25d.jpg)

本地 LLM 只看指南和样例做的：![修道院](img/web_llm_3d.jpg)

`2.5d` 和 `3d` 的 `game.json` 一模一样，只有 `kind` 不同。所以**先做 `3d`（烘焙快），好了再改成 `2.5d`**。

## 关卡（单位：米）

```json
"level": {
  "start": [0, -17, 90],
  "arena": [-14, -22, 14, -1],
  "waves": [
    [{"fighter": "skeleton", "at": [-3, -8]}, {"fighter": "skeleton", "at": [3, -6]}],
    [{"fighter": "captain", "at": [0, -3]}]
  ]
},
"scene": "kits/ue5-aaa/specs/castle_court.json"
```

- `start`：`[x, y, 朝向角度]`。90 = 朝 +y
- `arena`：`[x0, y0, x1, y1]`，走不出去的范围。地面是平的
- `waves`：一波杀光才来下一波。全杀光就赢

## 场景：和 UE 用同一份 JSON

`scene` 就是 04 讲的场景 JSON（路径，或者直接写在里面）。**同一份文件，`gf ue5-scene` 能搭 UE 关卡，这里能搭浏览器关卡。** 建筑、材质、散布、灯光写法全看 04。

墙、塔、树会自动挡住人；城门中间能走。模型会自动减面、压缩。

**新场景一律从 `castle_court.json` 改起，不要从空白写**：它的 `floor` 石板路、`ground`、`scatter`（草、蕨、石头、树、远处森林）、`cameras` 全部留着，只改 `pieces` 的布局、材质 id 和灯光。删掉这些，场地就会光秃秃的。

围成院子的侧墙（城垛要跟墙同一个 `yaw`）：

```json
{"piece": "wall", "at": [-14, -20, 0], "yaw": 90, "repeat": {"count": 5, "step": [0, 4, 0]}},
{"piece": "battlement", "at": [-14, -20, 5], "yaw": 90, "repeat": {"count": 5, "step": [0, 4, 0]}}
```

墙里面的树和石头要用 `props` 亲手放在墙根（离墙 2 米）；`scatter` 的树种在墙外，高过墙头才看得见。`keep_out` 只圈打斗的中间，别把整个院子圈掉，否则没有草。

`lighting`：`noon` `golden` `overcast` `moonlit`。2.5d 推荐 `moonlit` 加几盏灯，3d 推荐 `golden`。

## 看截图检查

1. 打斗的地方空旷吗？玩家周围 4 米内别放树和石头（用 `keep_out`）
2. 主体（城门、塔）在画面中间偏上吗？
3. 背后有没有空荡荡的地平线？四周放树（`scatter`）挡住
4. 2.5d 镜头从南往北看（+y 是画面深处），所以高的建筑放在 y 大的一边，别放在玩家南边，会挡镜头
