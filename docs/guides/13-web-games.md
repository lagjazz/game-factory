# 2D / 2.5D / 浏览器 3D 游戏：总流程

**做塔防直接读 17**，本页不用看。

三种游戏，同一套流程：**只写一个 `game.json`，跑一条命令。** 不写代码。

| 类型 | 是什么 | 再读 |
|---|---|---|
| `2d` | 横版动作，平台跳跃 | 14 |
| `2.5d` | 斜俯视，像素感人物站在真实 3D 场景里 | 15 |
| `3d` | 第三人称，电脑和手机浏览器直接玩 | 15 |

## 流程

```bash
P=/mnt/ai/game-factory-data/projects/我的游戏
gf web-new $P --kind 2d       # 1. 得到一份能玩的完整例子
# 2. 改 $P/game.json（先只改标题、敌人位置，确认能跑，再改别的）
gf web-check $P               # 3. 构建 + 机器人通关 + 真浏览器测试 + 截图
# 4. 看 $P/shots/ 里的截图。不好看就改 game.json，回到 3
```

`"ok": true` 才算完成。第一次要烘焙人物（2d 约 4 分钟，2.5d 约 20 分钟，3d 约 1 分钟），以后只要人物没变就几十秒。**GPU0 要空着**（见 01）。

自己玩：`gf web-serve $P`，手机或别的电脑玩加 `--lan`，端口被占用就加 `--port 8092`。服务器不让浏览器缓存（改完刷新就是新版），并把玩家浏览器发来的卡顿记录追加到 `$P/perf.log`：显卡型号、准备好用了几秒、每 5 秒的帧率、超过 200 ms 的卡帧（卡的那一帧新编了几个着色器、传了几张贴图）、最慢的加载文件。`?noperf` 关掉记录。发布：把 `$P/dist` 整个文件夹传到任何网站空间。

## 三条禁令

1. **不要改 `$P/src`**。每次构建都会从工厂重新复制，改了会丢。要改的都在 `game.json`。
2. **不要用 AI 一帧帧画人物动作**。每帧长得不一样，而且剑的位置对不上命中判定。人物动作一律来自 3D 烘焙（见 16）。
3. **不要加"距离够近就算打中"**。命中只认刀刃碰到身体。

## game.json：三种类型共用的部分

```json
{
  "kind": "2d",
  "title": "骨林",
  "heroName": "流浪骑士",
  "intro": "穿过骨林，到达光柱。",
  "chars": {"knight": "kits/web/chars/knight.json", "skeleton": "kits/web/chars/skeleton.json"},
  "player": "knight",
  "fighters": {
    "knight": {
      "char": "knight", "hp": 120, "speed": 5.2,
      "attacks": [{"clip": "attack1", "damage": 18, "knock": 3, "hitstop": 0.06}],
      "heavy": {"clip": "heavy", "damage": 45, "knock": 9, "hitstop": 0.12}
    },
    "skeleton": {"char": "skeleton", "hp": 60, "speed": 2.3, "aggro": 12, "cooldown": 1.5,
                 "attacks": [{"clip": "attack1", "damage": 12}]}
  },
  "level": { }
}
```

现成的人物（**没让你做新人物就直接用**）：

| 人物 | 攻击 `clip` 只有这些 |
|---|---|
| `kits/web/chars/knight.json` | `attack1` `attack2` `attack3` `heavy` |
| `kits/web/chars/skeleton.json` | `attack1` `attack2` |

`chars` 是**长相和动作**，`fighters` 是**数值**。同一个长相可以做出几种敌人：

| 键 | 意思 | 常用值 |
|---|---|---|
| `hp` | 血量 | 主角 100–150，小兵 40–70，头目 120–250 |
| `speed` | 米/秒 | 主角 5，小兵 2–3 |
| `attacks` | 主角：连击顺序；敌人：随机选一个 | |
| `damage` `knock` `hitstop` | 伤害、击退、顿帧秒数 | 轻 15/3/0.06，重 45/9/0.12 |
| `aggro` | 敌人几米外发现玩家 | 9–14 |
| `cooldown` | 敌人两次攻击间隔秒数 | 1.1–2 |
| `armor` | `true`：出招时不会被轻击打断 | 头目用 |
| `scale` `tint` | 放大、染色 | `1.25`，`"#ff9a80"` |

`level` 里可选：`healOnKill`（杀一个回多少血），`maxAttackers`（同时几个敌人出招，默认 2，别超过 3）。

声音已经配好（挥砍、命中、脚步、骷髅叫声、风声），**不用写**。想换：`"sounds": {"ambience": "campfire", "hit": "wood_hit"}`，名字在 `/mnt/ai/apps/asset-library/ready/sounds/combat`（`gf assets list --kind sound`）；不要某个声音就写 `null`（敌人是活人时写 `"alert": null, "cry": null`）。键：`swing hit hurt step fall dodge alert cry ambience music`。

## 门禁报告怎么看

`games` 是机器人打 5 局的结果。**赢 2–4 局最好**：全赢太简单，全输太难。

| 报错 | 怎么改 |
|---|---|
| `the bot lost every game` | 加主角 `hp`，减敌人 `damage`，加 `healOnKill` |
| `the player was never hit` | 加敌人 `speed`、减 `cooldown`、多放敌人 |
| `the bot got stuck near [x, y]` | 那里被挡住了，挪开东西或敌人 |
| `no enemy ever attacked` | 加 `aggro` |
| `45 fps` | 减少 `scatter` 的 `count` |
| `is not an attack of` | `clip` 名字写错，报错里有可用的名字 |
| `gap ... the hero can jump 3.2 m` | 坑太宽，改 `ground` |
| `error:` / `console:` | 先再跑一次 `gf web-check`；还在就原样报告给用户 |

## 好游戏的节奏

1. 开头 10 秒：一个敌人，让玩家学会打
2. 中间：两个敌人一起，或者换地形
3. 结尾：一个头目加一两个小兵

别一上来就放五个敌人。
