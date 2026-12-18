// Node only, for check.mjs: how fast each character's planted feet slide over the ground as it walks and runs
// every way, through the game's own troops.js (gait.js, inertia.js, footlock.js at work). Centimetres a second;
// near 0 is right, tens of centimetres is a soldier skating.
import * as THREE from "three";
import { boneOf } from "../core/anim/gait.js";
import { loadBare } from "../core/anim/bare.mjs";
import { loadKit, makeTroop } from "./troops.js";

export const WAYS = [
  ["walk ahead", 0, 1.5], ["walk back", Math.PI, 1.5], ["walk side", Math.PI / 2, 1.5], ["walk diagonal", Math.PI / 4, 1.5],
  ["run ahead", 0, 4], ["run back", Math.PI, 3.5], ["run side", -Math.PI / 2, 4], ["run diagonal", (3 * Math.PI) / 4, 3.5],
  ["crouch ahead", 0, 1.4],
];

/** {way: cm/s} for one character GLB. */
export async function footSlide(glbPath) {
  const kit = loadKit(await loadBare(glbPath));
  const out = {};
  for (const [name, dir, speed] of WAYS) {
    const u = { x: 0, y: 0, vx: Math.cos(dir) * speed, vy: Math.sin(dir) * speed, alive: true, aimYaw: 0, moving: true, roll: 0, reload: 0, throwCool: 0, firedAt: -9, side: "us", alert: true, aware: 1, flinch: 0, hurtAt: -9, guns: [], gun: 0 };
    const sim = { time: 0, stance: () => (name.startsWith("crouch") ? "crouch" : "stand") };
    const troop = makeTroop(new THREE.Scene(), kit, {}, u);
    const feet = ["LeftFoot", "RightFoot"].map((f) => boneOf(troop.g, f));
    const dt = 1 / 60;
    const prev = [null, null];
    const was = [false, false];
    let sum = 0;
    let n = 0;
    for (let i = 0; i < 300; i += 1) {
      u.x += u.vx * dt;
      u.y += u.vy * dt;
      sim.time += dt;
      troop.draw(sim, dt, () => 0);
      troop.g.updateMatrixWorld(true);
      feet.forEach((f, k) => {
        const p = f.getWorldPosition(new THREE.Vector3());
        const down = troop.planted?.[k] ?? false;
        if (i > 30 && prev[k] && down && was[k]) {
          sum += Math.hypot(p.x - prev[k].x, p.z - prev[k].z) / dt;
          n += 1;
        }
        prev[k] = p;
        was[k] = down;
      });
    }
    out[name] = n ? Math.round((sum / n) * 100) : 0;
  }
  return out;
}
