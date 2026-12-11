# GPU 使用规则

| GPU | 谁在用 | 规则 |
|---|---|---|
| GPU1 | Strata 本地大模型（端口 8000） | 永远不要动 |
| GPU0（24 GB） | 其他一切 | 排队，一次一个 |

## GPU0 上互斥的三类工作

| 工作 | 显存 | 命令 |
|---|---|---|
| A. UE 编辑器 | 约 6–12 GB | `gf ue5-editor` |
| B. 生成模型/图片 | 约 10–20 GB | `gf gen3d` `gf gen2d` `gf asset-build` |
| C. 生成音效/音乐 | 约 15 GB | `gf sfx-set` `gf bgm` |

从 A 换到 B 或 C：

```bash
gf ue5-editor /mnt/ai/game-factory-data/你的项目 --stop
```

从 B 或 C 换回 A：等命令结束，再：

```bash
gf ue5-editor /mnt/ai/game-factory-data/你的项目
```

原因：编辑器和扩散模型同时跑时，编辑器曾经永久卡死。工厂会检查并报 `GPU0BusyError`，这是保护，不是故障。**不要绕过它。**

## 不占 GPU、随时可跑

`gf modkit`、`gf uv-prep`、`gf normal-bake`、`gf asset-qa`、`gf weapon-prep`、`gf polyhaven`、`gf ue5-build`（需关编辑器）。
