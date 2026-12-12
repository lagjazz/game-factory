// Grey-box vehicles and guns made of boxes and cylinders. Forward is +x, up is +y, metres.
// A model is a list of parts; `role` says how a part moves:
//   body | turret (turns to aim, around `at`) | barrel (on the turret, kicks back) | rotor (spins flat) | tail (spins upright) | leg
// A real model (GLB, see realunits.js) replaces one when the game has it; its nodes are named after the roles.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const C = { olive: 0x59613f, dark: 0x2c2f2b, steel: 0x70757a, black: 0x17191a, sand: 0xb59a6a, sandDark: 0x8a744d, red: 0x7a3a2c, skin: 0xb98a66, glass: 0x1e2f3a, concrete: 0x8f8d86, bag: 0xa08d63, white: 0xd8d6cc };

function tint(geo, color) {
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return geo;
}
const box = (color, sx, sy, sz, x = 0, y = 0, z = 0, rz = 0) => tint(new THREE.BoxGeometry(sx, sy, sz).rotateZ(rz).translate(x, y, z), color);
const tube = (color, r, len, x = 0, y = 0, z = 0, r2 = r) => tint(new THREE.CylinderGeometry(r2, r, len, 12).rotateZ(-Math.PI / 2).translate(x, y, z), color); // along x
const drum = (color, r, h, x = 0, y = 0, z = 0, r2 = r, seg = 16) => tint(new THREE.CylinderGeometry(r2, r, h, seg).translate(x, y, z), color); // upright
const wheel = (r, w, x, y, z) => tint(new THREE.CylinderGeometry(r, r, w, 14).rotateX(Math.PI / 2).translate(x, y, z), C.black);
const both = (f) => [f(1), f(-1)];
const part = (role, at, ...geos) => ({ role, at, geo: mergeGeometries(geos.flat(Infinity)) });

const tracks = (len, w, h, z) => both((s) => [box(C.black, len, h, w, 0, h / 2, z * s), box(C.black, len * 0.8, h * 0.5, w, 0, h * 0.2, z * s), ...[-0.36, -0.12, 0.12, 0.36].map((k) => wheel(h * 0.42, w + 0.06, len * k, h * 0.45, z * s))]);

function bags(r, n, h = 1) {
  const out = [];
  for (let row = 0; row < h; row++)
    for (let i = 0; i < n; i++) {
      const a = ((i + row * 0.5) / n) * Math.PI * 2;
      out.push(tint(new THREE.BoxGeometry(0.34, 0.22, ((Math.PI * 2 * r) / n) * 0.96).rotateY(-a).translate(Math.cos(a) * r, 0.11 + row * 0.22, Math.sin(a) * r), (i + row) % 3 ? C.bag : C.sandDark));
    }
  return out;
}
const pad = () => box(C.concrete, 1.96, 0.12, 1.96, 0, 0.06, 0);

const enemy = { paint: 0x8b7a55, dark: 0x6a5c3f };

