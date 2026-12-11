# 人物动作与持武器

效果：![双手持剑](img/greatsword_grip.jpg)

## 一条命令

```bash
gf ue5-moveset 项目目录 kits/ue5-aaa/specs/greatsword.json
```

它会自动：导入 Mixamo FBX → 重定向到 UE 的 Manny → 算出武器握法 → 双手武器把左手按到剑柄上 → 给攻击动作加伤害窗口 → 装配武器和音效 → 输出质检报告。

**报告 `"ok": true` 才算成功。** `problems` 里写了哪里不对。

## JSON 说明

| 字段 | 意思 |
|---|---|
| `two_handed` | 双手武器填 true |
| `grip_from` | 用哪个动作算握法。**选攻击动作**，双手握得最紧 |
| `off_hand_cm` | 左手在剑柄哪里，-14 = 右手下方 14 厘米 |
| `weapon.glb` | 必须先经过 `gf weapon-prep`（见 03） |
| `weapon.sounds` | 音效清单（见 07），可省略 |
| `equip` | 给哪些角色蓝图装上 |
| `clips[].attack` | 攻击动作填 true，会自动加伤害窗口 |
| `clips[].root_motion` | 会走动的动作 true（默认）；原地动作（待机、受击）false |
| `clips[].two_handed` | 该动作不用双手握（如死亡）填 false |
| `clips[].windows` | 手动指定伤害窗口 `[[开始秒, 结束秒]]`，省略则自动 |

Mixamo 动作库：`/home/tony/workspace/sweethome/backend/atelier/_motionlib/mixamo/raw/`（114 个 FBX）。

| `clips[].upper_from` | 上半身用另一个动作（写在它前面的）。把空手跑变成持剑跑 |
| `locomotion` | `{"idle","walk","run","combo"}` 各填一个动作名。自动接好待机、行走、跑步和连击 |

`locomotion` 里的 walk 和 run 要 `"root_motion": false`。

## 做完必须检查

```bash
gf ue5-walktest 项目目录 --shots 图片目录
```

角色会自己跑一段，再按三下攻击。退出码 0 才算完成。

| 数据 | 及格 |
|---|---|
| `slide_ratio` 脚底打滑比例 | ≤ 0.2 |
| `foot_lift_cm` 抬脚高度 | > 5 |
| `combo_sections` | 至少 3 段 |

## 动作库里没有？用文字生成

```bash
gf ue5-editor 项目目录 --stop                    # 先让出 GPU0
gf motion "A person limps forward holding their side" 输出目录 --seconds 4
```

英文描述，4 分钟左右，给 3 个版本，选最好的填进 `clips[].fbx`。适合走路、手势、受伤、倒地这类**日常动作**。**攻击动作仍用 Mixamo**：生成的挥砍太慢没力气。

## 报告怎么看

| 数据 | 及格 | 不及格怎么办 |
|---|---|---|
| `grip.hands_agree` | > 0.75 | `grip_from` 换一个动作 |
| `bake.gap_after_cm` | < 3 | 调 `off_hand_cm`，如 -10 或 -18 |
| `planted_slide_cm_s_median` | < 15 | 脚打滑；换动作 |
| `pelvis_height_range_cm` | 走跑攻击 > 1 | 等于 0 说明重心没动，动作僵硬 |

## 为什么这么做（不要改回去）

- **root_motion 关掉会怎样**：人物模型会滑离自己的碰撞体。
- **手调武器旋转会怎样**：换个角色就错。握法是从手指骨骼算出来的。
- **左手不烘焙会怎样**：Manny 的肩比 Mixamo 窄，左手离剑柄 17–21 厘米。

- **root 骨骼必须在地面**：Mixamo 没有 root，重定向后 root 在髋部，一锁就下沉。`gf_ue/rootfix.py` 会修。
- **连击检查点必须早于淡出**：否则按键永远接不上，挥砍也会被截短。
- **在独立窗口里试玩**：在编辑器视口里结束试玩可能让 UE 崩溃。

## 现状与限制

- 装配后的攻击蒙太奇：`/Game/GF/Anim/Manny/AM_名字`
- `gf ue5-hittest` 只播放连击的第一段；后面几段由 `gf ue5-walktest` 检查能否接上。
- 跳跃仍用 UE 模板的空手动作。
- 敌人也能用：把敌人蓝图写进 `equip`，用 `tint` 换颜色。
