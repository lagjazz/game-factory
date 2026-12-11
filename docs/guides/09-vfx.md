# 特效（Niagara）

```bash
gf ue5-vfx 项目目录 kits/ue5-aaa/specs/vfx_sparks.json
```

它复制一个引擎自带的特效，再改几个数字，存到 `/Game/GF/VFX/名字`。**不要从零搭 Niagara。**

```json
{
  "name": "NS_Sparks",
  "template": "/Niagara/DefaultAssets/Templates/Systems/DirectionalBurst",
  "remove": ["LocationBasedRibbon"],
  "set": {"DirectionalBurst": {"SpawnBurst_Instantaneous.Spawn Count": 48,
                               "InitializeParticle.Color": [60000, 20000, 4000, 1]}}
}
```

- `remove`：不要的发射器
- `set`：`发射器 → 模块.输入 → 值`。名字写错时，报错会列出可用的名字
- 模板：`DirectionalBurst`（朝一个方向喷，火花）、`RadialBurst`（四散）、`SimpleExplosion`（爆炸）

## 颜色必须用真实亮度

| 光照 | 发光颜色的最大值 |
|---|---|
| `noon` `golden` `overcast`（白天） | 30000–60000 |
| `moonlit`（夜晚） | 5–50 |

写 1–10 的话，白天**完全看不见**：太阳比它亮几万倍。夜晚写 60000 会整屏发白。

## 挂到武器上

动作 JSON（05）的 `weapon` 里写 `"impact_vfx": "/Game/GF/VFX/NS_Sparks"`。顺序：**先 `ue5-vfx`，后 `ue5-moveset`**。重跑 `ue5-vfx` 会重建特效，所以之后必须再跑一次 `ue5-moveset`。

## 好的打击特效

时长 0.1–0.4 秒，朝挥刀方向喷，不是球形。禁止整屏闪白、到处发光。
