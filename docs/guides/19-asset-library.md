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
- 一个文件夹（一套声音）也能放：`--kind sound`。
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

## 禁令

- 不放半成品、失败品：只放 `gf look` 看过、游戏里用过或能直接用的。
- 不手改 `catalog.json`，用 `gf assets add`。
- 不在游戏规格里写 `/mnt/ai/game-factory-data/staging/...`。
