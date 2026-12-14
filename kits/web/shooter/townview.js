// A generated town (map.town, gf level-make) drawn in grey boxes: paving, floors, walls cut at one storey so
// the camera sees into the rooms, sills under windows, knee-high ruins, cars, sandbags, planters, tanks.
// The boxes keep the sizes of the building contract (docs/guides/20-level-layout.md), so models can replace them.
// Walls of one look are merged into one mesh: a town is hundreds of pieces.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { HIGH, LOW, THICK } from "./map.js";

const LOOK = {
  street: [0x4a4845, 0.95],
  pavement: [0x8d877d, 0.9],
  lane: [0x6f6a60, 0.95],
  plaza: [0x9a9182, 0.9],
  yard: [0x75705f, 0.95],
  floor: [0x8a7f70, 0.85],
  wall: [0xb8ad9a, 0.92],
  top: [0x3a332d, 0.95],
  sill: [0xa89c88, 0.92],
  ruin: [0x8f8271, 0.95],
  car: [0x3c4650, 0.6],
  sandbag: [0x8f7d55, 1],
  planter: [0x6a6a5e, 0.9],
  round: [0x7d776c, 0.85],
};
// how tall each kind of cover is drawn (what stops bullets is map.js: tall kinds HIGH, the rest LOW)
const TALL_AS = { wall: HIGH, high: HIGH, sill: 0.95, ruin: 0.85, car: 1.45, sandbag: 0.9, planter: 0.75 };
const CAR = [4.2, 1.8];

function slab([x0, y0, x1, y1], top, thick, lift) {
  const g = new THREE.BoxGeometry(x1 - x0, thick, y1 - y0);
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  g.translate(cx, lift(cx, cy) + top - thick / 2, -cy);
  return g;
}

function bar(ax, ay, bx, by, height, width, lift, base = 0) {
  const len = Math.hypot(bx - ax, by - ay);
  const g = new THREE.BoxGeometry(len + (width === THICK ? THICK : 0), height, width);
  const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
  g.rotateY(Math.atan2(by - ay, bx - ax));
  g.translate(mx, Math.min(lift(ax, ay), lift(bx, by)) + base + height / 2 - 0.02, -my);
  return g;
}

/** Add the town to the scene; returns the meshes (one per look). */
export function buildTown(scene, map, lift, dress = (m) => m) {
  const t = map.town;
  if (!t) return [];
  const parts = Object.fromEntries(Object.keys(LOOK).map((k) => [k, []]));
  for (const r of t.lanes ?? []) parts.lane.push(slab(r, 0.03, 0.1, lift));
  for (const r of t.yards ?? []) parts.yard.push(slab(r, 0.035, 0.1, lift));
  for (const r of t.plazas ?? []) parts.plaza.push(slab(r, 0.06, 0.1, lift));
  for (const [x0, y0, x1, y1] of t.streets ?? []) {
    parts.pavement.push(slab([x0, y0, x1, y1], 0.14, 0.2, lift)); // the kerb: pavements stand 14 cm up
    const across = x1 - x0 < y1 - y0;
    const road = across ? [x0 + 1.5, y0, x1 - 1.5, y1] : [x0, y0 + 1.5, x1, y1 - 1.5];
    parts.street.push(slab(road, 0.05, 0.1, lift));
  }
  for (const b of t.buildings ?? []) parts.floor.push(slab(b.foot, 0.12, 0.2, lift));
  for (const [ax, ay, bx, by, kind = "low"] of map.cover) {
    if (kind === "low" || kind === "high") continue; // drawn by view.js as concrete barriers and brick walls
    if (kind === "car") {
      const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
      const turn = Math.atan2(by - ay, bx - ax);
      const [ux, uy] = [Math.cos(turn), Math.sin(turn)];
      parts.car.push(bar(mx - ux * CAR[0] * 0.5, my - uy * CAR[0] * 0.5, mx + ux * CAR[0] * 0.5, my + uy * CAR[0] * 0.5, 0.8, CAR[1], lift, 0.25));
      parts.car.push(bar(mx - ux * 1.2, my - uy * 1.2, mx + ux * 0.9, my + uy * 0.9, 0.5, CAR[1] - 0.2, lift, 1.0));
      continue;
    }
    const height = TALL_AS[kind] ?? LOW;
    parts[kind].push(bar(ax, ay, bx, by, height, kind === "sandbag" ? 0.7 : THICK, lift));
    if (kind === "wall") parts.top.push(bar(ax, ay, bx, by, 0.04, THICK + 0.01, lift, height)); // the cut: dark, so walls read from above
  }
  for (const [x, y, r] of t.rounds ?? []) {
    const g = new THREE.CylinderGeometry(r, r, 3, 24);
    g.translate(x, lift(x, y) + 1.5, -y);
    parts.round.push(g);
  }
  const out = [];
  for (const [k, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const [color, roughness] = LOOK[k];
    const mesh = new THREE.Mesh(mergeGeometries(list.map((g) => g.toNonIndexed())), dress(new THREE.MeshStandardMaterial({ color, roughness, metalness: k === "car" ? 0.3 : 0 })));
    mesh.castShadow = !["street", "pavement", "lane", "plaza", "yard", "floor"].includes(k);
    mesh.receiveShadow = true;
    mesh.name = `town-${k}`;
    scene.add(mesh);
    out.push(mesh);
  }
  return out;
}
