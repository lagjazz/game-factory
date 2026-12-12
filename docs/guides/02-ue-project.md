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
- **新项目第一次启动要编译几千个着色器，10 到 30 分钟**，用 `gf ue5-editor 项目 --wait 2400`。以后启动只要一两分钟。
  进度看日志：`grep "shaders left" 项目/Saved/Logs/editor.log | tail -1`。

示例项目（可直接用来学习）：`/mnt/ai/game-factory-data/ue5-aaa`。

## 引擎

- 版本 **UE 5.9**，从源码编译，在 `/mnt/ai/apps/UE_5.9_src`。`gf doctor` 里能看到。
- 版本和目录只写在 `factory/config.py` 的 `UE_VERSION`、`UE_DIR` 两行。别的地方不要写死版本号（`tests/test_ue_version.py` 会查）。
- 用 `GF_UE5_ROOT=别的引擎目录` 可以临时换引擎。
- `gf ue5-verify` 导入检查用的小项目是 `/mnt/ai/game-factory-data/ue59-import`，会自动建。
- 网页游戏不用 UE（见 13）。UE 5.9 的网页导出试过能用，但包大、画质只有手机档，没接进 gf。

### 将来换新版本（例如 5.10）

1. 克隆源码：`git clone --depth 1 --branch 5.10.0-release git@github.com:EpicGames/UnrealEngine.git /mnt/ai/apps/UE_5.10_src`
2. 在里面跑 `./Setup.sh`、`./GenerateProjectFiles.sh`，再编译（约 2 小时，限 8 个并行，免得挤 Strata）：
   `Engine/Build/BatchFiles/Linux/Build.sh -Target="UnrealEditor Linux Development" -Target="ShaderCompileWorker Linux Development" -Target="UnrealPak Linux Development" -MaxParallelActions=8`
3. 改 `factory/config.py` 的两行，跑 `pytest tests`。
4. 按本指南新建一个项目，`ue5-build`、`ue5-editor`，再跑一遍 04 的 `gf ue5-scene` 和 11 的检查，全过才算换好。
5. 旧项目：`gf ue5-upgrade 项目目录`（改 `.uproject` 的引擎版本、改新引擎换了名的设置，再编译）。

## 旧项目换到现在的引擎

```bash
gf ue5-upgrade 项目目录
```

退出码 0 才算好。之后照常 `gf ue5-editor`；第一次启动要重新编译着色器（见上）。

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
