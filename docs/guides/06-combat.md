# 战斗：真实命中与打击感

## 原理

C++ 组件 `GFMeleeComponent` 每帧扫过刀刃走过的空间。**刀刃碰到身体才算命中**，一次挥砍对同一目标只打一次。没有"距离够近就算"的后门，也不许加。

命中时自动：扣血（`TakeDamage`）、双方顿帧、击退、粒子、随机音效、镜头抖动。

## 门禁：命中测试

```bash
gf ue5-hittest 项目目录 /Game/GF/Anim/Manny/AM_gs_combo --near 180 --far 600
```

它在真正的游戏模式里打两次：近处必须打中，远处必须打空。`"ok": true` 才算过。

- 近处打不中：改小 `--near` 试 130；还不中就检查武器是否装上、伤害窗口对不对
- 远处打中了：**有假命中，严重错误**

## 调手感：改武器数据，不改代码

`/Game/GF/Weapons/武器名/DA_武器名`：

| 属性 | 轻武器 | 大剑 | 战锤 |
|---|---|---|---|
| `hitstop`（秒） | 0.04 | 0.08 | 0.12 |
| `knockback` | 150 | 350 | 600 |
| `blade_radius`（厘米） | 3 | 5 | 10 |
| `damage` | 0.5 | 1.0 | 1.5 |

模板敌人血量 3，大剑三刀死。

```bash
echo 'import unreal
from gf_ue.assets import save
d = unreal.load_asset("/Game/GF/Weapons/GS/DA_GS")
d.set_editor_property("hitstop", 0.10)
save(d)' | gf ue5-py 项目目录 -
```

## 伤害窗口

自动窗口 = 右手速度超过峰值一半的时段。想手动就在动作 JSON 里写 `windows`，重跑 `gf ue5-moveset`。

## 受击反应

监听组件的 `OnMeleeHit`，里面有 `Side`（Front/Back/Left/Right）和 `BladeVelocityDir`。按 `Side` 播不同受击动作，按 `BladeVelocityDir` 喷血和击退。**不要**所有方向播同一个动作。

## 好战斗的节奏

前摇 0.25–0.5 秒（玩家看得到）→ 伤害窗口 0.1–0.4 秒 → 后摇 0.3–0.6 秒（可被惩罚）。重击前摇更长。
