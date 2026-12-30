# 资产库：做好的模型和声音，所有游戏共用

**先在库里找，找不到再做。** 做好的东西放进库，下一个游戏直接用。

库在 `/mnt/ai/apps/asset-library`（不进 git，大部分是买的）：

| 目录 | 放什么 |
|---|---|
| `ready/` | **做好的、游戏能直接用的**：`chars/` 人物（Mixamo 骨骼）、`guns/` 枪（已摆正、真实长度）、`weapons/` 刀剑、`sounds/combat/` 音效集、`previews/` 预览图、`catalog.json` 每件一张卡片 |
| `polyhaven/` `military/` `generated/` `vfx/` `sonniss/` … | 原料（下载的、生成的），gf 命令自己会去读 |

买来的原始包在 `/mnt/mybook/Assets`，不搬；`staging/` 是草稿区，**不要在游戏里引用 staging 的路径**。

## 找

```bash
gf assets list --kind gun            # 全部枪（char gun weapon prop vehicle building sound texture effect）
gf assets search soldier masked      # 每个词都要对上：名字、标签、说明、来源
gf assets search rifle --json        # 给程序读
gf assets where lib:guns/shotgun_1.glb
```

每行显示：引用、尺寸（米）、三角面数、许可。预览图在 `ready/previews/<名字>.png`，用之前看一眼。

## 用：在 JSON 里写 `lib:` 引用

```json
"model": "lib:chars/scifi_jeremy.glb",
"weapon": {"model": "lib:guns/automatic_gun_5.glb", "length": 0.75}
```

人物 JSON（`gf web-char`、web 游戏的 `chars`）、射击游戏的 `weapons.*.model`、UE 的 `gf ue5-moveset` 规格都认 `lib:`。声音不用写路径：游戏按名字从 `sounds/combat` 里挑（见 07、13、17）。

## 放进去（做好、看过之后）

```bash
gf look 做好的.glb /tmp/look.png                       # 先看：完整、有贴图、朝向对、尺寸对
gf assets add 做好的.glb --kind gun --name shotgun_5 \
  --license bought --source "PBR Weapons Pack Low Poly via gf gun-prep" \
  --tag shotgun --tag sci-fi --note "shotgun, 1.0 m" --set length_m=1.0
gf assets check                                         # 门禁：卡片和文件一一对应
```

- `--name` 小写字母、数字、下划线；重名会拒绝，真要换加 `--force`。
- 一个文件夹（一套声音、一套动作）也能放：`--kind sound` / `--kind anim`；用里面的文件写 `lib:anims/包名/子目录/某个.fbx`。
- **许可必须如实写**（可以写多个 `--license`）：

| 许可 | 意思 |
|---|---|
| `bought` | 买的包：个人用；文件不能提交、上传、公开 |
| `cc0` | 公共领域，随便用 |
| `royalty-free` | Sonniss 录音：游戏里可以用，不用署名 |
| `ai-made` | 生成式 AI 做的：游戏公开发布时按各平台规定申报 |
| `mixamo` | Mixamo 动作：游戏里可以用，不能单独分发文件 |
| `own` | 我们自己用代码或手工做的 |

- 含 Sonniss 录音的加 `--no-ai`：**这些文件不许交给任何 AI 模型**（听、分析、生成都不行）。

## 买来的 Unity 包（.unitypackage）→ 库

```bash
gf unity-extract 包.unitypackage --list | less                   # 1. 先看包里有什么
# 包里如果有 www.xxx.com 之类的网站说明文件（不是作者写的），说明来路不正：停下，问用户
gf unity-extract 包.unitypackage /mnt/ai/apps/asset-library/military/包名   # 2. 解开；同时写 unity_meta.json
gf unity-model 解开的/某个.fbx /tmp/a.glb --prefab "路径/某个.prefab"     # 3. 一个预设 → 带贴图的 GLB（米、站在地面上）
gf look /tmp/a.glb /tmp/a.png                                      # 4. 看：有贴图、没有多余部件、身高对
gf assets add /tmp/a.glb --kind char --name 名字 --license bought --source "包名 via gf unity-extract + gf unity-model" ...
```

- `--prefab` 写 `unity_meta.json` 里 `prefabs` 下的路径（找：`python3 -c "import json;print('\n'.join(json.load(open('unity_meta.json'))['prefabs']))"`）。
  只做出 prefab 里**显示**的、且来自这个 FBX 的部件，材质按 prefab 配。
- 不写 `--prefab`：保留全部部件，材质仍从包里显示这个模型的 prefab 取；`--part 名字` 只留这些部件；
  `--drop 名字` 去掉 prefab 里的某个部件（臂章、真实机构的标志）；`--skin 2` 选第二套颜色。
- 包做得太大或太小：整包用同一个 `--scale`（比如 0.7），别一件一件猜；单个人物用 `--height 1.8`。
- 人物是虚幻骨架（pelvis、spine_01……）：进游戏前 `gf ue-mixamo`（见 18）。
- 报告里 `slots_textured` 小于 `slots`：有部件没配上贴图，`gf look` 会看到白色，查 `unity_meta.json` 的 `materials`。
- 枪：先 `gf unity-model`，再 `gf gun-prep 那个.glb 枪.glb --length 米`（定方向和握把）。
- `binary_prefabs` 里的是 Unity 4/5 老格式，读不了，只能 `--part`。

## 买来的虚幻（UE）动作包 → 库

先查来路：解开前 `unzip -l 包.zip | less`。里面有 `免责声明.txt`、`www.xxx.com` 之类转载站的文件，就是盗版：**停下，告诉用户，不入库。**