export const MODELS = {
  // ---- guns ----
  mg: () => [
    part("body", [0, 0, 0], pad(), bags(0.8, 11, 3), drum(C.dark, 0.14, 0.7, 0, 0.45)),
    part("turret", [0, 0.9, 0], box(C.olive, 0.5, 0.26, 0.26), box(C.dark, 0.3, 0.3, 0.2, 0, -0.05, 0.26), box(C.steel, 0.06, 0.6, 0.85, 0.12, 0.08, 0), drum(C.olive, 0.17, 0.28, -0.55, 0.28), drum(C.olive, 0.2, 0.5, -0.55, -0.1), box(C.olive, 0.5, 0.12, 0.5, -0.5, -0.4, 0)),
    part("barrel", [0, 0.94, 0], both((s) => tube(C.black, 0.055, 1, 0.65, 0, 0.075 * s))),
  ],
  gun: () => [
    part("body", [0, 0, 0], pad(), bags(0.92, 13, 1)),
    part("turret", [0, 0.5, 0], drum(C.dark, 0.5, 0.2, 0, -0.2), both((s) => [wheel(0.36, 0.16, -0.1, -0.1, 0.48 * s), box(C.olive, 1.2, 0.1, 0.1, -0.7, -0.25, 0.3 * s, 0.15)]), box(C.olive, 0.07, 0.7, 1.1, 0.2, 0.3, 0), box(C.olive, 0.6, 0.35, 0.4, -0.1, 0.25, 0)),
    part("barrel", [0, 0.82, 0], tint(new THREE.CylinderGeometry(0.09, 0.13, 1.9, 12).rotateZ(-Math.PI / 2 + 0.45).translate(0.75, 0.38, 0), C.olive), tint(new THREE.CylinderGeometry(0.14, 0.14, 0.26, 12).rotateZ(-Math.PI / 2 + 0.45).translate(1.55, 0.77, 0), C.black)),
  ],
  at: () => [
    part("body", [0, 0, 0], pad(), box(C.olive, 1.3, 0.5, 1.3, 0, 0.35, 0), drum(C.dark, 0.35, 0.3, 0, 0.72)),
    part("turret", [0, 1.05, 0], box(C.dark, 0.5, 0.4, 0.4), both((s) => [box(C.olive, 1.3, 0.46, 0.46, 0.05, 0.12, 0.48 * s, 0.14), ...[-0.1, 0.1].flatMap((y) => [-0.1, 0.1].map((z) => tube(C.red, 0.075, 0.08, 0.69, 0.22 + y, 0.48 * s + z)))]), box(C.glass, 0.14, 0.2, 0.26, 0.25, 0.3, 0)),
  ],
  aa: () => [
    part("body", [0, 0, 0], pad(), drum(C.concrete, 0.75, 0.4, 0, 0.3, 0, 0.6), drum(C.dark, 0.45, 0.25, 0, 0.6)),
    part("turret", [0, 0.95, 0], box(C.olive, 0.8, 0.5, 0.7), box(C.dark, 0.05, 0.55, 0.75, -0.55, 0.55, 0, 0.35), box(C.steel, 0.4, 0.06, 0.06, -0.4, 0.35, 0)),
    part("barrel", [0, 1.08, 0], both((s) => [tint(new THREE.CylinderGeometry(0.045, 0.06, 1.3, 10).rotateZ(-Math.PI / 2 + 0.7).translate(0.6, 0.52, 0.26 * s), C.black), tint(new THREE.CylinderGeometry(0.045, 0.06, 1.3, 10).rotateZ(-Math.PI / 2 + 0.7).translate(0.62, 0.36, 0.26 * s), C.black)])),
  ],
  // ---- enemies ----
  soldier: () => [
    part("body", [0, 0, 0], box(enemy.paint, 0.3, 0.55, 0.46, 0, 1.0, 0), box(C.sandDark, 0.2, 0.4, 0.36, -0.22, 1.05, 0), drum(C.skin, 0.13, 0.22, 0, 1.38), drum(enemy.dark, 0.19, 0.16, 0, 1.5, 0, 0.12), tube(C.black, 0.04, 0.85, 0.3, 1.05, 0.08), box(enemy.paint, 0.4, 0.12, 0.12, 0.2, 1.05, 0.2), box(enemy.paint, 0.3, 0.12, 0.12, 0.16, 1.05, -0.18)),
    part("leg", [0, 0.75, 0.12], box(enemy.dark, 0.18, 0.72, 0.17, 0, -0.36, 0), box(C.black, 0.28, 0.12, 0.17, 0.05, -0.7, 0)),
    part("leg", [0, 0.75, -0.12], box(enemy.dark, 0.18, 0.72, 0.17, 0, -0.36, 0), box(C.black, 0.28, 0.12, 0.17, 0.05, -0.7, 0)),
  ],
  jeep: () => [
    part("body", [0, 0, 0], box(enemy.paint, 2.6, 0.5, 1.25, 0, 0.62, 0), box(enemy.paint, 0.9, 0.22, 1.15, 0.82, 0.94, 0), box(C.glass, 0.06, 0.36, 1.05, 0.34, 1.08, 0, 0.3), box(enemy.dark, 0.9, 0.2, 1.1, -0.8, 0.9, 0), both((s) => [wheel(0.36, 0.26, 0.82, 0.36, 0.6 * s), wheel(0.36, 0.26, -0.82, 0.36, 0.6 * s)]), box(C.black, 0.12, 0.2, 1.3, 1.32, 0.5, 0)),
    part("turret", [-0.35, 1.3, 0], drum(C.dark, 0.06, 0.5, 0, -0.15), box(C.dark, 0.4, 0.16, 0.14, 0.05, 0.15, 0), tube(C.black, 0.04, 0.8, 0.55, 0.15, 0), box(enemy.dark, 0.05, 0.4, 0.5, 0.2, 0.15, 0)),
    ],
  tank: () => [
    part("body", [0, 0, 0], tracks(3.6, 0.48, 0.72, 0.82), box(enemy.paint, 3.3, 0.42, 1.5, 0, 0.72, 0), box(enemy.paint, 0.9, 0.3, 1.5, 1.45, 0.72, 0, -0.5), box(enemy.dark, 3.5, 0.08, 0.56, 0, 0.8, 0.83), box(enemy.dark, 3.5, 0.08, 0.56, 0, 0.8, -0.83), box(C.dark, 0.7, 0.12, 1.1, -1.25, 0.96, 0)),
    part("turret", [-0.1, 0.95, 0], drum(enemy.dark, 0.72, 0.14, 0, 0.04), box(enemy.paint, 1.5, 0.48, 1.25, -0.1, 0.32, 0), box(enemy.paint, 0.5, 0.36, 0.95, 0.7, 0.3, 0), drum(enemy.dark, 0.22, 0.16, -0.25, 0.62, 0.28), box(enemy.dark, 0.5, 0.3, 1, -1, 0.3, 0)),
    part("barrel", [-0.1, 1.27, 0], tube(enemy.dark, 0.1, 2.1, 1.85, 0, 0, 0.075), tube(C.dark, 0.13, 0.4, 1.8, 0, 0)),
  ],
  heli: () => [
    part("body", [0, 0, 0], tint(new THREE.SphereGeometry(0.75, 16, 12).scale(1.9, 0.95, 0.9), enemy.paint), tint(new THREE.SphereGeometry(0.5, 14, 10).scale(1.2, 0.9, 1).translate(1, 0.1, 0), C.glass), tint(new THREE.CylinderGeometry(0.12, 0.32, 2.6, 10).rotateZ(Math.PI / 2).translate(-2.2, 0.15, 0), enemy.paint), box(enemy.dark, 0.5, 0.9, 0.08, -3.3, 0.5, 0, -0.3), box(enemy.dark, 0.5, 0.06, 2.6, -0.1, -0.15, 0), both((s) => [tube(C.dark, 0.17, 0.9, 0, -0.3, 1.1 * s), tube(C.black, 0.04, 2, 0.2, -0.95, 0.5 * s)]), drum(C.dark, 0.12, 0.4, 0, 0.85)),
    part("rotor", [0, 1.05, 0], box(C.black, 5.6, 0.04, 0.2), box(C.black, 0.2, 0.04, 5.6)),
    part("tail", [-3.35, 0.55, 0.14], box(C.black, 1.1, 0.1, 0.04), box(C.black, 0.1, 1.1, 0.04)),
  ],
};

