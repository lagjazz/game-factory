# 音效

两个来源，写在同一份清单里，**先找录音，找不到再用 AI 做**：

| 来源 | 清单里写 | 占 GPU0 |
|---|---|---|
| Sonniss 专业录音（347 个，可商用，不用署名） | `"from": "文件名里的英文词"` | 不占 |
| AI 生成（MOSS，可商用） | `"prompt": "英文描述"` | 占，先关编辑器（见 01） |
| 买来的虚幻音效包（.uasset，个人用） | `gf sfx-carve 包目录 名单.json`，见 18 | 不占 |

```bash
gf sfx-find sword metal        # 按文件名搜录音，显示长度和里面有几段
gf sfx-set kits/ue5-aaa/specs/combat_sfx.json   /mnt/ai/apps/asset-library/ready/sounds/combat   # AI 的
gf sfx-set kits/ue5-aaa/specs/recorded_sfx.json /mnt/ai/apps/asset-library/ready/sounds/combat   # 录音的
gf sfx-carve /mnt/ai/game-factory-data/sfx_src/prosound kits/web/specs/shooter_carve.json   # 从虚幻包里切出 wav（枪声）
gf sfx-carve /mnt/ai/game-factory-data/sfx_src/prosound kits/web/specs/brawler_carve.json   # 拳脚打击声（格斗）
gf sfx-carve /mnt/ai/game-factory-data/sfx_src/magicspell kits/web/specs/brawler_magic_carve.json   # 火球命中的魔法爆响（先把 Magic___Spell_Sounds_PRO.rar 的 */wav/* 解到 sfx_src/magicspell）
```

都放进资产库的 `/mnt/ai/apps/asset-library/ready/sounds/combat`（见 19；`sfx-carve` 不写目录就放这里），清单会自动合并。自动裁到起音点、峰值归一到 -3 dB。

## 用录音

```json
{"events": [
  {"id": "blade_hit_body", "from": "swing impacts", "at": "impact", "seconds": 0.7, "variants": 6},
  {"id": "blade_hit_metal", "from": ["sword slide", "metal swing hit"], "at": "impact", "seconds": 0.9, "variants": 5},
  {"id": "wind_storm", "from": "eye of the storm", "loop": true, "seconds": 40}
]}
```

- `from`：这些词必须**刚好对上一个文件**。报 `matches N sounds` 就多写一个词。多个文件写成列表
- `"at": "impact"`：**命中音必须写。** 录音前面常带挥动声，不写的话撞击会比画面晚 0.1–0.3 秒
- `"loop": true`：环境音，自动做成无缝循环，`seconds` 20–60
- 一个文件里有几段就最多切几个 `variants`

**许可证禁止把 Sonniss 的声音交给任何 AI**（训练、分析、当参考音频都不行）。只按文件名找。声音文件不进 git，也不要单独上传分享；打包在游戏里没问题。

## 用 AI 生成

```json
{"events": [
  {"id": "sword_swing", "prompt": "a heavy greatsword swinging fast through the air, sharp deep whoosh, close, dry", "seconds": 0.7, "variants": 4}
]}
```

- **提示词用英文**，结构：什么物体 + 什么动作 + 什么声音 + `close, dry`
- `variants` 至少 4，脚步 6。**同一个音连播两次就会显得廉价**
- `seconds`：挥砍 0.7，命中 0.6–0.9，脚步 0.5，倒地 1.2
- `id` 只用小写英文、数字、下划线

## 装到武器上

在 `gf ue5-moveset` 的 JSON 里：

```json
"sounds": {"manifest": "/绝对路径/sfx_manifest.json", "swing": "sword_swing", "impact": "blade_hit_body"}
```

运行时随机选一个并随机变调 ±6%。

## 禁止

- 一秒以内的音效不要做 LUFS/loudnorm，会压扁冲击力
- 背景音乐用 `gf bgm`，不要用 sfx-set
