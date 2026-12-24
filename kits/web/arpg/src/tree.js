// Dead, twisted trees: a ribbed trunk with roots that crawl over the ground, limbs that wind and fork.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { noise, rng } from "./noise.js";
import { SCENE } from "./scene.js";
import { weather } from "./stones.js";
import { TREES, height } from "./yard.js";

const UP = new THREE.Vector3(0, 1, 0);

/** A bent tube: points, radii; ribs = how deep its ridges are. */
function tube(points, radii, ribs, seed) {
  const thick = radii[0], sides = thick > 0.25 ? 26 : thick > 0.08 ? 12 : thick > 0.03 ? 7 : 4, n = points.length;
  const pos = new Float32Array(n * (sides + 1) * 3), uv = new Float32Array(n * (sides + 1) * 2), idx = [];
  const t = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), v = new THREE.Vector3();
  let run = 0;
  a.set(1, 0, 0);
  for (let i = 0; i < n; i++) {
    t.subVectors(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)]).normalize();
    a.addScaledVector(t, -a.dot(t)).normalize();
    b.crossVectors(t, a);
    if (i) run += points[i].distanceTo(points[i - 1]);
    for (let k = 0; k <= sides; k++) {
      const q = (k / sides) * Math.PI * 2, twist = q + run * 0.55;
      const rib = 1 + ribs * (0.34 * Math.sin(twist * 5 + seed) + 0.2 * Math.sin(twist * 9 + 2 * seed) + 0.5 * (noise(Math.cos(q) * 2 + seed, Math.sin(q) * 2, run * 1.5) - 0.5));
      v.copy(points[i]).addScaledVector(a, Math.cos(q) * radii[i] * rib).addScaledVector(b, Math.sin(q) * radii[i] * rib);
      v.toArray(pos, (i * (sides + 1) + k) * 3);
      uv.set([(k / sides) * Math.max(1, Math.round(thick * 5)), run / 1.1], (i * (sides + 1) + k) * 2);
      if (i && k) { const c = i * (sides + 1) + k, d = c - sides - 1; idx.push(d - 1, d, c - 1, d, c, c - 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function limb(parts, from, dir, r, long, depth, chance) {
  const steps = Math.max(4, Math.round(long / (0.1 + r))), points = [from.clone()], radii = [r], d = dir.clone(), s = chance() * 99;
  const bend = new THREE.Vector3();
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    bend.set(noise(k * 5 + s, 1) - 0.5, noise(k * 5 + s, 9) - 0.42, noise(k * 5 + s, 17) - 0.5);
    d.addScaledVector(bend, depth ? 0.62 : 0.24).normalize();
    points.push(points[i - 1].clone().addScaledVector(d, long / steps));
    radii.push(r * (1 - 0.72 * k) * (depth ? 1 : 1 + 0.12 * Math.sin(k * 14 + s)));
  }
  parts.push(tube(points, radii, r > 0.1 ? 0.5 : 0.15, s));
  if (depth >= 4 || r < 0.012) return;
  const forks = depth === 0 ? 6 : 2 + Math.floor(chance() * 3);
  for (let f = 0; f < forks; f++) {
    const k = depth === 0 ? 0.42 + 0.58 * (f + chance()) / forks : 0.3 + 0.7 * (f + chance()) / forks, i = Math.min(steps, Math.round(k * steps));
    const out = new THREE.Vector3(chance() - 0.5, 0.05 + 0.35 * chance(), chance() - 0.5).normalize();
    const way = d.clone().multiplyScalar(depth ? 0.55 : 0.3).addScaledVector(out, 1).normalize();
    limb(parts, points[i], way, radii[i] * (0.5 + 0.28 * chance()), long * (depth ? 0.55 + 0.25 * chance() : 0.42 + 0.22 * chance()), depth + 1, chance);
  }
}

function roots(parts, x, z, r, chance) {
  const many = 7;
  for (let i = 0; i < many; i++) {
    const a = ((i + 0.6 * chance()) / many) * Math.PI * 2, long = r * (3.4 + 3 * chance()), steps = 14, points = [], radii = [], s = chance() * 40;
    let px = x + Math.cos(a) * r * 0.45, pz = z + Math.sin(a) * r * 0.45, w = a;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      points.push(new THREE.Vector3(px, height(px, pz) + r * 1.15 * (1 - t) ** 3.2 + 0.05 * Math.sin(t * 9 + s) - 0.13 * t, pz));
      radii.push(r * 0.4 * (1 - 0.86 * t));
      w += (noise(t * 5 + s, 3) - 0.5) * 0.9;
      px += (Math.cos(w) * long) / steps; pz += (Math.sin(w) * long) / steps;
    }
    parts.push(tube(points, radii, 0.3, s));
  }
}

export function buildTrees(scene, bark) {
  const parts = [];
  for (const t of TREES) {
    const chance = rng(t.seed), [x, z] = t.at;
    limb(parts, new THREE.Vector3(x, height(x, z) - 0.2, z), new THREE.Vector3((chance() - 0.5) * 0.5, 1, 0.15 + (chance() - 0.5) * 0.4).normalize(), t.r, t.high * 0.62, 0, chance);
    roots(parts, x, z, t.r, chance);
  }
  if (SCENE.snow > 0) bark.onBeforeCompile = weather;
  const mesh = new THREE.Mesh(mergeGeometries(parts), bark);
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}
export { UP };
