# Game Factory：给 AI 的说明

你在一台本地机器上做 3D 游戏。**开工前先运行：**

```bash
gf guide 00
```

然后读任务对应的指南（`gf guide` 看列表）。指南里的命令都真实可用，照着做；不要自己发明流程。

最重要的三条：

1. UE 5.9 是主线（`/mnt/ai/apps/UE_5.9_src`，源码编译，见 `gf guide 02`）；2D、2.5D、浏览器和手机游戏用 `gf web-new`（`gf guide 13`；塔防看 `gf guide 17`，俯视射击看 `gf guide 18`，第一人称射击看 `gf guide 21`，俯视格斗看 `gf guide 22`），网页一律用 Three.js，不用 UE 的网页导出。
2. 绝不停止 Strata（GPU1，端口 8000）；GPU0 一次只做一件事。
3. 门禁命令退出码不为 0，就是没完成。
4. 做 3D 动作/射击游戏前，必须通读 `docs/VFX_AND_COMBAT_JUICE_SPEC.md`（打击爽感与爆头标准）和 `docs/WEB_FPS_AND_QUALITY_LESSONS.md`（绑骨动作、`gait.js`+`FootLock` 消除滑步、真实 PBR 与 `ready/sounds/combat/` 音效硬红线）。做格斗、清版、动作 RPG，再加读 `docs/guides/23-action-game-playbook.md`（`gf guide 23`）：动态场景、动作、打斗节奏的开发准则和犯过的错。
5. 找素材顺序：先查成品库 `gf assets search <词>`；没有再查 `/mnt/mybook/Assets` 原始素材索引 `gf raw find <中/英文词>`（更新索引：`gf raw index`）；提取转换后用 `gf assets add` 入成品库供其他游戏共用。

改工厂代码：先写测试（`tests/`），跑 `/mnt/ai/game-factory-data/.venv/bin/python -m pytest tests -q`；不经用户同意不要 commit。
