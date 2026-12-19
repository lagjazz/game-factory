# 网页游戏的新人物

只换数值或颜色，**不用读这页**，改 `game.json` 的 `fighters` 就行（13）。

**先查资产库**（`gf guide 19`）：`gf assets search knight`、`gf assets list --kind weapon`，有合适的就在 JSON 里写 `lib:` 引用，不用重做。

## 从一句话到能打的人物

每步约 1–7 分钟，GPU0 要空着。**全程用绝对路径。**

```bash
D=/mnt/ai/game-factory-data/staging/我的人物 && mkdir -p $D
# 1. 概念图。写清楚衣服、材质、颜色；结尾必须有 hands empty（空手）
gf gen2d "an undead skeleton warrior, aged bone, ragged leather tunic, rusty helmet, fantasy game enemy, hands empty" $D/c.png --mode 3d_concept_biped --seed 5
# 2. 看图：全身、双臂张开、双腿分开、空手。不对就换 --seed 重来
gf gen3d $D/c.png $D/raw.glb --kind rigged_biped
gf rig $D/raw.glb $D/rig.glb --backend mia_v2
# 3. 武器（可以直接用现成的）
gf gen2d "a rusty medieval arming sword, straight blade, vertical" $D/w.png --mode 3d_concept_prop
gf gen3d $D/w.png $D/w_raw.glb --kind hero_prop
gf weapon-prep $D/w_raw.glb $D/weapon.glb --length 1.1 --grip 0.12
```

不要给人物穿拖地长袍、大披风，绑骨会坏。武器不要画在概念图里。

## 人物 JSON

`model`、`weapon.model` 写资产库引用（`lib:...`）或自己做的文件的绝对路径。做好、看过、游戏里用上之后，用 `gf assets add` 放进资产库（见 19）。

```json
{
  "name": "skeleton",
  "model": "lib:chars/skeleton_warrior.glb",
  "height": 1.8,
  "weapon": {"model": "lib:weapons/rusty_sword.glb", "length": 1.1},
  "clips": {
    "idle": "small_idle_Standing_Idle.fbx",
    "run": "injured_walking.fbx",
    "dodge": {"fbx": "dodge_back_dodge_backward.fbx", "speed": 1.4},
    "hurt": {"fbx": "small_hit_side.fbx", "speed": 1.5},
    "death": {"fbx": "small_death_back.fbx", "speed": 1.3},
    "attack1": {"fbx": "small_slash_horizontal.fbx", "attack": true, "windup": 0.7, "recover": 0.6}
  }
}
```

- 必须有：`idle` `run` `dodge` `hurt` `death`，加至少一个 `"attack": true`；主角做 2D 游戏还要 `jump`
- `fbx` 写文件名就行，在动作库里找：`ls $GF_MIXAMO_RAW_DIR`（在 `.env` 里）
- `speed`：播放速度。`windup`：出手前留几秒前摇，**主角 0.2，敌人 0.7**（要让玩家看得见）。`recover`：收招秒数
- `hands`（徒手格斗）：`"open"` 时这个片段手不握拳（掌推、投技）；默认所有片段都握拳，出招片段手腕拉直。代码在 `factory/workers/fist.py`
- `elbows`（徒手格斗）：`"down"` 时每一帧把手肘转到胳膊下面（往外不超过 20°），拳头位置不变。直拳、勾拳、上勾拳写上，免得手肘往外翻
- `torso`（攻击）：`{"twist": 度, "lean": 度}`，上身绕竖轴转（逆时针为正，±60 以内）、向人物左边倾（±30 以内），分到三节脊椎上，起手渐入、出招时满、收招渐出（`factory/workers/torso.py`）。腰以下不动，脚不滑。拳打歪了用 twist 扭正；踢腿上身拧麻花用 twist 跟着胯转、lean 往支撑腿倾
- `timing`（徒手格斗 `hold: "fist"`，一招一击）：格斗游戏的帧数节奏。写 `"light"` `"medium"` `"heavy"` `"sweep"`，或者 `{"startup": 4, "active": 3, "hold": 2, "recovery": 8}`（60 Hz 帧）。烘焙把起手压进 startup、出招压进 active、手脚伸在外面那段压进 hold（短暂定住）、真正收回来那段压进 recovery，所以轻招干脆、重招有份量，打完一定回到架势。写了 `timing` 默认用整段动作（`speed` 不再起作用）；只有写了 `windup`/`recover` 才切头尾。不能和 `hits`、`split` 一起用。代码在 `factory/workers/timing.py`
- 连击动作用 `"split": ["attack1", "attack2", "attack3"]` 自动切成几刀
- 伤害时段不用写，自动从刀尖速度算出来

