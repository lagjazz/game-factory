"""ComfyUI-Trellis2 graph for Pixal3D (TencentARC, MIT): one picture -> textured GLB.

Pixal3D cannot run through Trellis2MeshWithVoxelCascadeGenerator: its denoisers take the picture's
pixels projected into 3D (moge_camera_config), so the stages are separate nodes, wired as in the
node pack's example_workflows/MeshWithTexturing_Pixal3D.json. Values are that workflow's, except
smoothing is off so walls keep hard edges.
"""
from __future__ import annotations

_GUIDE = {"verbose": False, "dino_lock": 0.0, "dino_substeps": 2, "dino_foundation_cap": 0.92}


def _stage(prefix: str, steps: int, cfg: float, rescale: float, rescale_t: float, start: float, end: float) -> dict:
    return {
        f"{prefix}_steps": steps, f"{prefix}_guidance_strength": cfg, f"{prefix}_guidance_rescale": rescale,
        f"{prefix}_rescale_t": rescale_t, f"{prefix}_sampler": "euler",
        f"{prefix}_guidance_interval_start": start, f"{prefix}_guidance_interval_end": end,
    }


def pixal3d_graph(image_name: str, prefix: str, seed: int = 42, resolution: int = 1024, faces: int = 300000, texture: int = 2048) -> dict:
    """API graph: LoadImage -> Pixal3D sparse -> shape 512 -> cascade to `resolution` -> texture -> GLB."""
    if resolution not in (1024, 1536):
        raise ValueError("Pixal3D cascades to 1024 or 1536")
    cam = ["10", 3]
    img = ["2", 0]
    return {
        "1": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "2": {"class_type": "Trellis2PreProcessImage", "inputs": {"image": ["1", 0], "padding": 5, "remove_background": True, "max_size": 1024}},
        "3": {"class_type": "Trellis2LoadModel", "inputs": {
            "modelname": "TencentARC/Pixal3D", "backend": "sdpa", "device": "cuda", "low_vram": True,
            "keep_models_loaded": False, "conv_backend": "flex_gemm", "sparse_backend": "flash_attn",
            "use_reconviagen": False, "pixal3d_multiview": False}},
        "10": {"class_type": "Trellis2ImageCondGenerator", "inputs": {"pipeline": ["3", 0], "image": img, "max_views": 1}},
        "11": {"class_type": "Trellis2SparseGenerator", "inputs": {
            "pipeline": ["10", 2], "image_cond": ["10", 0], "image": img, "moge_camera_config": cam, "seed": int(seed),
            **_stage("sparse_structure", 12, 7.5, 0.7, 5.0, 0.6, 1.0), "sparse_structure_resolution": 32,
            "fill_holes": False, "hole_iterations": 1, "hole_fill_algorithm": "flood_fill", "keep_only_shell": False, **_GUIDE}},
        "12": {"class_type": "Trellis2ShapeGenerator", "inputs": {
            "pipeline": ["11", 2], "image_cond": ["10", 0], "coords": ["11", 0], "image": img, "moge_camera_config": cam,
            "resolution": 512, **_stage("shape", 12, 7.5, 0.5, 3.0, 0.6, 1.0), **_GUIDE}},
        "13": {"class_type": "Trellis2ShapeCascadeGenerator", "inputs": {
            "pipeline": ["12", 2], "image_cond": ["10", 1], "shape_slat": ["12", 0], "image": img, "moge_camera_config": cam,
            "from_resolution": ["12", 1], "to_resolution": resolution, "sparse_structure_resolution": ["11", 1],
            "max_num_tokens": 999999, **_stage("shape", 12, 7.5, 0.5, 3.0, 0.6, 1.0), **_GUIDE}},
        "14": {"class_type": "Trellis2TexSlatGenerator", "inputs": {
            "pipeline": ["13", 2], "image_cond": ["10", 1], "shape_slat": ["13", 0], "image": img, "moge_camera_config": cam,
            "from_resolution": ["13", 1], "resolution": 1024, **_stage("texture", 12, 1.0, 0.0, 3.0, 0.6, 0.9), **_GUIDE}},
        "15": {"class_type": "Trellis2DecodeLatents", "inputs": {
            "pipeline": ["14", 1], "shape_slat": ["13", 0], "texture_slat": ["14", 0], "resolution": ["13", 1], "use_tiled_decoder": True}},
        "16": {"class_type": "Trellis2RemeshWithQuad", "inputs": {
            "mesh": ["15", 0], "remesh_band": 1.0, "remesh_project": 0.0, "dual_contouring_resolution": "Auto",
            "remove_floaters": True, "remove_inner_faces": True}},
        "17": {"class_type": "Trellis2SimplifyMesh", "inputs": {"mesh": ["16", 0], "target_face_num": int(faces), "method": "Cumesh"}},
        "18": {"class_type": "Trellis2FillHolesWithMeshlib", "inputs": {"mesh": ["17", 0]}},
        "19": {"class_type": "Trellis2PostProcess2", "inputs": {
            "mesh": ["18", 0], "fill_holes": False, "fix_normals": False, "fix_face_orientation": False,
            "remove_duplicate_faces": False, "weld_vertices": False, "weld_vertices_digits": 4,
            "smooth": False, "smooth_iterations": 15, "subdivide": False, "subdivide_iterations": 1}},
        "20": {"class_type": "Trellis2UnWrapAndRasterizer", "inputs": {
            "mesh": ["19", 0], "bvh": ["15", 1], "mesh_cluster_threshold_cone_half_angle_rad": 60.0,
            "mesh_cluster_refine_iterations": 0, "mesh_cluster_global_iterations": 1, "mesh_cluster_smooth_strength": 1,
            "texture_size": int(texture), "texture_alpha_mode": "OPAQUE", "double_side_material": False,
            "bake_on_vertices": False, "use_custom_normals": True, "inpainting": "telea", "reorient_vertices": "None"}},
        "21": {"class_type": "Trellis2ExportMesh", "inputs": {"trimesh": ["20", 0], "filename_prefix": prefix, "file_format": "glb"}},
    }
