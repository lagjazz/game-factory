"""Unified `gf` CLI for Local Game Factory."""
from __future__ import annotations

import json
import shutil
from pathlib import Path

import click
import jsonschema
from rich.console import Console
from rich.table import Table

from cli.asset_commands import COMMANDS as ASSET_COMMANDS
from cli.library_commands import COMMANDS as LIBRARY_COMMANDS
from cli.look_commands import COMMANDS as LOOK_COMMANDS
from cli.ue5_commands import COMMANDS as UE5_COMMANDS
from cli.web_commands import COMMANDS as WEB_COMMANDS
from factory.adapters.godot_adapter import verify_glb_in_godot
from factory.adapters.ue5_adapter import detect_ue5, verify_glb_in_ue5
from factory.config import PATHS, UE_VERSION
from factory.orchestrator.auditor import audit_project
from factory.orchestrator.supervisor import run_supervised_vertical_slice
from factory.pipelines.asset3d import process_3d_asset
from factory.pipelines.release_builder import build_release_package
from factory.qa.gate_3d import evaluate_3d_asset
from factory.qa.visual_critic import critique_render
from factory.scheduler.gpu_lock import check_comfyui_health, query_gpus
from factory.workers.anim_worker import pack_mixamo_animations
from factory.workers.audio_worker import generate_bgm_acestep, generate_sfx_stable_audio
from factory.workers.blender_worker import (
    bake_high_to_low,
    inspect_glb_blender,
    render_contact_sheet,
)
from factory.workers.compress_worker import compress_for_godot, compress_for_threejs
from factory.workers.generate_worker import generate_3d_from_image, recommend_generator
from factory.workers.image2d_worker import edit_2d_asset, generate_2d_asset
from factory.workers.mesh_worker import generate_coacd_collider
from factory.workers.rig_worker import run_rig

console = Console()


@click.group()
def main():
    """Local Game Factory CLI — 100% local 2D/3D game asset & QA engine."""


for _command in (*UE5_COMMANDS, *ASSET_COMMANDS, *LIBRARY_COMMANDS, *WEB_COMMANDS, *LOOK_COMMANDS):
    main.add_command(_command)


@main.command()
def doctor():
    """Verify local GPUs, storage, services, and P0 3D/rigging tools."""
    table = Table(title="Game Factory Local Readiness Check")
    table.add_column("Component", style="cyan")
    table.add_column("Status")
    table.add_column("Detail")

    checks = [
        ("Blender 5.3", PATHS.blender_bin.exists(), str(PATHS.blender_bin)),
        ("Godot 4.7", PATHS.godot_bin.exists(), str(PATHS.godot_bin)),
        (f"Unreal Engine {UE_VERSION}", detect_ue5()["installed"], str(PATHS.ue5_editor_cmd)),
        ("MIA v2 (Make-It-Animatable)", PATHS.mia_script.exists(), str(PATHS.mia_script)),
        ("SkinTokens (.venv)", PATHS.skintokens_python.exists(), str(PATHS.skintokens_dir)),
        ("UniRig", PATHS.unirig_script.exists(), str(PATHS.unirig_script)),
        ("gltf-transform", PATHS.gltf_transform_bin.exists(), str(PATHS.gltf_transform_bin)),
        ("gltfpack", PATHS.gltfpack_bin.exists(), str(PATHS.gltfpack_bin)),
        ("toktx (KTX2/BasisU)", PATHS.toktx_bin.exists(), str(PATHS.toktx_bin)),
        ("MOSS SoundEffect v2", (PATHS.apps_root / "MOSS-SoundEffect/.venv/bin/python").exists(), "gf sfx-set"),
        ("Kimodo text-to-motion", (PATHS.apps_root / "Kimodo/.venv/bin/python").exists(), "needs gated Llama-3-8B weights"),
        ("QuadWild-BiMDF (ReQuad)", PATHS.quadwild_bin.exists(), str(PATHS.quadwild_bin)),
    ]
    for name, ok, detail in checks:
        table.add_row(name, "[green]OK[/green]" if ok else "[red]MISSING[/red]", detail)

    comfy = check_comfyui_health()
    table.add_row(
        "ComfyUI API",
        "[green]ONLINE[/green]" if comfy.get("ok") else "[yellow]OFFLINE[/yellow]",
        PATHS.comfyui_url,
    )

    for g in query_gpus():
        if "index" in g:
            table.add_row(
                f"GPU {g['index']} ({g['name']})",
                "[green]READY[/green]",
                f"used={g['mem_used_mb']}MiB / free={g['mem_free_mb']}MiB / total={g['mem_total_mb']}MiB",
            )

    for label, p in [("Root /", Path("/")), ("Data Root ($GF_DATA_ROOT)", PATHS.data_root)]:
        if p.exists():
            u = shutil.disk_usage(p)
            free_gb = u.free / (1024**3)
            style = "green" if free_gb > 100 else "yellow"
            table.add_row(f"Disk {label}", f"[{style}]{free_gb:.1f} GB free[/{style}]", str(p))

    console.print(table)


