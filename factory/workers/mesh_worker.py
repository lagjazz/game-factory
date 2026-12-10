"""Deterministic 3D mesh repair, UV-preserving decimation, ReQuad/QuadWild, and CoACD collision worker."""
from __future__ import annotations

import json
import subprocess
import tempfile
import time
from pathlib import Path

import coacd
import manifold3d
import numpy as np
import pymeshfix
import pymeshlab
import trimesh

from factory.config import PATHS


def _load_merged_trimesh(src_path: Path) -> trimesh.Trimesh:
    loaded = trimesh.load(str(src_path), force="mesh")
    if isinstance(loaded, trimesh.Scene):
        meshes = [g for g in loaded.geometry.values() if isinstance(g, trimesh.Trimesh)]
        if not meshes:
            raise ValueError(f"No meshes found in {src_path}")
        return trimesh.util.concatenate(meshes)
    if not isinstance(loaded, trimesh.Trimesh):
        raise ValueError(f"Unsupported mesh type from {src_path}: {type(loaded)}")
    return loaded


def inspect_mesh_geometry(src_path: Path) -> dict:
    """Fast deterministic geometry telemetry using trimesh."""
    mesh = _load_merged_trimesh(src_path)
    bounds = mesh.bounds
    extents = bounds[1] - bounds[0]
    return {
        "path": str(src_path),
        "file_size_bytes": src_path.stat().st_size,
        "verts": int(len(mesh.vertices)),
        "faces": int(len(mesh.faces)),
        "is_watertight": bool(mesh.is_watertight),
        "is_winding_consistent": bool(mesh.is_winding_consistent),
        "euler_number": int(mesh.euler_number),
        "body_count": int(mesh.body_count),
        "bounds_min": [round(float(x), 4) for x in bounds[0]],
        "bounds_max": [round(float(x), 4) for x in bounds[1]],
        "extents": [round(float(x), 4) for x in extents],
    }


def repair_watertight(
    src_path: Path,
    dst_path: Path,
    mode: str = "watertight_pymeshfix",
) -> dict:
    """Repair holes, non-manifold edges, and self-intersections without brute-force voxel blur.

    Modes:
      - light_clean: PyMeshLab remove duplicates/degenerate/small floaters + fix non-manifold
      - watertight_pymeshfix: PyMeshFix exact watertight repair preserving surface sharpness
      - manifold3d: Manifold3D robust CSG-grade manifoldization
    """
    t0 = time.time()
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    before = inspect_mesh_geometry(src_path)

    if mode == "light_clean":
        ms = pymeshlab.MeshSet()
        ms.load_new_mesh(str(src_path))
        ms.meshing_remove_duplicate_vertices()
        ms.meshing_remove_duplicate_faces()
        ms.meshing_remove_null_faces()
        ms.meshing_repair_non_manifold_edges(method="Remove Faces")
        ms.meshing_repair_non_manifold_vertices()
        try:
            ms.meshing_remove_connected_component_by_diameter(
                mincomponentdiag=pymeshlab.PercentageValue(3.0)
            )
        except Exception:
            pass
        ms.save_current_mesh(str(dst_path))
    elif mode == "watertight_pymeshfix":
        mesh = _load_merged_trimesh(src_path)
        tin = pymeshfix.PyTMesh()
        tin.load_array(
            np.asarray(mesh.vertices, dtype=np.float64),
            np.asarray(mesh.faces, dtype=np.int32),
        )
        tin.join_closest_components()
        tin.fill_small_boundaries(nbe=0, refine=True)
        tin.clean(max_iters=10, inner_loops=3)
        v, f = tin.return_arrays()
        repaired = trimesh.Trimesh(vertices=v, faces=f, process=True)
        repaired.export(str(dst_path))
    elif mode == "manifold3d":
        mesh = _load_merged_trimesh(src_path)
        m_mesh = manifold3d.Mesh(
            vert_properties=np.asarray(mesh.vertices, dtype=np.float32),
            tri_verts=np.asarray(mesh.faces, dtype=np.uint32),
        )
        m_mesh.merge()
        man = manifold3d.Manifold(m_mesh)
        out_m = man.to_mesh()
        repaired = trimesh.Trimesh(
            vertices=np.asarray(out_m.vert_properties)[:, :3],
            faces=np.asarray(out_m.tri_verts),
            process=True,
        )
        repaired.export(str(dst_path))
    else:
        raise ValueError(f"Unsupported repair mode: {mode}")

    after = inspect_mesh_geometry(dst_path)
    return {
        "mode": mode,
        "elapsed_s": round(time.time() - t0, 2),
        "before": before,
        "after": after,
        "output": str(dst_path),
    }


