// A model as few draws: its meshes that wear the same material are joined into one (kits/web/brawler). A shop sign made
// of five pieces of one painted metal was five draws in every square of street it stood in. The picture is the same.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const DONE = new WeakMap();

/** An attribute as plain floats: pieces of one model may pack the same data as bytes here and as floats there. */
function floats(a) {
  const out = new Float32Array(a.count * a.itemSize);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
  return new THREE.BufferAttribute(out, a.itemSize);
}

/** One geometry of them all; null when they do not carry the same kinds of data. */
function join(meshes) {
  const kinds = (o) => Object.entries(o.geometry.attributes).map(([k, a]) => `${k}${a.itemSize}`).sort().join();
  if (meshes.some((o) => kinds(o) !== kinds(meshes[0]))) return null;
  const pieces = meshes.map((o) => {
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(o.geometry.attributes)) g.setAttribute(k, floats(a));
    g.setIndex(o.geometry.index ? Array.from(o.geometry.index.array) : Array.from({ length: g.attributes.position.count }, (_, i) => i));
    return g.applyMatrix4(o.matrixWorld);
  });
  return mergeGeometries(pieces);
}

/** root's meshes as [{geometry, material, at}] (at: the piece's place in the model, a Matrix4). Worked out once a model. */
export function partsOf(root) {
  if (DONE.has(root)) return DONE.get(root);
  root.updateMatrixWorld(true);
  const byMat = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const key = Array.isArray(o.material) || o.isSkinnedMesh ? o : o.material;
    if (!byMat.has(key)) byMat.set(key, []);
    byMat.get(key).push(o);
  });
  const single = (o) => ({ geometry: o.geometry, material: o.material, at: o.matrixWorld.clone() });
  const out = [...byMat.values()].flatMap((meshes) => {
    // a mirrored piece would be turned inside out by baking its place in
    if (meshes.length < 2 || meshes.some((o) => o.matrixWorld.determinant() < 0)) return meshes.map(single);
    const geometry = join(meshes); // null when their data differ in kind
    return geometry ? [{ geometry, material: meshes[0].material, at: meshes[0].matrixWorld.clone().identity() }] : meshes.map(single);
  });
  DONE.set(root, out);
  return out;
}
