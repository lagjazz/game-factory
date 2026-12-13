# Game Factory：给 AI 的说明

你在一台本地机器上做 3D 游戏。**开工前先运行：**

```bash
gf guide 00
```

然后读任务对应的指南（`gf guide` 看列表）。指南里的命令都真实可用，照着做；不要自己发明流程。

最重要的四条：

1. UE 5.9 是主线（`/mnt/ai/apps/UE_5.9_src`，源码编译，见 `gf guide 02`）；2D、2.5D、浏览器和手机游戏用 `gf web-new`（`gf guide 13`；塔防看 `gf guide 17`，俯视射击看 `gf guide 18`），网页一律用 Three.js，不用 UE 的网页导出。
2. 绝不停止 Strata（GPU1，端口 8000）；GPU0 一次只做一件事。
3. 建筑用模块化套件 + 扫描材质（`gf ue5-scene`），不用图生 3D。
4. 门禁命令退出码不为 0，就是没完成。

改工厂代码：先写测试（`tests/`），跑 `/mnt/ai/game-factory-data/.venv/bin/python -m pytest tests -q`；不经用户同意不要 commit。
