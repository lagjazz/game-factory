# 光照与画面

## 只用预设

场景 JSON 里 `"lighting": "golden"`（或 `noon` `overcast` `moonlit`）。它设置一个太阳、一个天光、大气、体积云、体积雾、Lumen 高质量。

单独换光照：

```bash
echo 'import gf_ue.lighting as l; RESULT = l.setup("moonlit")' | gf ue5-py 项目目录 -
```

## 截图

```bash
echo 'import gf_ue.shots as s; s.shoot("GF_cam_hero", "/绝对路径/a.png", delay=10)' | gf ue5-py 项目目录 -
```

立即返回，约 15 秒后出文件。

## 禁止（都是以前犯过的错）

| 错误做法 | 后果 | 正确做法 |
|---|---|---|
| 加不投影的补光灯 | 物体像浮着，没体积 | 让 Lumen 自己算 |
| SceneCapture2D 单帧截图 | 全是噪点和黑斑 | `shots.shoot` |
| 关掉 Nanite | 失去凹凸位移 | 保持开启 |
| 黄昏光再用低色温灯 | 整张图变橙 | 大气已经会染色，灯用 5600K |
| 到处调曝光 | 忽明忽暗 | 只改 `lighting.py` 里的 bias |
| 室内只靠太阳 | 死黑 | 加火把点光源：30–100 candela，2000–2700K |

## 看图检查

1. 暗部能看见细节，不是纯黑
2. 亮部有细节，不是纯白
3. 物体与地面接触处有阴影
4. 主体比背景更亮或更暗，能一眼看到
