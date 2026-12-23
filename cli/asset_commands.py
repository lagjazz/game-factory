"""`gf` commands for assets, audio and the workflow guides."""
from __future__ import annotations

import json
from pathlib import Path

import click

from factory.config import REPO_ROOT

FILE = click.Path(exists=True, dir_okay=False, path_type=Path)
OUT = click.Path(path_type=Path)
GUIDES = REPO_ROOT / "docs/guides"


def _show(data: object) -> None:
    click.echo(json.dumps(data, indent=2, ensure_ascii=False))


@click.command("guide")
@click.argument("topic", required=False)
def guide(topic: str | None):
    """Print a workflow guide. Without TOPIC: list them. Read the matching one before starting work."""
    files = sorted(GUIDES.glob("*.md"))
    if topic is None:
        for f in files:
            click.echo(f"{f.stem:22} {f.read_text(encoding='utf-8').splitlines()[0].lstrip('# ')}")
        return
    hits = [f for f in files if topic.lower() in f.stem.lower()]
    if len(hits) != 1:
        raise click.ClickException(f"{len(hits)} guides match {topic!r}; have: {', '.join(f.stem for f in files)}")
    click.echo(hits[0].read_text(encoding="utf-8"))


@click.command("asset-qa")
@click.argument("glb", type=FILE)
@click.option("--metallic", is_flag=True, help="The object really is metal")
@click.option("--tiling", is_flag=True, help="Uses tiling materials (modular kit): skip atlas checks")
def asset_qa(glb: Path, metallic: bool, tiling: bool):
    """Gate 2-Q: normals, UV islands, UV coverage, textures. Exit code 1 = do not ship this asset."""
    from factory.qa.gate_asset_quality import evaluate_asset_quality

    report = evaluate_asset_quality(glb, metallic=metallic, tiling=tiling)
    for c in report["checks"]:
        click.echo(f"{'PASS' if c['passed'] else 'FAIL'}  {c['name']}: {c['detail']}" + ("" if c["passed"] else f"\n      FIX: {c['fix']}"))
    click.echo(report["status"])
    if not report["passed"]:
        raise SystemExit(1)


@click.command("uv-prep")
@click.argument("src", type=FILE)
@click.argument("dst", type=OUT)
@click.option("--faces", default=60000, show_default=True)
def uv_prep(src: Path, dst: Path, faces: int):
    """Weld, decimate and unwrap a raw generated mesh."""
    from factory.workers.uv_worker import prepare_uv_mesh

    _show(prepare_uv_mesh(src, dst, target_faces=faces))


@click.command("normal-bake")
@click.argument("high", type=FILE)
@click.argument("low", type=FILE)
@click.argument("dst", type=OUT)
def normal_bake(high: Path, low: Path, dst: Path):
    """Bake HIGH's detail into a normal map on LOW (CPU, safe while the GPU is busy)."""
    from factory.workers.uv_worker import bake_normals_from_high

    _show(bake_normals_from_high(high, low, dst))


@click.command("modkit")
@click.argument("out_dir", type=OUT)
def modkit(out_dir: Path):
    """Build the modular castle kit (walls, arches, towers, roofs, ground) with Blender."""
    from factory.workers.modkit_worker import build_modkit

    _show(build_modkit(out_dir))


@click.command("weapon-prep")
@click.argument("src", type=FILE)
@click.argument("dst", type=OUT)
@click.option("--length", default=1.30, show_default=True, help="Total length in metres")
@click.option("--grip", default=0.20, show_default=True, help="Grip position, 0 = pommel, 1 = tip")
def weapon_prep(src: Path, dst: Path, length: float, grip: float):
    """Put the origin on the grip, the blade on +Z in Unreal, and scale to LENGTH."""
    from factory.workers.blender_worker import canonicalize_weapon_glb

    _show(canonicalize_weapon_glb(src, dst, target_length_m=length, grip_ratio=grip, auto_orient=True))


@click.group("polyhaven")
def polyhaven():
    """Free CC0 scanned surfaces, plants and rocks."""


@polyhaven.command("search")
@click.argument("kind", type=click.Choice(["textures", "models", "hdris"]))
@click.argument("words", nargs=-1, required=True)
def polyhaven_search(kind: str, words: tuple[str, ...]):
    """Ids whose name/tags contain every WORD, most downloaded first."""
    from factory.workers.polyhaven_worker import search

    for hit in search(kind, *words)[:30]:
        click.echo(hit["id"])


