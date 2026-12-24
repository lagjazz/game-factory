// Scanned mossy rocks: at the feet of walls, where a yard gathers what falls.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { rng } from "./noise.js";
import { COLUMNS, WALLS, height, paved } from "./yard.js";

const KINDS = [
  { file: "rock_moss_set_01_rock01", wide: [0.5, 1.2], near: "wall", tint: 0xb4aca0 }, { file: "rock_moss_set_01_rock02", wide: [0.4, 1.0], near: "wall", tint: 0xb4aca0 },
  { file: "rock_moss_set_01_rock03", wide: [0.25, 0.7], near: "any", tint: 0xb4aca0 },
];

function spots(near, chance) {
  const out = [];
  if (near === "wall") for (const w of WALLS) for (let i = 0; i < 3; i++) { const t = chance(), off = 0.6 + chance(); out.push([w.a[0] + (w.b[0] - w.a[0]) * t + 0.3, w.a[1] + (w.b[1] - w.a[1]) * t + off]); }
  if (near === "any") for (let i = 0; i < 40; i++) out.push([(chance() - 0.5) * 40, (chance() - 0.5) * 32]);
  return out.filter(([x, z]) => paved(x, z) < 0.4 && !COLUMNS.some((c) => Math.hypot(x - c.at[0], z - c.at[1]) < 1.2));
}

export async function buildScatter(scene) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), chance = rng(31);
  const files = await Promise.all(KINDS.map((k) => loader.loadAsync(`./assets/models/${k.file}.glb`)));
  KINDS.forEach((k, n) => {
    const root = files[n].scene, box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    const at = spots(k.near, chance), m = new THREE.Matrix4(), base = new THREE.Matrix4().makeTranslation(-mid.x, -box.min.y - 0.12 * size.y, -mid.z);
    const poses = at.map(([x, z]) => {
      const s = (k.wide[0] + (k.wide[1] - k.wide[0]) * chance()) / Math.max(size.x, size.z);
      return new THREE.Matrix4().compose(new THREE.Vector3(x, height(x, z), z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), chance() * 6.3), new THREE.Vector3(s, s, s)).multiply(base);
    });
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mesh = new THREE.InstancedMesh(o.geometry, o.material, poses.length);
      o.material.color.set(k.tint);
      poses.forEach((p, i) => mesh.setMatrixAt(i, m.multiplyMatrices(p, o.matrixWorld)));
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    });
  });
}
