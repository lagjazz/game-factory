// The shooter's gun feel on screen: a flame out of the muzzle, spent cases that fly, ring off the ground and
// stay there, and a different strike on each thing a bullet hits (concrete chips, a spurt of earth, sparks off
// steel, blood), with bullet marks and blood left on the ground. Do not edit: change game.json instead.
import * as THREE from "three";
import { eject, flyCasing } from "./feel.js";

const around = (v) => (Math.random() - 0.5) * 2 * v;
const pick = (a, b) => a + Math.random() * (b - a);
const DIRT = [0.36, 0.28, 0.2];
const PALE = [0.78, 0.76, 0.73];
const BLOOD = [0.24, 0.02, 0.015];
const STAIN = [0.075, 0.009, 0.006]; // blood on the ground, drawn unlit: dark, or it reads as paint
const MAX_CASES = 360;
const MAX_MARKS = 520;
const MAX_FLAMES = 32;
// seen from 25 m up a real case is a pixel: these are drawn about twice their size, so they catch the eye
const CASE = {
  brass: { len: 0.11, r: 0.02, colour: new THREE.Color(0.85, 0.6, 0.22) },
  big: { len: 0.16, r: 0.026, colour: new THREE.Color(0.85, 0.6, 0.22) },
  shell: { len: 0.13, r: 0.03, colour: new THREE.Color(0.6, 0.08, 0.05) },
};

/**
 * @param {THREE.Scene} scene
 * @param {object} fx the shared effects (fx.parts are its particle pools)
 * @param {(x: number, y: number) => number} lift ground height
 * @param {{onTink?: (kind: string, at: number[]) => void}} [hooks]
 */