@polyhaven.command("get")
@click.argument("asset_id")
@click.option("--surface", is_flag=True, help="Tiling texture set for Unreal")
@click.option("--resolution", default="2k", show_default=True)
def polyhaven_get(asset_id: str, surface: bool, resolution: str):
    from factory.workers.polyhaven_worker import download, download_texture_set

    _show((download_texture_set if surface else download)(asset_id, resolution))


@click.command("sfx-set")
@click.argument("spec", type=FILE)
@click.argument("out_dir", type=OUT)
@click.option("--steps", default=50, show_default=True)
def sfx_set(spec: Path, out_dir: Path, steps: int):
    """Several variants of every sound in SPEC (see kits/ue5-aaa/specs/combat_sfx.json). Prompts use GPU0: close Unreal first."""
    from factory.scheduler.gpu_lock import GPU0BusyError
    from factory.workers.sfx_worker import generate_sfx_set

    try:
        _show(generate_sfx_set(spec, out_dir, steps=steps))
    except (GPU0BusyError, ValueError) as exc:
        raise click.ClickException(str(exc)) from exc


@click.command("sfx-find")
@click.argument("words", nargs=-1, required=True)
def sfx_find(words: tuple[str, ...]):
    """Search the downloaded sound library (file names are English): gf sfx-find sword metal."""
    from factory.workers import sfx_library as lib

    hits = lib.find(" ".join(words))
    if not hits:
        raise click.ClickException(f"nothing matches {' '.join(words)!r}; use fewer words")
    for p in hits[:20]:
        x = lib.read(p)
        click.echo(f"{len(x) / lib.SR:6.1f} s  {len(lib.split_takes(x, lib.SR)):3d} takes  {p.name}")


@click.command("sfx-carve")
@click.argument("src", type=click.Path(exists=True, file_okay=False, path_type=Path))
@click.argument("names", type=FILE)
@click.argument("out_dir", type=OUT, required=False)
def sfx_carve(src: Path, names: Path, out_dir: Path | None):
    """Sounds out of a bought Unreal pack: NAMES is {"name": "asset_name_pattern*"}; each becomes name_01.wav ... in OUT_DIR (default: the game sound library)."""
    import json

    from factory.config import PATHS
    from factory.workers.uasset_audio import carve_set

    try:
        made = carve_set(src, json.loads(names.read_text(encoding="utf-8")), out_dir or PATHS.sound_library)
    except ValueError as exc:
        raise click.ClickException(str(exc)) from exc
    for name, files in made.items():
        click.echo(f"{name}: {len(files)}")