@main.command("inspect")
@click.argument("glb_path", type=click.Path(exists=True, path_type=Path))
@click.option("--tri-budget", type=int, default=25000)
@click.option("--require-rig", is_flag=True)
def inspect_cmd(glb_path: Path, tri_budget: int, require_rig: bool):
    """Run deterministic Gate 2-3D / Gate 2-Rig inspection on a GLB."""
    res = evaluate_3d_asset(glb_path, tri_budget=tri_budget, require_rig=require_rig)
    console.print_json(json.dumps(res, indent=2))


@main.command("rig")
@click.argument("src_glb", type=click.Path(exists=True, path_type=Path))
@click.argument("dst_glb", type=click.Path(path_type=Path))
@click.option(
    "--backend",
    type=click.Choice(["mia_v2", "skintokens", "mia_skintokens_hybrid", "unirig"]),
    default="mia_v2",
)
@click.option("--render-qa", type=click.Path(path_type=Path), default=None)
def rig_cmd(src_glb: Path, dst_glb: Path, backend: str, render_qa: Path | None):
    """Auto-rig a 3D GLB character/creature on GPU0."""
    res = run_rig(src_glb, dst_glb, backend=backend)
    res["qa"] = inspect_glb_blender(dst_glb)
    if render_qa:
        render_contact_sheet(dst_glb, render_qa, mode="pose_test")
        res["qa_png"] = str(render_qa)
    console.print_json(json.dumps(res, indent=2))


@main.command("compress")
@click.argument("src_glb", type=click.Path(exists=True, path_type=Path))
@click.argument("dst_glb", type=click.Path(path_type=Path))
@click.option("--engine", type=click.Choice(["godot", "threejs"]), required=True)
@click.option("--tex-size", type=int, default=1024)
def compress_cmd(src_glb: Path, dst_glb: Path, engine: str, tex_size: int):
    """Compress a GLB for Godot (Draco+KTX2) or Three.js (Meshopt+KTX2)."""
    fn = compress_for_godot if engine == "godot" else compress_for_threejs
    res = fn(src_glb, dst_glb, tex_size=tex_size)
    console.print_json(json.dumps(res, indent=2))


@main.command("collider")
@click.argument("src_glb", type=click.Path(exists=True, path_type=Path))
@click.argument("dst_glb", type=click.Path(path_type=Path))
@click.option("--threshold", type=float, default=0.08)
def collider_cmd(src_glb: Path, dst_glb: Path, threshold: float):
    """Generate CoACD convex hull physics colliders for a 3D mesh."""
    res = generate_coacd_collider(src_glb, dst_glb, threshold=threshold)
    console.print_json(json.dumps(res, indent=2))


