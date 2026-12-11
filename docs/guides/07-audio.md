# 音效

先关编辑器（占 GPU0，见 01）。

```bash
gf sfx-set kits/ue5-aaa/specs/combat_sfx.json /mnt/ai/game-factory-data/staging/我的音效
```

引擎：MOSS-SoundEffect v2（Apache-2.0，48 kHz，可商用）。每个约 5–10 秒。自动裁到起音点、峰值归一到 -3 dB。

## 写清单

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
"sounds": {"manifest": "/绝对路径/sfx_manifest.json", "swing": "sword_swing", "impact": "sword_hit_armor"}
```

运行时随机选一个并随机变调 ±6%。

## 禁止

- 一秒以内的音效不要做 LUFS/loudnorm，会压扁冲击力
- 背景音乐用 `gf bgm`，不要用 sfx-set
