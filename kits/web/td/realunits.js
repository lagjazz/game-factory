// Bought models (GLB) made by the factory (factory/workers/td_units.py): one top node per moving part,
// named after its role (body, turret, barrel, rotor, tail, leg_1 ...), its position is where it turns.
import * as THREE from "three";
import { gltf } from "../three/environment.js";

export const roleOf = (node) => node.split(/[_.]/)[0];
// which of `steps` baked walk frames to show at a stride angle (radians: a full turn is one stride)
export const stepOf = (stride, steps) => Math.floor((((stride / (2 * Math.PI)) % 1) + 1) % 1 * steps) % steps;

// Spider legs (spider_<set>_<n>, made by td_units_blender.py) walk in two sets of four: while one set stands,
// the other swings forward round its hip and lifts. GAIT: leg cycles per stride turn (a stride turns 9 times a second).
export const GAIT = 0.55;
export const SWING = THREE.MathUtils.degToRad(15);
const LIFT = THREE.MathUtils.degToRad(12);

/** How one leg at hip `at` ([x, y, z], three.js: +x forward, z to the side) of `set` stands at `stride`:
 * yaw about up, lift about the forward axis (times axis, which is the sign that raises its tip). */
export function spiderLeg(at, set, stride) {
  const side = Math.sign(at[2]) || 1;
  const phase = stride * GAIT + set * Math.PI;
  return { yaw: side * SWING * Math.sin(phase), lift: Math.max(0, Math.cos(phase)) * LIFT, axis: -side };
}

// a node is one mesh or a group of meshes (one per material); each becomes its own instanced part
export function partsOf(scene, dress) {
  const parts = [];
  for (const node of scene.children) {
    const at = node.position.toArray();
    node.traverse((m) => {
      if (!m.isMesh) return;
      const geo = m.geometry.clone();
      if (m !== node) geo.applyMatrix4(m.matrix);
      const role = roleOf(node.name);
      const nth = Number(node.name.split(/[_.]/)[1]);
      parts.push({ role, at, geo, material: dress(m.material), ...(role === "frame" && { step: nth }), ...(role === "spider" && { set: nth }) });
    });
  }
  const steps = new Set(parts.filter((p) => p.role === "frame").map((p) => p.step)).size;
  for (const p of parts) if (p.role === "frame") p.steps = steps;
  return parts;
}

// {name: parts}; a game built without the asset library has no units.json and keeps its box models
export async function loadUnits(dir, dress) {
  const list = await fetch(dir + "units.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const out = {};
  await Promise.all(Object.entries(list).map(async ([name, file]) => {
    out[name] = partsOf((await gltf.loadAsync(dir + file)).scene, dress);
  }));
  return out;
}

// bought paint is too clean and too shiny for this light
export function dressWith(weathered) {
  const made = new Map();
  return (m) => {
    if (!made.has(m)) {
      const mat = new THREE.MeshStandardMaterial({ map: m.map, color: m.map ? 0xffffff : m.color, roughness: 0.72, metalness: 0.15, emissive: m.emissive, emissiveIntensity: m.emissiveIntensity * 3 }); // our bosses glow
      if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
      made.set(m, weathered(mat, { camo: false }));
    }
    return made.get(m);
  };
}