@main.command("bake")
@click.argument("high_glb", type=click.Path(exists=True, path_type=Path))
@click.argument("dst_glb", type=click.Path(path_type=Path))
@click.option("--tris", type=int, default=12000)
@click.option("--tex-size", type=int, default=1024)
@click.option("--normal-space", type=click.Choice(["OPENGL", "DIRECTX"]), default="OPENGL")
def bake_cmd(high_glb: Path, dst_glb: Path, tris: int, tex_size: int, normal_space: str):
    """Decimate to exact tris + xatlas UV + headless Blender Cycles Cage Bake (BaseColor/Normal/Roughness)."""
    res = bake_high_to_low(high_glb, dst_glb, target_tris=tris, tex_size=tex_size, normal_space=normal_space)
    console.print_json(json.dumps(res, indent=2))


@main.command("critic")
@click.argument("image_png", type=click.Path(exists=True, path_type=Path))
@click.option("--desc", type=str, required=True)
@click.option("--mode", type=click.Choice(["4view", "pose_test"]), default="4view")
def critic_cmd(image_png: Path, desc: str, mode: str):
    """Score a rendered 3D asset sheet using GPU1 local Strata VLM."""
    res = critique_render(image_png, asset_description=desc, mode=mode)
    console.print_json(json.dumps(res, indent=2))


@main.command("gen3d")
@click.argument("ref_image", type=click.Path(exists=True, path_type=Path))
@click.argument("dst_glb", type=click.Path(path_type=Path))
@click.option(
    "--kind",
    type=click.Choice(["hero_prop", "static_prop", "building_module", "rigged_biped", "rigged_creature"]),
    default="static_prop",
)
@click.option(
    "--generator",
    type=click.Choice(["auto", "espalier_21", "triposg_stage7", "trellis2_1024", "pixal3d_1024", "pixal3d_1536", "hunyuan_mv"]),
    default="auto",
)
@click.option("--seed", type=int, default=42)
@click.option("--views", type=click.Path(exists=True, file_okay=False, path_type=Path), help="hunyuan_mv: folder with front/left/back/right.png from gf views")
@click.option("--octree", type=click.Choice(["256", "384", "512", "768", "1024"]), default="512", help="hunyuan_mv: shape detail (higher = finer, slower)")
def gen3d_cmd(ref_image: Path, dst_glb: Path, kind: str, generator: str, seed: int, views: Path | None, octree: str):
    """Generate a 3D GLB from a concept image using category-routed local engines."""
    chosen = recommend_generator(kind) if generator == "auto" else generator
    console.print(f"[cyan]Routing kind={kind} -> generator={chosen}[/cyan]")
    try:
        res = generate_3d_from_image(ref_image, dst_glb, kind=kind, generator=generator, seed=seed, views=views, octree=int(octree))
    except (ValueError, FileNotFoundError) as e:
        raise click.ClickException(str(e)) from e
    console.print_json(json.dumps(res, indent=2))


@main.command("godot-verify")
@click.argument("glb_path", type=click.Path(exists=True, path_type=Path))
@click.argument("shot_png", type=click.Path(path_type=Path))
@click.option("--cam", type=str, default="2.4,1.5,2.4,0.0,0.65,0.0")
def godot_verify_cmd(glb_path: Path, shot_png: Path, cam: str):
    """Gate 3+4: Boot Godot 4.7 headlessly under xvfb-run, load GLB, and capture an in-engine screenshot."""
    vals = tuple(float(x) for x in cam.split(","))
    if len(vals) != 6:
        raise click.BadParameter("--cam must have 6 comma-separated floats: cx,cy,cz,tx,ty,tz")
    res = verify_glb_in_godot(glb_path, shot_png, cam=vals)  # type: ignore[arg-type]
    console.print_json(json.dumps(res, indent=2))