// vehicles that only exist as bought models: the box drawn when the game was built without them
export const BOX = {
  technical: "jeep",
  mrap: "jeep",
  truck: "jeep",
  apc: "jeep",
  rocket_truck: "jeep",
  heavy_tank: "tank",
  walker: "tank",
  hover: "tank",
  siege: "tank",
  bomber: "heli",
  ifv: "tank",
  aa_tank: "tank",
};
export const boxOf = (name) => (MODELS[name] ? name : BOX[name]);

export function commandPost() {
  return mergeGeometries([
    box(C.concrete, 3.4, 1.8, 5.6, 0.4, 0.9, 0), box(C.olive, 3.7, 0.2, 5.9, 0.4, 1.9, 0), box(C.dark, 0.1, 0.35, 3.6, -1.33, 1.2, 0), box(C.concrete, 1.8, 1.1, 2.2, 1, 2.5, -0.8),
    drum(C.steel, 0.05, 3.2, 1.4, 4.4, -0.8), box(C.red, 0.9, 0.5, 0.04, 0.95, 5.6, -0.8), ...[-2, -1, 0, 1, 2].map((k) => box(C.bag, 0.5, 0.6, 0.95, -1.75, 0.3, k * 1.05)),
    tint(new THREE.SphereGeometry(0.75, 14, 8, 0, Math.PI * 2, 0, 1.1).rotateZ(-0.9).translate(0.7, 2.6, 1.6), C.white),
  ].flat(Infinity).map((g) => (g.index ? g.toNonIndexed() : g)));
}
