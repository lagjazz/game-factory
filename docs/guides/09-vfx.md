# 特效（Niagara）

官方 MCP 有 Niagara 工具集。**没有现成配方，以下流程尚未完整验证**，小步走，每步截图。

```bash
gf ue5-mcp list | grep -i niagara
gf ue5-mcp describe 工具集全名              # 每个工具一行
gf ue5-mcp describe 工具集全名 工具名        # 看参数
gf ue5-mcp call 工具集全名 工具名 --args '{"参数": "值"}'
```

最稳的办法：**复制引擎自带的 Niagara 系统再改参数**，不从零搭。

```bash
echo 'import unreal
RESULT = [a for a in unreal.EditorAssetLibrary.list_assets("/Niagara/DefaultAssets/Templates", True)]' | gf ue5-py 项目目录 -
```

把做好的系统挂到武器：

```bash
echo 'import unreal
from gf_ue.assets import save
d = unreal.load_asset("/Game/GF/Weapons/GS/DA_GS")
d.set_editor_property("impact_vfx", unreal.load_asset("/Game/GF/VFX/NS_Hit"))
save(d)' | gf ue5-py 项目目录 -
```

## 好的打击特效

- 时长 0.1–0.4 秒，瞬间爆开、快速消失
- 朝 `BladeVelocityDir` 方向喷，不是球形
- 金属 = 火花；肉体 = 深色液滴；石头 = 碎屑和灰
- 最亮处只有 1–2 帧
- 禁止：整屏闪白、到处发光、每次一模一样