export function makeGunFx(scene, fx, lift, hooks = {}) {
  const { puffs, sparks, clods, flash, at3, now } = fx.parts;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e3 = new THREE.Euler();
  const v = new THREE.Vector3();
  const s3 = new THREE.Vector3();
  const hide = new THREE.Matrix4().makeScale(0, 0, 0);

  // ---- spent cases ----
  const caseMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1, 1, 1, 6).rotateZ(Math.PI / 2),
    new THREE.MeshStandardMaterial({ metalness: 0.85, roughness: 0.3 }),
    MAX_CASES,
  );
  caseMesh.frustumCulled = false;
  for (let i = 0; i < MAX_CASES; i++) caseMesh.setMatrixAt(i, hide);
  caseMesh.setColorAt(0, CASE.brass.colour);
  scene.add(caseMesh);
  let nextCase = 0;
  let flying = [];
  const placeCase = (slot, c) => {
    const k = CASE[c.kind];
    e3.set(0, c.yaw, c.turn, "YZX");
    m4.compose(v.set(c.x, c.z + k.r, -c.y), q.setFromEuler(e3), s3.set(k.len, k.r, k.r));
    caseMesh.setMatrixAt(slot, m4);
  };

  // ---- the flame out of the muzzle: three cones, one long ahead and two short to the sides ----
  const flameMesh = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.5, 1, 7).translate(0, 0.5, 0).rotateZ(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 3.6, 1.1), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    MAX_FLAMES * 3,
  );
  flameMesh.frustumCulled = false;
  flameMesh.renderOrder = 6;
  scene.add(flameMesh);
  const flames = [];

  // ---- marks on the ground: bullet holes and blood ----
  const markMesh = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 9).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    MAX_MARKS,
  );
  markMesh.frustumCulled = false;
  markMesh.renderOrder = 1;
  for (let i = 0; i < MAX_MARKS; i++) markMesh.setMatrixAt(i, hide);
  markMesh.setColorAt(0, new THREE.Color());
  scene.add(markMesh);
  let nextMark = 0;
  const colour = new THREE.Color();
  const mark = (x, y, size, rgb) => {
    const i = nextMark++ % MAX_MARKS;
    m4.compose(v.set(x, lift(x, y) + 0.03, -y), q.setFromAxisAngle(s3.set(0, 1, 0), Math.random() * 6), s3.set(size * pick(0.8, 1.3), 1, size * pick(0.6, 1)));
    markMesh.setMatrixAt(i, m4);
    markMesh.setColorAt(i, colour.setRGB(...rgb));
    markMesh.instanceMatrix.needsUpdate = true;
    markMesh.instanceColor.needsUpdate = true;
  };

  return {
    /** A shot leaves the gun: the flame, and the case if it throws one. look: feel(w). */
    shot(at, yaw, look, vehicle = false) {
      flames.push({ at, yaw, size: look.flash, t: 0 });
      if (!look.casing || vehicle) return;
      const c = eject([at[0], at[1], lift(at[0], at[1]) + at[2]], yaw, look.casing);
      const slot = nextCase++ % MAX_CASES;
      flying = flying.filter((f) => f.slot !== slot);
      flying.push({ slot, c });
      caseMesh.setColorAt(slot, CASE[look.casing].colour);
      caseMesh.instanceColor.needsUpdate = true;
    },
    /** A bullet strikes: what = body | wall | ground | vehicle; yaw is the way it was flying. */
    impact(at, what, yaw) {
      const time = now();
      const p = at3(at);
      const [bx, by] = [-Math.cos(yaw), -Math.sin(yaw)]; // back the way it came
      if (what === "body") {
        for (let i = 0; i < 3; i++) puffs.emit(time, p, { vel: [-bx * pick(0.5, 1.6) + around(0.5), pick(0.1, 0.7), by * pick(0.5, 1.6) + around(0.5)], drag: 3, life: pick(0.35, 0.7), from: 0.14, to: 0.5, tint: BLOOD, alpha: 0.8, turn: pick(0, 6) });
        for (let i = 0; i < 4; i++) clods.emit(time, p, [-bx * pick(1.5, 3.5) + around(0.8), pick(0.5, 2), by * pick(1.5, 3.5) + around(0.8)], pick(0.3, 0.55), pick(0.025, 0.045), 0.6);
        // dark drops thrown on past the body, not every hit
        if (Math.random() < 0.6) {
          const d = pick(0.4, 1.2);
          mark(at[0] - bx * d, at[1] - by * d, pick(0.1, 0.22), STAIN);
          for (let i = 0; i < 3; i++) {
            const f = d * pick(1.1, 2);
            mark(at[0] - bx * f + around(0.25), at[1] - by * f + around(0.25), pick(0.025, 0.06), STAIN);
          }
        }
        return;
      }
      if (what === "vehicle") {
        for (let i = 0; i < 9; i++) sparks.emit(time, p, [bx * pick(1, 5) + around(3), pick(0.5, 4), -by * pick(1, 5) + around(3)], pick(0.12, 0.35), 0.022, 6);
        flash(p, 0.5, 0.5, 0.03);
        if (Math.random() < 0.3) fx.tracer(at, [at[0] + bx * 5 + around(4), at[1] + by * 5 + around(4), at[2] + pick(1, 4)], "ricochet");
        return;
      }
      if (what === "wall") {
        for (let i = 0; i < 2; i++) sparks.emit(time, p, [bx * 2 + around(2), pick(0.5, 2.5), -by * 2 + around(2)], pick(0.08, 0.2), 0.018, 4);
        for (let i = 0; i < 5; i++) clods.emit(time, p, [bx * pick(1, 3.5) + around(1.2), pick(1, 3), -by * pick(1, 3.5) + around(1.2)], pick(0.4, 0.8), pick(0.025, 0.05), 0.4);
        puffs.emit(time, p, { vel: [bx * 0.8 + around(0.3), pick(0.3, 0.9), -by * 0.8 + around(0.3)], drag: 2.2, life: pick(0.7, 1.2), from: 0.15, to: 0.7, tint: PALE, alpha: 0.5, turn: pick(0, 6) });
        return;
      }
      // the ground: a spurt of earth thrown up, dust, a hole
      for (let i = 0; i < 6; i++) clods.emit(time, p, [around(1) + bx * 0.6, pick(2.5, 5), around(1) - by * 0.6], pick(0.4, 0.8), pick(0.03, 0.06), 0.5);
      puffs.emit(time, p, { vel: [around(0.2), pick(1.4, 2.4), around(0.2)], drag: 2.6, life: pick(0.6, 1), from: 0.1, to: 0.5, tint: DIRT, alpha: 0.55, turn: pick(0, 6) });
      mark(at[0], at[1], pick(0.06, 0.1), [0.05, 0.045, 0.04]);
    },
    update(dt) {
      // cases in the air; the ones lying still keep their place until 360 newer ones push them out
      const still = [];
      for (const f of flying) {
        let c = f.c;
        for (let s = 0; s < 2; s++) {
          c = flyCasing(c, dt / 2, lift);
          if (c.bounced) hooks.onTink?.(c.kind, [c.x, c.y]);
        }
        placeCase(f.slot, c);
        if (!c.rest) still.push({ slot: f.slot, c });
      }
      flying = still;
      caseMesh.instanceMatrix.needsUpdate = true;
      // flames live a frame or three
      let n = 0;
      for (const fl of flames) {
        fl.t += dt;
        if (fl.t > 0.05 || n > MAX_FLAMES * 3 - 3) continue;
        const k = 1 - fl.t / 0.05;
        const p = at3(fl.at);
        const [len, wide] = [1.0 * fl.size * pick(0.8, 1.25) * (0.6 + k * 0.4), 0.3 * fl.size];
        for (const [turn, l] of [[0, 1], [1.1, 0.42], [-1.1, 0.42]]) {
          e3.set(0, fl.yaw + turn, 0, "YZX");
          flameMesh.setMatrixAt(n++, m4.compose(p, q.setFromEuler(e3), s3.set(len * l, wide * l * 1.2, wide * l * 1.2)));
        }
      }
      flameMesh.count = n;
      flameMesh.instanceMatrix.needsUpdate = true;
      for (let i = flames.length - 1; i >= 0; i--) if (flames[i].t > 0.05) flames.splice(i, 1);
    },
  };
}
