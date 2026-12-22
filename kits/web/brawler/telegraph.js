// A foe's big blow, announced on the floor (docs/VFX_AND_COMBAT_JUICE_SPEC.md, "敌人重击预警"): when a foe starts a
// heavy normal, a special or a super, a red fan opens from its feet along the way it faces, as far as the blow
// reaches, and fills from the apex out as the wind-up runs; it flashes and goes the moment the blow comes out, or
// at once if the foe is knocked out of it. A fixed pool of floor quads; textures tele_fan / tele_fan_line (HIT_FX).
import * as THREE from "three";
import { stand } from "./ground.js";
import { TEMPO, travelOf } from "./rules.js";

const POOL = 4;
const COLOUR = [1.0, 0.16, 0.08];

/** Is this move one the floor should warn of? Heavy normals, specials and supers; never a jab. */
export function warns(move) {
  return move.kind === "special" || move.kind === "super" || ((move.kind === "normal" || move.kind === "throw") && ["heavy", "crit_finisher"].includes(move.tier));
}

/** Seconds of the wind-up (clip start to the first blow) as the move really plays it, and how far it reaches. */
export function windup(move, row) {
  const first = row.hits[0].window[0];
  const slow = move.kind === "normal" ? TEMPO[move.tier]?.wind ?? 1 : 1;
  return { secs: first / ((row.rate ?? 1) * slow), reach: (row.hits[0].reach ?? 0.8) + travelOf(move) + 0.35 };
}

/** A rush announced `frames` (60 Hz) ahead: marked from the shout through its wind-up, as far as the charge goes. */
export function rushSpan(move, row, frames) {
  const w = windup(move, row);
  return { secs: frames / 60 + w.secs, reach: w.reach };
}

const floorMat = (map) => new THREE.MeshBasicMaterial({ map, color: new THREE.Color(...COLOUR), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });

export function makeTelegraphs(scene, maps) {
  if (!maps?.tele_fan || !maps?.tele_fan_line) return null;
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.45); // apex (v 0.05) at the origin
  const slots = Array.from({ length: POOL }, () => {
    const g = new THREE.Group();
    const fill = new THREE.Mesh(geo, floorMat(maps.tele_fan));
    const line = new THREE.Mesh(geo, floorMat(maps.tele_fan_line));
    for (const m of [fill, line]) ((m.renderOrder = 3), (m.frustumCulled = false));
    g.add(fill, line);
    g.visible = false;
    scene.add(g);
    return { g, fill, line, f: null, move: null, age: 0, secs: 1, reach: 1, out: 0 };
  });
  let next = 0;
  return {
    /** f started move (its row is f.row). */
    start(f, move) {
      if (f.team !== "enemy" || !warns(move) || !f.row?.hits?.length) return;
      const s = slots[next];
      next = (next + 1) % POOL;
      const { secs, reach } = windup(move, f.row);
      Object.assign(s, { f, move, age: 0, secs: Math.max(0.12, secs), reach, out: 0, warn: false });
      s.g.visible = true;
      this.place(s);
    },
    /** A foe announced a rush (sim event "warn"): the fan opens now, along the way it will go, and stays through
     * the charge's wind-up; it goes at once if the foe is knocked out of it. */
    warn(e, frames) {
      const row = e.f.char?.clips?.[e.move.clip];
      if (!row?.hits?.length) return;
      const s = slots[next];
      next = (next + 1) % POOL;
      const { secs, reach } = rushSpan(e.move, row, frames);
      Object.assign(s, { f: e.f, move: e.move, age: 0, secs, reach, out: 0, dir: e.dir, warn: true });
      s.g.visible = true;
      this.place(s);
    },
    place(s) {
      s.g.position.copy(stand(s.f.startX ?? s.f.x, s.f.startY ?? s.f.y, 0.03));
      // the fan opens along -z of its quad; turn that to the fighter's heading (sim yaw: atan2(dy, dx))
      s.g.rotation.set(0, (s.warn ? s.dir : s.f.heading ?? s.f.yaw) - Math.PI / 2, 0);
      s.line.scale.setScalar(s.reach);
    },
    update(dt) {
      for (const s of slots) {
        if (!s.g.visible || !s.f) {
          s.g.visible = false; // the warm-up shows every hidden thing for a frame: one without a fighter stays off
          continue;
        }
        s.age += dt;
        // knocked out of it (an announced rush stands still first, then charges)
        const cut = s.warn ? !["idle", "walk", "run", "crouch", "block", "attack"].includes(s.f.state) : s.f.move !== s.move || s.f.state !== "attack";
        if (s.age >= s.secs || cut) s.out += dt;
        if (s.out > (cut ? 0.06 : 0.16)) {
          s.g.visible = false;
          s.f = null;
          continue;
        }
        this.place(s);
        const k = Math.min(1, s.age / s.secs);
        s.fill.scale.setScalar(s.reach * (0.15 + 0.85 * k));
        const fade = s.out > 0 ? 1 - s.out / 0.16 : 1;
        const flash = s.out > 0 && !cut ? 1.6 : 1;
        s.fill.material.opacity = (0.35 + 0.6 * k) * fade * flash;
        s.line.material.opacity = (0.55 + 0.35 * Math.sin(s.age * 30) ** 2) * fade * flash;
      }
    },
    /** For the warm-up: one shown, so its material is built before play. */
    stand() {
      const s = slots[0];
      Object.assign(s, { f: { x: 0, y: 0, yaw: 0, state: "attack", move: "x" }, move: "x", age: 0, secs: 1, reach: 1, out: 0 });
      s.g.visible = true;
      this.place(s);
      s.fill.material.opacity = s.line.material.opacity = 0.5;
      return () => ((s.g.visible = false), (s.f = null));
    },
    clear() {
      slots.forEach((s) => ((s.g.visible = false), (s.f = null)));
    },
  };
}