@click.command("unity-extract")
@click.argument("pkg", type=FILE)
@click.argument("out_dir", type=OUT, required=False)
@click.option("--match", "-m", multiple=True, help='Only paths like this (shell pattern, e.g. "*Assault_Rifle_1/*"); repeat for more')
@click.option("--list", "show", is_flag=True, help="Only print what is inside")
def unity_extract(pkg: Path, out_dir: Path | None, match: tuple[str, ...], show: bool):
    """Files out of a bought .unitypackage under their real names (models, textures). Safe with untrusted packs.

    Also writes OUT_DIR/unity_meta.json: each material's textures and each prefab's visible parts and materials
    (gf unity-model reads it)."""
    import json

    from factory.workers.unity_meta import unity_meta
    from factory.workers.unitypackage import UnityPackageError, extract, listing

    try:
        if show or out_dir is None:
            for p in listing(pkg):
                click.echo(p)
            return
        got = extract(pkg, out_dir, list(match) or None)
        meta = unity_meta(pkg)
    except (UnityPackageError, OSError) as exc:
        raise click.ClickException(str(exc)) from exc
    (out_dir / "unity_meta.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False), encoding="utf-8")
    click.echo(f"{len(got)} files in {out_dir}; {len(meta['materials'])} materials, {len(meta['prefabs'])} prefabs in unity_meta.json")


@click.command("unity-model")
@click.argument("src", type=FILE)
@click.argument("dst", type=OUT)
@click.option("--prefab", help="Show what this prefab shows, with its materials: its path as unity_meta.json lists it")
@click.option("--part", "parts", multiple=True, help="Keep only this part (mesh name); repeat")
@click.option("--drop", multiple=True, help="Leave out this part of the prefab (a badge, a decal); repeat")
@click.option("--skin", default=1, show_default=True, help="Colour variant for slots the prefab leaves open (Boots_skin2...)")
@click.option("--height", type=float, help="Scale to this real height in metres (soldier ~1.8)")
@click.option("--scale", type=float, help="Multiply the size: for a pack made at the wrong size, the same for all its models")
@click.option("--texture", default=1024, show_default=True, help="Largest texture side in pixels")
def unity_model(src: Path, dst: Path, prefab: str | None, parts: tuple[str, ...], drop: tuple[str, ...], skin: int, height: float | None,
                scale: float | None, texture: int):
    """A model from a pack extracted with gf unity-extract -> GLB with its textures on, in metres, on the ground.
    Rigged models keep their skeleton. Look at it after (gf look)."""
    import json

    from factory.workers.unity_model import UnityModelError
    from factory.workers.unity_model import unity_model as make

    try:
        click.echo(json.dumps(make(src, dst, prefab, parts, skin, height, texture, drop=drop, scale=scale), indent=2))
    except (UnityModelError, FileNotFoundError, RuntimeError) as exc:
        raise click.ClickException(str(exc)) from exc


@click.command("ue-mixamo")
@click.argument("src", type=FILE)
@click.argument("dst", type=OUT)
def ue_mixamo(src: Path, dst: Path):
    """A character on the Unreal Mannequin skeleton (UE4/UE5, GLB or FBX) -> GLB with Mixamo bone names and a T-pose
    rest, ready for gf web-char. Look at it after (gf look): arms level, nothing torn."""
    import json

    from factory.workers.ue_mixamo import convert
    from factory.workers.ue_names import NotUnrealSkeleton

    try:
        report = convert(src, dst)
    except (NotUnrealSkeleton, FileNotFoundError, RuntimeError) as exc:
        raise click.ClickException(str(exc)) from exc
    report.pop("bones", None)
    click.echo(json.dumps(report, indent=2))


@click.command("ue-export")
@click.argument("src", type=click.Path(exists=True, file_okay=False, path_type=Path))
@click.argument("out_dir", type=OUT)
@click.option("--under", default="", help="Folder under /Game the pack's assets expect (only when they would not find each other)")
@click.option("--match", default="*", show_default=True, help='Only assets named like this, case ignored (e.g. "*inplace*")')
@click.option("--meshes", is_flag=True, help="Export static and skeletal meshes too, with their textures and ue_meta.json (then gf unity-model)")
@click.option("--textures", is_flag=True, help="Export every texture asset as .tga too (VFX flipbooks and masks for the web kit)")
def ue_export_cmd(src: Path, out_dir: Path, under: str, match: str, meshes: bool, textures: bool):
    """An Unreal pack of .uasset files (unzipped) -> FBX through UE 5.9, headless. Animations by default.
    Then: gf ue-anim for Mannequin motions, gf ue-mixamo for characters."""
    import json

    from factory.workers.ue_export import export

    try:
        report = export(src, out_dir, under, match, meshes, textures)
    except (FileNotFoundError, RuntimeError, MemoryError) as exc:
        raise click.ClickException(str(exc)) from exc
    click.echo(json.dumps(report, indent=2))
    if not report["exported"]:
        raise click.ClickException("nothing exported: see the log")


@click.command("ue-anim")
@click.argument("src", type=click.Path(exists=True, path_type=Path))
@click.argument("out_dir", type=OUT)
@click.option("--match", default="*", show_default=True, help='Only files named like this, case ignored (e.g. "*_ip.fbx": in-place clips)')
def ue_anim(src: Path, out_dir: Path, match: str):
    """Motions on the Unreal Mannequin skeleton (FBX) or Kimodo's SOMA skeleton (BVH), one file or a folder of them ->
    FBX on Mixamo bone names with a T-pose rest, same names and folders, for gf web-char. Check one with web-char
    sprites before using the set."""
    import json

    from factory.workers.ue_anim import convert

    try:
        report = convert(src, out_dir, match)
    except (FileNotFoundError, RuntimeError) as exc:
        raise click.ClickException(str(exc)) from exc
    click.echo(json.dumps(report, indent=2))
    if report["failed"]:
        raise click.ClickException(f"{len(report['failed'])} clips failed (listed above)")


@click.command("rigify-mixamo")
@click.argument("src", type=FILE)
@click.argument("dst", type=OUT)
@click.option("--faces", default=16000, show_default=True, help="Faces to keep")
@click.option("--texture", default=2048, show_default=True, help="Largest texture side in pixels")
def rigify_mixamo(src: Path, dst: Path, faces: int, texture: int):
    """A Rigify-rigged character (.blend) -> a light GLB on the Mixamo skeleton, artist weights kept; then gf web-char."""
    import json

    from factory.workers.rigify_mixamo import convert

    try:
        report = convert(src, dst, faces, texture)
    except (ValueError, FileNotFoundError, RuntimeError) as exc:
        raise click.ClickException(str(exc)) from exc
    report.pop("bones")
    click.echo(json.dumps(report, indent=2))


@click.command("gun-prep")
@click.argument("src", type=FILE)
@click.argument("dst", type=OUT)
@click.option("--length", type=float, required=True, help="Real length in metres (rifle ~0.9, sniper ~1.2, shotgun ~1.0)")
@click.option("--grip", default=0.33, show_default=True, help="Where the right hand holds it: share of the length from the stock's end")
@click.option("--flip", is_flag=True, help="Turn it round if gf look shows the stock in front")
def gun_prep(src: Path, dst: Path, length: float, grip: float, flip: bool):
    """A bought gun model -> GLB for a soldier's hands: barrel ahead (+Z), top up, origin at the grip, textures on."""
    import json

    from factory.workers.gun_prep import prep_gun

    try:
        click.echo(json.dumps(prep_gun(src, dst, length, grip, flip), indent=2))
    except (ValueError, FileNotFoundError, RuntimeError) as exc:
        raise click.ClickException(str(exc)) from exc


@click.command("mech")
@click.argument("spec", type=FILE)
@click.argument("out", type=OUT)
def mech(spec: Path, out: Path):
    """A machine (or a standing thing) from an exported Unreal pack, with its motions, as one GLB: kits/web/mechs/NAME.json."""
    import json

    from factory.workers.mech import make_mech

    try:
        click.echo(json.dumps(make_mech(spec, out), indent=2))
    except (ValueError, FileNotFoundError, RuntimeError) as exc:
        raise click.ClickException(str(exc)) from exc


@click.command("motion")
@click.argument("prompt")
@click.argument("out_dir", type=OUT)
@click.option("--seconds", default=3.0, show_default=True)
@click.option("--samples", default=3, show_default=True, help="Takes to choose from")
@click.option("--seed", default=1, show_default=True)
@click.option("--generator", type=click.Choice(["hymotion", "kimodo"]), default="hymotion", show_default=True,
              help="hymotion: Tencent HY-Motion 1.0 in ComfyUI, about 40 s; kimodo: NVIDIA Kimodo, about 4 min")
def motion(prompt: str, out_dir: Path, seconds: float, samples: int, seed: int, generator: str):
    """Text to motion: PROMPT in English -> FBX takes on Mixamo bones, each with a picture (take_NN.png).

    Put the best take in a character's clips (gf web-char, gf ue5-moveset). Uses GPU0: close Unreal first."""
    from factory.scheduler.gpu_lock import GPU0BusyError
    from factory.workers.motion_strip import strip

    if generator == "hymotion":
        from factory.workers.hymotion_worker import generate_motion
    else:
        from factory.workers.kimodo_worker import generate_motion
    try:
        takes = generate_motion(prompt, out_dir, seconds, samples, seed)
        _show([{"fbx": str(t), "picture": str(t.with_suffix(".png")), **strip(t, t.with_suffix(".png"))} for t in takes])
    except (GPU0BusyError, ValueError, FileNotFoundError, RuntimeError) as exc:
        raise click.ClickException(str(exc)) from exc


@click.command("motion-strip")
@click.argument("model", type=FILE)
@click.argument("out", type=OUT)
@click.option("--clip", default="", help="Which animation of a baked character GLB (e.g. run); a take's FBX has one")
@click.option("--frames", default=8, show_default=True)
def motion_strip(model: Path, out: Path, clip: str, frames: int):
    """One animation as a picture: frames from the side and the front, floor in metre squares, shadows under the feet."""
    from factory.workers.motion_strip import strip

    try:
        _show(strip(model, out, clip, frames))
    except (ValueError, RuntimeError) as exc:
        raise click.ClickException(str(exc)) from exc


COMMANDS = (motion, motion_strip, guide, asset_qa, uv_prep, normal_bake, modkit, weapon_prep, polyhaven, sfx_set, sfx_find, sfx_carve, unity_extract, unity_model, ue_mixamo, ue_export_cmd, ue_anim, rigify_mixamo, gun_prep, mech)
