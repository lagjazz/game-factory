# 官方 MCP：蓝图、材质、UI、PCG、AI

编辑器启动后，Unreal 官方 MCP 在 `http://127.0.0.1:8765/mcp`，有 55 个工具集。

## 三步用法（省 token）

```bash
gf ue5-mcp list                         # 1. 找工具集
gf ue5-mcp describe 工具集全名           # 2. 每个工具一行说明
gf ue5-mcp describe 工具集全名 工具名     # 3. 只看要用的那个的参数
gf ue5-mcp call 工具集全名 工具名 --args '{"a": 1}'
```

**不要一次把所有工具说明都读出来**，一个工具集就有上万 token。

对象参数写成：`{"refPath": "/Game/路径/名字.名字"}`。

例子：

```bash
gf ue5-mcp call editor_toolset.toolsets.skeletal_mesh.SkeletalMeshTools get_socket_names \
  --args '{"mesh": {"refPath": "/Game/Characters/Mannequins/Meshes/SKM_Manny_Simple.SKM_Manny_Simple"}}'
```

## 选哪个

| 需求 | 用 |
|---|---|
| 本指南有现成 `gf` 命令 | 用 `gf` 命令 |
| 批量操作、算数、循环 | `gf ue5-py`（02） |
| 改蓝图、动画蓝图、Niagara、UMG、PCG | MCP |
| 性能关键、每帧执行 | C++（02） |

## 规矩

- 改蓝图后必须编译，看有没有错误
- 一次只改一处，改完立刻验证
- StateTree 工具集只能读，不能改
- 编辑器只监听本机，不要对外开放端口
