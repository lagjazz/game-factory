# 建模：什么东西用什么方法

## 先选方法

| 物体 | 方法 | 不要用 |
|---|---|---|
| 建筑、墙、门、屋顶 | 图生 3D（正在打磨，见下面“图生 3D 道具”），或模块化套件（04） | |
| 树 | `gf tree`（在 Blender 里长出来，几秒一棵，不用 GPU） | 图生 3D（树冠成片，长不出叶子） |
| 草、岩石、灯、家具 | `gf polyhaven`（扫描实物），或图生 3D | |
| 武器 | 图生 3D → `gf weapon-prep` | 手调角度 |
| 怪物、雕像、奇特道具 | 图生 3D → 质检 | |
| 人形角色 | 图生 3D → `gf rig`，或直接用 UE 的 Manny | |

## 图生 3D 道具

先关编辑器（见 01）。

```bash
gf gen2d --help                      # 先画一张参考图：单个物体、正面、纯色背景、光线均匀
gf gen3d 参考图.png 输出.glb --kind prop
gf asset-qa 输出.glb                 # 金属物体加 --metallic
```

**一次做好几样**：先把每样写成一行 `名字|一句话描述`，放进一个文本文件，让 `gf concepts` 每样画两张（两个随机种子），拼成一张 `sheet.png` 来挑：

```bash
cat > 清单.txt <<'END'
# 一行一样：名字|描述
walker|giant six legged mech spider with a cannon on its back
hover|heavy hover tank with glowing fans
END
gf concepts 清单.txt 概念图目录 --seeds 11,23 --prefix "isolated game asset, three-quarter view, plain light grey background,"
# 看 概念图目录/sheet.png，每样挑一张：整个物体都在画面里、背景干净、不太细长
gf gen3d --kind hero_prop 概念图目录/walker_23.png walker.glb   # 一次一个，GPU0
gf look walker.glb walker_look.png                               # 正面、右、后、左、顶五个方向
```

**放进游戏的道具先减面**：`gf prop-prep 原始.glb 道具.glb --tris 8000`（图生 3D 出来有十几万面、几十 MB；减到几千面、贴图 1024 webp，几百 KB，看起来几乎一样）。

**每个生成或转换过的模型都要 `gf look` 看一遍**：有没有缺块、贴图在不在（全白 = 贴图丢了）、正面是不是朝 -y（第一格是正面）、打印的 `size` 米数和 `tris` 对不对。几张图要并排比较就用 `gf sheet 输出.png 图1.png 图2.png ...`。

`gf asset-qa` 必须 PASS。它检查：

| 检查 | 及格线 | 不及格的后果 |
|---|---|---|
| 法线 | 平面着色面 < 50% | 表面一格一格 |
| UV 碎片 | 每千面 < 120 块 | 满是接缝 |
| UV 覆盖率 | > 35% | 贴图全糊 |
| 贴图 | ≥ 1024，有法线贴图 | 没细节 |
| 金属度 | 非金属物体金属面 < 5% | 石头发黑 |

**FAIL 时按它打印的 `FIX` 做**，不要改及格线。

手动修一个旧模型：

```bash
gf uv-prep 原始高模.glb 低模.glb --faces 60000
gf normal-bake 原始高模.glb 低模.glb 成品.glb
```

## 树：`gf tree`

图生 3D 做不出树冠（上千片叶子中间有空隙，没有“表面”），所以树是长出来的：吸引点撒在树冠形状里，树枝朝它们长（空间殖民算法），树皮是管子，叶子是带透明边的卡片，三种绿色。

```bash
gf tree 树.glb --preset street --seed 3 --preview 树.png      # 预设：street 行道树 / park 大树 / scrub 废墟里的歪树 / pine 松树
gf tree 树.glb --preset park --set '{"height_m": 12, "density": 1}'   # 改参数，名字见 factory/workers/tree_worker.py 的 NAMES
```

换 `--seed` 是同一种树的另一棵。叶子要茂盛就让 `density` 在 0.9 以上。看过 `--preview` 的图再 `gf assets add --kind prop`。

## 武器

```bash
gf weapon-prep 剑.glb 剑_canon.glb --length 1.30 --grip 0.20
```

之后：原点在握把，刀刃朝 +Z（UE 里向上），长度 1.30 米。
参考长度：单手剑 0.95，大剑 1.30，战斧 1.20，匕首 0.40，长枪 2.00。

## 自己写 Blender 模块

套件脚本：`factory/workers/modkit_blender.py`。加一个新构件 = 写一个函数 + 在 `PIECES` 里加一行。规则：

- 单位米；原点在底面中心；正面朝 **-Y**；宽度是 4 的倍数
- 用现成积木：`box()` `lathe()`（圆的）`panel()`（带洞的墙）`moulding()`（线脚）
- 最后一个参数选材质槽：`WALL` `TRIM` `ROOF`
- 不用管 UV 和倒角，`finish()` 会自动做（UV 按米展开，材质才能无缝拼接）
- 改完跑 `gf modkit 输出目录`，看打印的 `size_m` 对不对

写 Blender Python 时：无界面运行用 `blender -b`；节点按 `type` 找不按名字找；顶点很多时用 `foreach_get` + numpy，**不要用 Python 循环遍历顶点**（百万顶点会卡死）。
