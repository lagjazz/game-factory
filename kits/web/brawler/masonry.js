// A terrace of houses as few draws: every prop marked "merge" is baked into one mesh per surface (white wall, tiles,
// wood, stone) and per square of ground, whatever model it came from. The pieces of one kit share their surfaces by
// name, so sixteen houses cost what one does. (The "copies" of view.js propsOf cost a draw per model and surface.)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const KEEP = { position: 3, normal: 3, uv: 2, color: 3 };

/** A part's geometry in the world, unpacked to plain floats, with the same attributes as every other part's; `dye`
 *  (a surface with no picture, only a colour) goes into its vertex colours. */
function plain(geo, matrix, dye) {
  const out = new THREE.BufferGeometry();
  for (const [name, size] of Object.entries(KEEP)) {
    const src = geo.attributes[name];
    const n = geo.attributes.position.count;
    const a = new Float32Array(n * size).fill(name === "color" ? 1 : 0);
    if (src) for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) a[i * size + k] = src.getComponent(i, k);
    if (dye && name === "color") for (let i = 0; i < n; i++) dye.toArray(a, i * 3);
    out.setAttribute(name, new THREE.BufferAttribute(a, size));
  }
  const index = geo.index ? Array.from(geo.index.array) : Array.from({ length: geo.attributes.position.count }, (_, i) => i);
  out.setIndex(index);
  return out.applyMatrix4(matrix);
}

const wind = { value: 0 }; // seconds, for whatever hangs

/** Leaves on long strings (a willow): cut out by their picture, stirring in the air, the more the lower they hang. */
function hanging(mat) {
  Object.assign(mat, { alphaTest: 0.42, transparent: false, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = wind;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uWind;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        float low = clamp((6.0 - position.y) / 5.0, 0.0, 1.0);
        float gustK = 0.6 + 0.4 * sin(uWind * 0.35 + position.x * 0.12);
        transformed.x += low * low * gustK * (0.22 * sin(uWind * 1.1 + position.x * 0.8 + position.z * 0.5) + 0.06 * sin(uWind * 2.7 + position.x * 3.0));
        transformed.z += low * low * gustK * 0.10 * sin(uWind * 0.9 + position.z * 1.3 + position.x * 0.4);`);
  };
  return mat;
}

/** Moves what hangs: once a frame. */
export function blow(time) {
  wind.value = time;
}

/** @param {{row: object, square: string, root: THREE.Object3D, at: THREE.Matrix4}[]} pieces placed models */
export function buildMasonry(scene, pieces) {
  const surfaces = new Map(); // surface name -> its material, the first model's: all have the same pictures
  const heaps = new Map();
  for (const { row, square, root, at } of pieces) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh) return;
      const flat = !o.material.map; // ink, rope, red, dark: one surface, told apart by colour
      const name = flat ? "flat" : o.material.name.replace(/\.\d+$/, "");
      if (!surfaces.has(name)) surfaces.set(name, Object.assign(o.material.clone(), { vertexColors: true }, flat ? { color: new THREE.Color(1, 1, 1), emissive: new THREE.Color(0) } : {}));
      const key = `${square}|${name}`;
      if (!heaps.has(key)) heaps.set(key, { name, cast: false, parts: [] });
      if (row.cast !== false) heaps.get(key).cast = true; // one that casts, all cast: cheaper than two batches
      heaps.get(key).parts.push(plain(o.geometry, at.clone().multiply(o.matrixWorld), flat ? o.material.color : null));
    });
  }
  if (surfaces.has("leaves")) hanging(surfaces.get("leaves"));
  for (const { name, cast, parts } of heaps.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), surfaces.get(name));
    mesh.name = `masonry ${name}`;
    mesh.castShadow = cast && name !== "leaves";
    mesh.receiveShadow = true;
    mesh.geometry.computeBoundingSphere();
    scene.add(mesh);
  }
}