@main.command("ue5-verify")
@click.argument("asset_id", type=str)
@click.argument("glb_path", type=click.Path(exists=True, path_type=Path))
@click.option("--skeletal", is_flag=True, help="Import as SkeletalMesh")
def ue5_verify_cmd(asset_id: str, glb_path: Path, skeletal: bool):
    """Gate 3 (UE): Headlessly import a GLB via UnrealEditor-Cmd Python & audit the .uasset."""
    rep_path = PATHS.ue5_staging / f"{asset_id}_ue5_report.json"
    res = verify_glb_in_ue5(asset_id, glb_path, rep_path, is_skeletal=skeletal)
    console.print_json(json.dumps(res, indent=2))
    if not res["passed"]:
        raise SystemExit(1)


@main.command("audit")
@click.argument("project_dir", type=click.Path(exists=True, path_type=Path))
@click.option("--release", is_flag=True, help="Enforce strict commercial_safe license gate")
def audit_cmd(project_dir: Path, release: bool):
    """Run independent compliance, schema, license, and Gate 4 audit on a project."""
    res = audit_project(project_dir, release_mode=release)
    console.print_json(json.dumps(res, indent=2))
    if res["status"] != "PASS":
        raise SystemExit(1)


@main.command("supervise")
@click.argument("project_id", type=str)
@click.argument("pitch", type=str)
def supervise_cmd(project_id: str, pitch: str):
    """Run deterministic Supervisor + GPU1 local LLM to build, test, and audit a Vertical Slice."""
    res = run_supervised_vertical_slice(project_id, pitch)
    summary = {
        "project_id": res["project_id"],
        "state": res["state"],
        "project_dir": res["project_dir"],
        "planning": res["stages"].get("planning"),
        "gate4_passed": res["stages"].get("gate4_godot", {}).get("timing", {}).get("gate4_juice_passed"),
        "visual_critic_score": res["stages"].get("visual_critic", {}).get("score"),
        "audit_status": res["stages"].get("audit", {}).get("status"),
        "total_elapsed_s": res.get("total_elapsed_s"),
    }
    console.print_json(json.dumps(summary, indent=2))
    if res["state"] != "DONE":
        raise SystemExit(1)


@main.command("gen2d")
@click.argument("subject", type=str)
@click.argument("dst_png", type=click.Path(path_type=Path))
@click.option(
    "--mode",
    type=click.Choice(["3d_concept_prop", "3d_concept_biped", "scene_concept", "sprite_alpha", "seamless_pbr"]),
    default="3d_concept_prop",
)
@click.option("--backend", type=click.Choice(["qwen21", "sd35"]), default="qwen21")
@click.option("--width", type=int, default=None)
@click.option("--height", type=int, default=None)
@click.option("--seed", type=int, default=42)
@click.option("--steps", type=int, default=25)
@click.option("--rgba", is_flag=True, help="Request native RGBA transparent background (Qwen Image 2.1)")
def gen2d_cmd(
    subject: str,
    dst_png: Path,
    mode: str,
    backend: str,
    width: int | None,
    height: int | None,
    seed: int,
    steps: int,
    rgba: bool,
):
    """WF-01: Generate 2D concept/scene art, native-RGBA sprite, or seamless PBR via Qwen Image 2.1 (default)."""
    res = generate_2d_asset(
        subject,
        dst_png,
        mode=mode,
        backend=backend,
        width=width,
        height=height,
        seed=seed,
        steps=steps,
        rgba=rgba,
    )
    console.print_json(json.dumps(res, indent=2))


@main.command("edit2d")
@click.argument("ref_image", type=click.Path(exists=True, path_type=Path))
@click.argument("instruction", type=str)
@click.argument("dst_png", type=click.Path(path_type=Path))
@click.option("--extra-ref", "extra_refs", multiple=True, type=click.Path(exists=True, path_type=Path))
@click.option("--resolution", type=int, default=1024)
@click.option("--seed", type=int, default=42)
@click.option("--steps", type=int, default=25)
@click.option("--rgba", is_flag=True, help="Output native RGBA transparent background")
def edit2d_cmd(
    ref_image: Path,
    instruction: str,
    dst_png: Path,
    extra_refs: tuple[Path, ...],
    resolution: int,
    seed: int,
    steps: int,
    rgba: bool,
):
    """WF-01 Edit: Edit or derive consistent concept art / turnarounds / relighting via Qwen Image 2.1 Edit."""
    res = edit_2d_asset(
        [ref_image, *extra_refs],
        instruction,
        dst_png,
        resolution=resolution,
        seed=seed,
        steps=steps,
        rgba=rgba,
    )
    console.print_json(json.dumps(res, indent=2))


