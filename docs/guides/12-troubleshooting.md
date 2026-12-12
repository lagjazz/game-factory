# 出错怎么办

日志：`项目目录/Saved/Logs/editor.log`

```bash
grep -iE "error|failed" 项目目录/Saved/Logs/editor.log | tail -20
```

| 现象 | 原因 | 解决 |
|---|---|---|
| `GPU0BusyError` | UE 编辑器开着 | `gf ue5-editor 项目 --stop` 再试 |
| `GPU0 has ... MB free` | 有生成任务在跑 | 等它结束，不要杀 |
| `No editor has ... open` | 编辑器没开 | `gf ue5-editor 项目` |
| 任务超时、编辑器不动 | 编辑器卡死 | `--stop`（会自动强杀），再启动 |
| 截图是棋盘格 | 材质编译失败 | 日志搜 `LogMaterial`，错误就在下一行 |
| `could not save ... read-only` | 文件只读 | `chmod -R u+w 项目/Content` |
| 树没有叶子 | 半透明材质，Nanite 不支持 | 用 `gf ue5-scene` 的 models（会自动转） |
| 模型出现在离谱的位置 | 原模型轴心偏 | 同上，会自动归中 |
| 窗棂、细柱变形 | 位移太强 | `"params": {"DisplacementScale": 0.2}` |
| 旧模型还在 | 换了 glb 但名字一样 | 换个名字 |
| `has no attribute` | UE Python 没有这个 API | `print(dir(unreal.类名))` 查真名 |
| 编译失败 `Close the editor first` | 编辑器开着不能编译 | 先 `--stop` |
| 敌人站着不动 | 没有导航网格 | 用 `gf ue5-scene` 的 `gameplay` 重搭，不要手放敌人 |
| 特效看不见 | 颜色不够亮 | 白天用 30000 以上，见 09 |
| 生成的动作人悬空 | 第一帧被当成站姿 | 用 `gf motion` 产出的 FBX，不要自己转 BVH |
| `Poly Haven has nothing called` | 素材 id 是猜的 | 从报错给的 similar 里选，或看 04 的表 |
| `gf web-check` 找不到 vite、playwright | 工具没装 | `tools/install_tools.sh web` |
| 网页游戏改了没生效 | 改了 `项目/src` | 只改 `game.json`（13） |
| MCP 连不上 | 编辑器没起来 | 看日志最后 20 行 |
| `Editor not ready after 600s`，新项目 | 第一次启动在编译着色器 | `gf ue5-editor 项目 --wait 2400`；`grep "shaders left" 日志` 看进度 |
| 日志十分钟不动、CPU 为 0 | 编辑器卡在启动 | `gf ue5-editor 项目 --stop`，再启动一次 |

## 同一个错误试了 3 次还不行

停下。写清楚：做了什么、完整错误、试过什么。**不要**：改及格线、删检查、关掉门禁、换回旧方法、重装东西、杀别人的进程。

## 绝对不能杀

Strata（端口 8000）、ComfyUI、任何不是你启动的 UnrealEditor。
