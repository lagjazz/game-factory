// Scanned mossy rocks at the feet of walls, and the carved things a scene names in "props": graves, tombs, statues.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { rng } from "./noise.js";
import { PROPS } from "./props.js";
import { SCENE } from "./scene.js";
import { COLUMNS, WALLS, height, paved } from "./yard.js";

const ROCKS = [
  { file: "rock_moss_set_01_rock01", wide: [0.5, 1.2], near: "wall" }, { file: "rock_moss_set_01_rock02", wide: [0.4, 1.0], near: "wall" }, { file: "rock_moss_set_01_rock03", wide: [0.25, 0.7], near: "any" },
];

function spots(near, chance) {
  const out = [];
  if (near === "wall") for (const w of WALLS) for (let i = 0; i < 3; i++) { const t = chance(), off = 0.6 + chance(); out.push([w.a[0] + (w.b[0] - w.a[0]) * t + 0.3, w.a[1] + (w.b[1] - w.a[1]) * t + off]); }
  if (near === "any") for (let i = 0; i < 40; i++) out.push([(chance() - 0.5) * 40, (chance() - 0.5) * 32]);
  return out.filter(([x, z]) => paved(x, z) < 0.4 && !COLUMNS.some((c) => Math.hypot(x - c.at[0], z - c.at[1]) < 1.2));
}

/** One file, many places: rows of [x, z, turn, size]. */
function lay(scene, root, rows, { sink = 0, tint = null } = {}) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3()), base = new THREE.Matrix4().makeTranslation(-mid.x, -box.min.y - sink * size.y, -mid.z), m = new THREE.Matrix4();
  const poses = rows.map(([x, z, turn, k, lean = 0]) => new THREE.Matrix4().compose(new THREE.Vector3(x, height(x, z), z), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, turn, lean * 0.7, "YXZ")), new THREE.Vector3(k, k, k)).multiply(base));
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mesh = new THREE.InstancedMesh(o.geometry, o.material, poses.length);
    if (tint) o.material.color.setRGB(...tint);
    o.material.metalness = Math.min(o.material.metalness, 0.35);
    poses.forEach((p, i) => mesh.setMatrixAt(i, m.multiplyMatrices(p, o.matrixWorld)));
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  });
  return size;
}

export async function buildScatter(scene) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), chance = rng(31), get = async (f) => (await loader.loadAsync(`./assets/models/${f}.glb`)).scene;
  const names = [...new Set(SCENE.props.map((p) => p.what))], [rocks, things] = await Promise.all([Promise.all(ROCKS.map((k) => get(k.file))), Promise.all(names.map((n) => get(PROPS[n].file)))]);
  ROCKS.forEach((k, n) => { const wide = new THREE.Box3().setFromObject(rocks[n]).getSize(new THREE.Vector3()); lay(scene, rocks[n], spots(k.near, chance).map(([x, z]) => [x, z, chance() * 6.3, (k.wide[0] + (k.wide[1] - k.wide[0]) * chance()) / Math.max(wide.x, wide.z)]), { sink: 0.12, tint: SCENE.rock ?? [0.46, 0.41, 0.35] }); });
  names.forEach((n, i) => { const high = new THREE.Box3().setFromObject(things[i]).getSize(new THREE.Vector3()).y; lay(scene, things[i], SCENE.props.filter((p) => p.what === n).map((p) => [...p.at, ((p.turn ?? 0) * Math.PI) / 180, (p.high ?? PROPS[n].high) / high, p.lean ?? 0]), { sink: 0.01, tint: PROPS[n].tint }); });
}