```bash
# A. 包里已经有 FBX（比如 MoCap Online 的 Source/FBX）：直接转
unzip -q 包.zip -d /mnt/ai/apps/asset-library/mocap/包名                          # 自己的新目录
gf ue-anim /mnt/ai/apps/asset-library/mocap/包名/某个FBX目录 /tmp/anims --match "*_ip.fbx"   # 只要原地（IP）动作

# B. 包里只有 .uasset：先用 UE 5.9 导出 FBX（无界面，不占 GPU），再转
gf ue-export /mnt/ai/apps/asset-library/mocap/包名/顶层目录 /tmp/fbx               # 报告里 skeletons 是骨架
gf ue-anim /tmp/fbx /tmp/anims

# 然后：挑几个放到士兵上看（gf web-char 加 "sprites"，见 18），没问题再整套入库
gf assets add /tmp/anims --kind anim --name 名字 --license bought --source "包名 via gf ue-anim"
```

- `gf ue-anim`：虚幻小白人骨架（UE4 或 UE5）的动作 → Mixamo 骨骼名、T 姿势；文件名和子目录不变，人物 JSON 的 `clips` 里直接写。Kimodo 生成的 BVH（SOMA 骨架，`--bvh_standard_tpose`）也走这条路，见 22。
- 报告里 `failed` 不为空就是没完成：看错误（"not an Unreal Mannequin skeleton" = 不是小白人骨架，转不了）。
- `gf ue-export` 的 `skeletons` 不是 `SK_Mannequin` / `UE4_Mannequin_Skeleton`：是包自己的骨架，`gf ue-anim` 可能转不了，先拿一个试。
- 资产互相找不到（报告 `exported` 很少、日志里 "Failed to load"）：加 `--under 目录名`，即包原来在 /Game 下的目录。
- `gf ue-mixamo` 还认 AdvancedSkeleton（Maya，`Root_M`、`Elbow_R`）和 3ds Max Biped（`Bip01 L UpperArm`）的人物骨架：前者把肘腕之间的辅助骨并进小臂、把掌心转朝下，后者把挂在脊椎上的大腿改挂到骨盆。
- 用 Root Motion 的动作人会走出原地；我们的游戏用原地（In Place / IP）版本。
- UE5 自带的死亡动作只有开头，后面靠布娃娃：游戏里用包里完整倒地的那种。

## 买来的虚幻（UE）道具、建筑、载具包 → 库

```bash
gf ue-export /mnt/ai/apps/asset-library/military/包名/顶层目录 /mnt/ai/game-factory-data/cache/props/包名 --meshes
# 导出：每个模型一个 FBX、它的贴图（TGA）、ue_meta.json（哪个材质用哪张贴图）
gf unity-model .../Meshes/Sandbags_1A.fbx /tmp/a.glb          # 一个模型 → 带贴图的 GLB，单位米（自动找 ue_meta.json）
gf look /tmp/a.glb /tmp/a.png                                  # 看：有贴图、尺寸对
gf assets add /tmp/a.glb --kind prop --name mp_sandbags_1a --license bought --source "包名 via gf ue-export --meshes + gf unity-model" --tag cover
```

- 报告的 `exported` 是模型数；`ue_meta.json` 的 `materials` 里 `albedo` 为空的材质会是白色（玻璃、引擎自带材质没关系）。
- 颜色贴图按名字挑：`_DIF` `_D` `BaseColor` 优先；名字带 mask / spec / tint / dirt / `_ORM` `_NRM` 的绝不当颜色贴（贴上去像彩色噪点）。
- 眼睛上的半透明膜（Eye_Occlusion、EyeBlend、lacrimal/tear）在 `ue_meta.json` 里标 `"hidden": true`，`gf unity-model` 把这些面删掉，不然脸上一块白。
- 插槽名对不上（虚幻导出成 `hero_head`、`herohead002_15`）：按去掉符号的名字、再按最长的前缀（至少 6 个字母）找包里的材质。
- **分层材质**（山石、寺庙木头：贴图只有 `*_Mask`，颜色在母材质里平铺）：先 `gf ue-export ... --textures --match "*_D*"` 把平铺的颜色图导出来，
  再按遮罩的 R/G/B 混合烘成一张颜色图，把 `ue_meta.json` 的 `albedo` 指过去，再跑 `gf unity-model`。实例：ZhangJiajieMountain（`zjj_*` 道具），
  遮罩 R=第二层岩石、G=缝隙暗部、B=泥土，岩石图平铺 3–4 次。
- 一整包：用 shell 循环对每个 FBX 跑 `gf unity-model`，再逐个 `gf assets add`（名字统一加包的前缀）；最后 `gf assets check`。
- 带 `_LOD1`、`_lod` 的是低精度版本，不要单独入库。
- Epic 自己出的包（例如 Military Weapons Silver/Dark、Paragon）只许在虚幻引擎里用，**我们的网页游戏不能用**，不入库。

## 禁令

- 不放半成品、失败品：只放 `gf look` 看过、游戏里用过或能直接用的。
- 不手改 `catalog.json`，用 `gf assets add`。
- 不在游戏规格里写 `/mnt/ai/game-factory-data/staging/...`。

## 不能进库的来源

- **OpenGame GCD 角色库**（几千个带骨骼的人物和怪物）：许可只准用在自己的游戏里，不准放进任何素材库。按游戏各自下载，写法见指南 24 第 13 节和 `kits/web/arpg/gcd.sh`。