def decimate_preserve_uv(
    src_path: Path,
    dst_path: Path,
    target_faces: int,
    preserve_boundary: bool = True,
) -> dict:
    """QSLIM Quadric Edge Collapse decimation via PyMeshLab with UV/texture preservation.

    Note: PyMeshLab natively handles OBJ/PLY/DAE/STL well; for GLB with embedded textures,
    use Blender to unpack or run via gltfpack -si for UV+PBR-safe simplification.
    """
    t0 = time.time()
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    before = inspect_mesh_geometry(src_path)

    with tempfile.TemporaryDirectory(prefix="gf_qslim_") as td:
        td_path = Path(td)
        ms = pymeshlab.MeshSet()
        in_file = src_path
        if src_path.suffix.lower() in {".glb", ".gltf"}:
            # Convert via trimesh to OBJ so PyMeshLab preserves UVs cleanly
            tmp_obj = td_path / "in.obj"
            mesh = _load_merged_trimesh(src_path)
            mesh.export(str(tmp_obj))
            in_file = tmp_obj

        ms.load_new_mesh(str(in_file))
        try:
            ms.meshing_decimation_quadric_edge_collapse_with_texture(
                targetfacenum=int(target_faces),
                qualitythr=0.3,
                preserveboundary=preserve_boundary,
                preservenormal=True,
                preservetopology=True,
                planarquadric=True,
            )
            method = "quadric_edge_collapse_with_texture"
        except Exception:
            ms.meshing_decimation_quadric_edge_collapse(
                targetfacenum=int(target_faces),
                qualitythr=0.3,
                preserveboundary=preserve_boundary,
                preservenormal=True,
                preservetopology=True,
                autoclean=True,
            )
            method = "quadric_edge_collapse"

        out_obj = td_path / "out.obj"
        ms.save_current_mesh(str(out_obj))
        if dst_path.suffix.lower() in {".glb", ".gltf"}:
            out_mesh = trimesh.load(str(out_obj), force="mesh")
            out_mesh.export(str(dst_path))
        else:
            out_obj.replace(dst_path)

    after = inspect_mesh_geometry(dst_path)
    return {
        "method": method,
        "target_faces": target_faces,
        "elapsed_s": round(time.time() - t0, 2),
        "before_faces": before["faces"],
        "after_faces": after["faces"],
        "output": str(dst_path),
    }


def generate_coacd_collider(
    src_path: Path,
    dst_path: Path,
    threshold: float = 0.08,
    max_convex_hull: int = 16,
) -> dict:
    """Generate physics-ready approximate convex hull collision meshes using CoACD."""
    t0 = time.time()
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    mesh = _load_merged_trimesh(src_path)
    c_mesh = coacd.Mesh(
        np.asarray(mesh.vertices, dtype=np.float64),
        np.asarray(mesh.faces, dtype=np.int32),
    )
    parts = coacd.run_coacd(
        c_mesh,
        threshold=float(threshold),
        max_convex_hull=int(max_convex_hull),
    )

    scene = trimesh.Scene()
    total_faces = 0
    for idx, (verts, faces) in enumerate(parts):
        hull = trimesh.Trimesh(vertices=verts, faces=faces, process=False)
        total_faces += len(faces)
        scene.add_geometry(hull, node_name=f"col_hull_{idx:02d}", geom_name=f"col_hull_{idx:02d}")
    scene.export(str(dst_path))

    return {
        "hull_count": len(parts),
        "total_collider_faces": int(total_faces),
        "threshold": threshold,
        "elapsed_s": round(time.time() - t0, 2),
        "output": str(dst_path),
    }


def retopo_quadwild(
    src_path: Path,
    dst_path: Path,
    scale_factor: float = 1.0,
) -> dict:
    """Run ReQuad's prebuilt QuadWild-BiMDF Linux binary for feature-aligned pure-quad retopology."""
    t0 = time.time()
    if not PATHS.quadwild_bin.exists():
        raise FileNotFoundError(f"QuadWild binary not found at {PATHS.quadwild_bin}")

    dst_path.parent.mkdir(parents=True, exist_ok=True)
    prep_cfg = PATHS.requad_dir / "engine/config/prep_config/basic_setup_Organic.txt"
    trace_cfg = PATHS.requad_dir / "engine/config/main_config/flow.txt"
    qfp_cfg = PATHS.requad_dir / "engine/config/satsuma/default.json"

    with tempfile.TemporaryDirectory(prefix="gf_quadwild_") as td:
        td_path = Path(td)
        in_obj = td_path / "mesh.obj"
        mesh = _load_merged_trimesh(src_path)
        mesh.export(str(in_obj))

        cmd1 = [str(PATHS.quadwild_bin), str(in_obj), "3", str(prep_cfg), str(trace_cfg)]
        r1 = subprocess.run(cmd1, cwd=str(td_path), capture_output=True, text=True, timeout=300)
        if r1.returncode != 0:
            raise RuntimeError(f"quadwild stage 1 failed:\n{r1.stdout[-1000:]}\n{r1.stderr[-1000:]}")

        rem_obj = td_path / "mesh_rem.obj"
        if not rem_obj.exists():
            rem_candidates = sorted(td_path.glob("mesh*_rem*.obj"))
            if not rem_candidates:
                raise RuntimeError(f"quadwild produced no _rem.obj in {list(td_path.iterdir())}")
            rem_obj = rem_candidates[0]

        out_quad = td_path / "mesh_quad.obj"
        cmd2 = [
            str(PATHS.quad_from_patches_bin),
            str(rem_obj),
            str(out_quad),
            str(scale_factor),
            str(qfp_cfg),
        ]
        r2 = subprocess.run(cmd2, cwd=str(td_path), capture_output=True, text=True, timeout=300)
        if r2.returncode != 0 or not out_quad.exists():
            # Fallback to tracing output if quad_from_patches failed
            quad_candidates = sorted(td_path.glob("*quad*.obj"))
            if not quad_candidates:
                raise RuntimeError(
                    f"quad_from_patches failed:\n{r2.stdout[-1000:]}\n{r2.stderr[-1000:]}"
                )
            out_quad = quad_candidates[0]

        if dst_path.suffix.lower() in {".glb", ".gltf"}:
            out_mesh = trimesh.load(str(out_quad), force="mesh")
            out_mesh.export(str(dst_path))
        else:
            out_quad.replace(dst_path)

    after = inspect_mesh_geometry(dst_path)
    return {
        "engine": "quadwild-bimdf",
        "scale_factor": scale_factor,
        "elapsed_s": round(time.time() - t0, 2),
        "after": after,
        "output": str(dst_path),
    }