@main.command("anim-pack")
@click.argument("rigged_glb", type=click.Path(exists=True, path_type=Path))
@click.argument("dst_glb", type=click.Path(path_type=Path))
def anim_pack_cmd(rigged_glb: Path, dst_glb: Path):
    """WF-05: Pack commercial-safe local Mixamo clips + weapon/gear sockets onto a Mixamo-rigged GLB."""
    res = pack_mixamo_animations(rigged_glb, dst_glb)
    console.print_json(json.dumps(res, indent=2))


@main.command("bgm")
@click.argument("tags", type=str)
@click.argument("dst_ogg", type=click.Path(path_type=Path))
@click.option("--seconds", type=float, default=30.0)
@click.option("--seed", type=int, default=42)
def bgm_cmd(tags: str, dst_ogg: Path, seconds: float, seed: int):
    """WF-06: Generate seamless looping game BGM via local ComfyUI ACE-Step 1.5 Turbo (-20 LUFS)."""
    res = generate_bgm_acestep(tags, dst_ogg, duration_s=seconds, seed=seed)
    console.print_json(json.dumps(res, indent=2))


@main.command("sfx")
@click.argument("prompt", type=str)
@click.argument("dst_wav", type=click.Path(path_type=Path))
@click.option("--seconds", type=float, default=3.0)
@click.option("--seed", type=int, default=42)
def sfx_cmd(prompt: str, dst_wav: Path, seconds: float, seed: int):
    """WF-06: Generate foley/SFX via local ComfyUI Stable Audio Open 1.0 (-14 LUFS)."""
    res = generate_sfx_stable_audio(prompt, dst_wav, duration_s=seconds, seed=seed)
    console.print_json(json.dumps(res, indent=2))


@main.command("build")
@click.argument("project_dir", type=click.Path(exists=True, path_type=Path))
@click.argument("out_dir", type=click.Path(path_type=Path))
@click.option("--engine", type=click.Choice(["godot", "ue5"]), default="godot")
@click.option("--release", is_flag=True, help="Enforce strict Gate 6 commercial license audit")
def build_cmd(project_dir: Path, out_dir: Path, engine: str, release: bool):
    """Gate 6: Audit & package a distributable Godot/UE5 release archive with SHA256 manifest."""
    res = build_release_package(project_dir, out_dir, engine=engine, strict_release=release)
    console.print_json(json.dumps(res, indent=2))
    if res.get("status") == "BLOCKED_BY_AUDIT":
        raise SystemExit(1)


@main.command("asset-build")
@click.argument("spec_json", type=click.Path(exists=True, path_type=Path))
def asset_build_cmd(spec_json: Path):
    """Run the full 3D AssetSpec pipeline (gen -> repair -> bake -> collider -> rig -> compress -> QA + VLM)."""
    spec = json.loads(spec_json.read_text(encoding="utf-8"))
    schema = json.loads((PATHS.repo_root / "schemas/asset_spec.schema.json").read_text(encoding="utf-8"))
    jsonschema.validate(instance=spec, schema=schema)
    res = process_3d_asset(spec)
    summary = {
        "asset_id": res["asset_id"],
        "qa_status": res["qa"]["status"],
        "visual_critic": res["qa"].get("visual_critic"),
        "outputs": res["outputs"],
        "elapsed_s": res["total_elapsed_s"],
    }
    console.print_json(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
