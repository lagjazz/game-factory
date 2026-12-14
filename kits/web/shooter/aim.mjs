// Node only, for check.mjs: how far the gun in a soldier's hands points off the line its laser and bullets take,
// standing, walking every way, crouched and peeking, firing or not, through the game's own troops.js. Degrees;
// near 0 is right: a few degrees and the laser leaves the barrel at a visible angle.
import * as THREE from "three";
import { loadBare } from "../core/anim/bare.mjs";
import { MUZZLE } from "./sim.js";
import { loadKit, makeTroop } from "./troops.js";

export const POSES = [
  ["stand", 0, 0, "stand"], ["stand firing", 0, 0, "stand", true], ["peek firing", 0, 0, "peek", true],
  ...["ahead", "left", "back", "right"].flatMap((way, k) => [
    [`walk ${way}`, (k * Math.PI) / 2, 1.5, "stand", true], [`run ${way}`, (k * Math.PI) / 2, 3.5, "stand", true],
    [`crouch ${way}`, (k * Math.PI) / 2, 1.3, "crouch", true],
  ]),
];
const REACH = 10;

/** {pose: degrees} (the worst frame of each) for one character GLB holding one gun GLB. */
export async function aimError(charPath, gunPath, w = { rate: 8, mag: 30 }) {
  const kit = loadKit(await loadBare(charPath));
  const guns = { gun: (await loadBare(gunPath)).scene };
  const out = {};
  for (const [name, dir, speed, stance, firing] of POSES) {
    const u = { x: 0, y: 0, vx: Math.cos(dir) * speed, vy: Math.sin(dir) * speed, alive: true, aimYaw: 0, moving: speed > 0, roll: 0, reload: 0, throwCool: 0, firedAt: -9, side: "us", alert: true, aware: 1, flinch: 0, hurtAt: -9, guns: [{ name: "gun", w }], gun: 0 };
    const sim = {
      time: 0,
      stance: () => stance,
      laser: (s) => ({ to: [s.x + Math.cos(s.aimYaw) * REACH, s.y + Math.sin(s.aimYaw) * REACH, MUZZLE[stance]] }),
    };
    const troop = makeTroop(new THREE.Scene(), kit, guns, u);
    const dt = 1 / 60;
    let worst = 0;
    for (let i = 0; i < 180; i += 1) {
      u.x += u.vx * dt;
      u.y += u.vy * dt;
      sim.time += dt;
      if (firing && i % 8 === 0) u.firedAt = sim.time;
      troop.draw(sim, dt, () => 0);
      if (i < 30) continue;
      troop.g.updateMatrixWorld(true);
      const muzzle = troop.muzzle(new THREE.Vector3());
      const holder = troop.holder;
      const barrel = new THREE.Vector3(0, 1, 0).applyQuaternion(holder.getWorldQuaternion(new THREE.Quaternion()));
      const [x, y, z] = sim.laser(u).to;
      const want = new THREE.Vector3(x, z, -y).sub(muzzle);
      worst = Math.max(worst, THREE.MathUtils.radToDeg(barrel.angleTo(want)));
    }
    out[name] = Math.round(worst * 10) / 10;
  }
  return out;
}
