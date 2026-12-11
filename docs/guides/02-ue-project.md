# UE 项目：新建、启动、运行脚本

## 新建

```bash
gf ue5-new /mnt/ai/game-factory-data/我的项目英文名 项目名
gf ue5-build /mnt/ai/game-factory-data/我的项目英文名
gf ue5-editor /mnt/ai/game-factory-data/我的项目英文名
```

- 项目名只用英文字母和数字，字母开头。
- `ue5-new` 给你：官方战斗模板 + C++ 近战模块 + Nanite/Lumen/硬件光追设置 + 官方 MCP。
- 看到 `ready: MCP http://127.0.0.1:8765/mcp` 才算启动成功。

示例项目（可直接用来学习）：`/mnt/ai/game-factory-data/ue5-aaa`。

## 编辑器只开一次

冷启动要几十秒，所以开着不关，用任务文件给它发命令。**不要**用 `UnrealEditor-Cmd -run=pythonscript` 一次次冷启动。

## 运行 Python 脚本

```bash
gf ue5-py 项目目录 脚本.py
echo 'import unreal; RESULT = unreal.SystemLibrary.get_engine_version()' | gf ue5-py 项目目录 -
```

脚本里：
- `RESULT = ...` 是返回值（必须能转 JSON）
- `ARGS` 是 `--args '{"a": 1}'` 传进来的字典
- `print()` 会出现在 `stdout`
- 可以 `import gf_ue.scene` 等现成配方（源码在 `kits/ue5-aaa/Python/gf_ue/`）

配方改完直接再跑，不用重启编辑器。

## 改 C++

源码在 `kits/ue5-aaa/Source/GameFactoryCombat/`。改完：

```bash
gf ue5-editor 项目目录 --stop
gf ue5-build 项目目录
gf ue5-editor 项目目录
```

## UE Python 必须知道的坑

| 坑 | 正确做法 |
|---|---|
| `unreal.Rotator(a, b, c)` 的顺序是 **roll, pitch, yaw** | 用关键字：`unreal.Rotator(roll=0, pitch=0, yaw=90)` |
| 单位是厘米 | 1 米 = 100 |
| 保存失败只返回 False，不报错 | 用 `from gf_ue.assets import save` |
| 不要凭记忆写 API | 先 `print([x for x in dir(unreal.类名) if '关键字' in x])` |
| 返回结果里看不到异步截图 | `shots.shoot` 立即返回，文件十几秒后才出现 |