单独试：`gf web-char 人物.json 输出目录`，会打印每一招的伤害时段和攻击距离。放进游戏：把 JSON 的路径写进 `game.json` 的 `chars`。

| 报错 | 怎么改 |
|---|---|
| `wanted 3 swings, found 2` | 动作里没那么多刀，`split` 少写一个 |
| `hands do not hold one handle` | 加 `"grip_from": "greatsword_idle_great_sword_idle.fbx"` |
| `cut off at the edge` | 加 `"sprites": {"span": 5.5}` |
| `no motion called` | 文件名写错 |
| `the forearm turns about its own axis past 90°` | 前臂皮肤拧成麻花了，烘焙结果不能用。报错里会写出是哪几个动作，换掉它们，或者检查这个动作包的骨架 |

动作包的静止姿势和人物不一样也能用。比如 Unreal 动作包的静止姿势是举手护架，我们的人物是 T 字形。
烘焙器从躯干往指尖一节一节对齐：子骨头先跟着父骨头转，再补上自己那一段。前臂绕自身轴的转动挪到手腕上，前臂扭转骨分担一半，跟 Unreal 的做法一样。
所以肘部只做弯曲，不会自转。每个动作都会量一遍手臂各段的自转角，超过 90° 就报上表那条错，`gf web-build` 会停下来。

`gf web-build` 只在人物有变化时才重新烘焙：人物 JSON、烘焙代码（`web_game.BAKER` 列的几个文件）、或者它引用的模型和动作文件（路径、大小、修改时间）。同名换掉一个动作文件也会重新烘焙。

肘和膝还要再对一步合页轴（`factory/workers/hinge.py`）。只对齐骨头方向时，上臂、大腿绕自身的转动是从静止姿势推出来的。静止姿势是护架的包（Unreal 包、KB 包）会让上臂或大腿多转四分之一圈，关节位置一点不差，可皮肤上的肘、膝是往侧面折的，看着像手肘内翻、麻花腿。
所以烘焙器把上臂、大腿绕自身轴转到刚好让前臂、小腿只绕人物自己的合页轴弯（肘往前折，膝往后折，轴由人物的静止姿势算出），手和脚的朝向保持不变；手臂、腿几乎伸直时合页轴定不准，就沿用上一帧的转角。

拿枪的士兵（俯视射击）：人物 JSON 加 `"hold": "gun"`，武器用 `gf gun-prep` 做，只需要 `idle` `run` `hurt` `death`，不要 `attack`。见 `gf guide 18`。

徒手格斗（`gf guide 22`）：`"hold": "fist"`，不要 `weapon`；动作用 `lib:anims/fighting_animset_pro/`（60 帧的动捕，烘焙时按 30 帧重新取样）。
每个 `"attack": true` 的动作，烘焙器找出拳、肘、膝、脚**向外伸出**的那几帧（`factory/workers/strikes.py`，从肩、髋量；收回来的手不算），
输出 `hits: [{window, limb, reach, low}]` 和出招那只手脚的轨迹 `limbs`，每个动作还有头的高度 `head`（蹲下躲高打）。

| 写法 | 意思 |
|---|---|
| `"hits": 3` | 一个动作打三下（一二三连拳），整段保留；找不到三下就报错 |
| `"limb": "rfoot"` | 指定出招的部位：回旋踢的腿是直的、上勾拳的手不伸直，按"相对髋部的速度"找，回程不算 |
| `"trim": [0, 3.5]` | 只要前 3.5 秒（胜利动作太长） |

Fighting Animset Pro 里名字带 `_combo` 的多是一招的连接片段，不是三连击；要连击用 `KB_p_OneTwoThree`、`KB_m_OneTwo`、`KB_p_DoubleHooks`。
