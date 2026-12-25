// The new magic as things to be seen: each call is one moment of a spell, asked for by play.js when the fight says so.
import * as THREE from "three";
import { height } from "../yard.js";
import { buildBolts } from "./bolts.js";
import { buildBlades, buildCrystals } from "./crystal.js";
import { buildBell, buildHole, buildPhoenix, buildRings, buildStars } from "./great.js";
import { buildWarp } from "./warp.js";

const R = (s) => (Math.random() - 0.5) * 2 * s;
const V = (x, y, z) => new THREE.Vector3(x, height(x, z) + y, z);

export function buildMagic({ scene, camera, composer, spells }) {
  const { dust, haze, shine, marks } = spells;
  const warp = buildWarp(composer, camera), bolts = buildBolts(scene), ice = buildCrystals(scene, dust), blades = buildBlades(scene, dust), hole = buildHole(scene), birds = [buildPhoenix(scene, dust), buildPhoenix(scene, dust)], stars = buildStars(scene), bell = buildBell(scene), rings = buildRings(scene, height);
  let time = 0, toll = null, still = null;
  /** Sparks thrown from a place: how many, how fast, in which colour. */
  const burst = (x, y, z, n, speed, colour, { size = 0.05, life = 0.8, up = 0.6, gravity = 6, flat = false } = {}) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = speed * (0.3 + 0.7 * Math.random()); dust.add(x + R(0.15), y + R(0.15), z + R(0.15), Math.cos(a) * s, flat ? 0.3 : speed * up * Math.random(), Math.sin(a) * s, colour, size * (0.6 + 0.8 * Math.random()), life * (0.5 + 0.7 * Math.random()), gravity, 1.6); } };
  const cloud = (x, z, n, colour, alpha, size, wide = 0.8) => { for (let i = 0; i < n; i++) haze.add(x + R(wide), height(x, z) + 0.4 + Math.random(), z + R(wide), R(0.6), 0.3 + 0.5 * Math.random(), R(0.6), colour, alpha, size * (0.7 + 0.6 * Math.random()), 1.2 + Math.random()); };

  const magic = {
    warp, bolts, rings, burst, cloud,
    /** Under whoever begins a spell. */
    sign(x, z, colour, big = 1.5, seconds = 0.9) { rings.sign(x, z, big, colour, seconds); },
    chain(path, wet) {
      const at = path.map((p, i) => V(p.x, i ? (p.high ?? 1.4) * 0.62 : 1.55, -p.y));
      for (let i = 1; i < at.length; i++) {
        const a = at[i - 1], b = at[i];
        bolts.arc(a, b, 0.34 + 0.05 * i, { width: i === 1 ? 0.034 : 0.026, branches: 4, strength: 1.1 });
        bolts.arc(b, V(b.x + R(0.9), 0.02, b.z + R(0.9)), 0.3, { width: 0.014, branches: 1, rough: 0.25 });
        burst(b.x, b.y, b.z, 22, 5, [2.2, 3.6, 7], { size: 0.045, life: 0.5 });
        marks.stamp([b.x, b.z], 0.6, [0, 0, 0, 0.6]);
        if (wet) for (let k = 0; k < 4; k++) bolts.arc(V(b.x, 0.05, b.z), V(b.x + R(2.2), 0.05, b.z + R(2.2)), 0.45, { width: 0.018, rough: 0.22, branches: 1 });
      }
      const last = at.at(-1);
      shine(at[1].x, at[1].y + 0.6, at[1].z, [0.45, 0.65, 1], 90, 0.35); if (at.length > 2) shine(last.x, last.y + 0.6, last.z, [0.45, 0.65, 1], 70, 0.45);
      warp.flash(0.035);
    },
    spike(x, z, yaw, wide, row) {
      const n = 2 + Math.floor(row / 3);
      for (let i = 0; i < n + 2; i++) { const s = R(wide), px = x - Math.sin(yaw) * s, pz = z - Math.cos(yaw) * s, mid = 1 - Math.abs(s) / (wide + 0.01); ice.grow(px, height(px, pz), pz, { high: (0.7 + 1.25 * mid) * (0.75 + 0.5 * Math.random()) * (0.75 + row * 0.055), wide: 0.1 + 0.11 * mid + 0.05 * Math.random(), lean: 0.12 + 0.55 * (1 - mid), way: Math.atan2(-Math.cos(yaw) * s, -Math.sin(yaw) * s) + R(0.5), seconds: 1.5 + 0.5 * Math.random(), wait: 0.05 * Math.random() }); }
      marks.stamp([x, z], wide + 0.5, [0, 0.95, 0, 0]);
      burst(x, height(x, z) + 0.2, z, 16, 3.2, [1.3, 2.4, 4.6], { size: 0.05, up: 1.3, gravity: 9 });
      cloud(x, z, 1, [0.12, 0.17, 0.25], 0.28, 1.4, wide * 0.5);
      if (row % 4 === 1) shine(x, height(x, z) + 0.9, z, [0.35, 0.65, 1], 55, 0.6);
    },
    fling(x, z) { burst(x, height(x, z) + 1.4, z, 8, 2, [1.4, 0.9, 4], { size: 0.05, life: 0.35, gravity: 0 }); },
    stab(x, z) { const y = height(x, z) + 1.1; burst(x, y, z, 16, 4.5, [2, 1.3, 5.2], { size: 0.05, life: 0.4, gravity: 3 }); dust.add(x, y, z, 0, 0, 0, [5, 3.6, 9], 0.75, 0.12); shine(x, y, z, [0.6, 0.45, 1], 30, 0.25); },
    collapse(x, z) {
      const p = V(x, 1.2, z);
      warp.hole(p, 0, 0); hole.show(p, 0, time);
      warp.ring(p, 7, 0.055, 0.7); warp.flash(0.05);
      rings.wave(x, z, 5.5, [1.1, 0.42, 2.4], 0.6, 0.16);
      burst(x, p.y, z, 150, 11, [2.6, 1.1, 6], { size: 0.06, life: 0.9, up: 0.7, gravity: 2 }); burst(x, p.y, z, 40, 5, [7, 5, 9], { size: 0.05, life: 0.6 });
      shine(x, p.y + 0.5, z, [0.6, 0.3, 1], 130, 0.6); marks.stamp([x, z], 2.6, [0, 0, 0, 0.85]); cloud(x, z, 8, [0.07, 0.04, 0.12], 0.5, 2.4, 1.6);
    },
    star(x, z, big) {
      const p = V(x, 0.6, z);
      spells.blast(x, z, 0.8 + 1.5 * big); spells.earth(x, z, 0.6 + 1.6 * big);
      warp.ring(p, 4 + 5 * big, 0.02 + 0.045 * big, 0.45 + 0.3 * big); rings.wave(x, z, 2 + 4.2 * big, [2.2, 0.7, 0.15], 0.55, 0.14);
      if (big > 0.9) { warp.flash(0.09); shine(x, 2, z, [1, 0.5, 0.18], 210, 0.9); for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283 + R(0.2); for (let k = 1; k < 7; k++) marks.stamp([x + Math.cos(a + R(0.12)) * k * 0.55, z + Math.sin(a + R(0.12)) * k * 0.55], 0.5 - k * 0.035, [1, 0, 0, 0.8]); } burst(x, p.y, z, 130, 12, [6, 2, 0.35], { size: 0.07, life: 1.4, up: 0.9 }); }
    },
    still(x, z, seconds) { still = { x, z, t: 0, seconds }; warp.stop(V(x, 1, z), seconds); rings.wave(x, z, 13, [0.7, 1.3, 2.6], 0.8, 0.12); rings.sign(x, z, 3.2, [0.5, 0.9, 1.8], seconds); },
    /** Poison thrown on the ground. */
    splash(x, z) { const y = height(x, z) + 0.3; burst(x, y, z, 34, 5, [1.3, 4.2, 0.55], { size: 0.08, life: 0.6, up: 0.9, gravity: 9 }); cloud(x, z, 2, [0.05, 0.11, 0.016], 0.35, 1.4); marks.stamp([x, z], 1.3, [0, 0, 1, 0]); shine(x, y + 0.6, z, [0.45, 1, 0.16], 45, 0.4); },
    toll(x, z, n) {
      toll = { hit: 1, n };
      const p = V(x, 1.2, z);
      warp.ring(p, 15, 0.03 + 0.012 * n, 0.9); warp.flash(0.025 + 0.012 * n);
      for (let i = 0; i < 3; i++) rings.wave(x, z, 9 + 3 * i, [1.2, 0.74, 0.25], 0.7 + 0.22 * i, 0.06);
      shine(x, 4.2, z, [1, 0.72, 0.32], 105, 0.9); burst(x, height(x, z) + 3.4, z, 70, 9, [5, 3.2, 1], { size: 0.05, life: 1, up: 0.2, gravity: 3 });
    },
    react(how, x, z) {
      const y = height(x, z) + 0.9;
      if (how === "shatter") { for (let i = 0; i < 9; i++) { const a = Math.random() * 6.283; ice.grow(x + Math.cos(a) * 0.4, y - 0.9, z + Math.sin(a) * 0.4, { high: 1 + Math.random(), wide: 0.12, lean: 0.85, way: a + 1.57, seconds: 0.45 }); } burst(x, y, z, 70, 9, [1.8, 3.2, 6], { size: 0.06, life: 0.7 }); warp.ring(V(x, 0.9, z), 3.5, 0.03, 0.4); shine(x, y, z, [0.5, 0.8, 1], 110, 0.4); }
      if (how === "toxic") { burst(x, y, z, 90, 8, [1.5, 5, 0.6], { size: 0.08, life: 0.9 }); cloud(x, z, 9, [0.06, 0.13, 0.02], 0.5, 2, 1.3); rings.wave(x, z, 3.4, [0.6, 1.9, 0.26], 0.5, 0.2); marks.stamp([x, z], 2.2, [0.5, 0, 0.95, 0]); shine(x, y, z, [0.5, 1, 0.2], 130, 0.5); }
      if (how === "steam") { cloud(x, z, 14, [0.32, 0.34, 0.37], 0.5, 2.2, 1.2); burst(x, y, z, 40, 6, [2.4, 2.6, 3], { size: 0.05, life: 0.5 }); warp.ring(V(x, 0.9, z), 3, 0.025, 0.5); shine(x, y, z, [1, 0.8, 0.6], 80, 0.35); }
    },
    /** What the fight keeps going, drawn afresh each frame. ahead: seconds since its last step. */
    follow(sim, dt, ahead) {
      const swords = [], falling = [];
      const fowls = [];
      let any = null, tolling = null;
      for (const s of sim.shots) {
        if (s.kind === "blade") { const x = s.x + s.vx * ahead, z = -(s.y + s.vy * ahead), wait = s.wait > 0, up = wait ? 1.5 + 0.25 * Math.sin(time * 6 + s.i) : 1.15; swords.push({ at: V(x, up, z), way: wait ? new THREE.Vector3(R(0.02), 1, R(0.02)) : new THREE.Vector3(s.vx, 0, -s.vy), size: (s.by === sim.player ? 1 : 1.35) * (wait ? Math.min(1, Math.max(0.05, (s.by === sim.player ? 1.2 - s.wait : 2.4 - s.wait) * 1.4)) : 1.05), trail: !wait, foe: s.team === "enemy" }); }
        if (s.kind === "phoenix") fowls.push(s);
      }
      for (const z of sim.hazards) {
        if (z.kind === "hole") any = z;
        if (z.kind === "pool") { const k = Math.min(1, z.t * 4, (3.5 - z.t) * 1.5); marks.stamp([z.x + R(0.35), -z.y + R(0.35)], 1.25 * k, [0, 0, 0.9, 0]); if (Math.random() < 0.35) dust.add(z.x + R(0.8), height(z.x, -z.y) + 0.06, -z.y + R(0.8), 0, 0.9 + Math.random(), 0, [1.1, 3.6, 0.5], 0.06 + 0.06 * Math.random(), 0.6, 0.5, 0.8); if (Math.random() < 0.04) cloud(z.x, -z.y, 1, [0.05, 0.1, 0.016], 0.22, 1.2, 0.6); }
        if (z.kind === "bell") tolling = z;
        if (z.kind === "star" && z.t > 0) { const k = z.t / z.at, up = 17 * (1 - k); falling.push({ at: V(z.x - up * 0.42, up + 0.3, -z.y - up * 0.2), size: 0.3 + 0.75 * z.big, z }); marks.stamp([z.x, -z.y], (1 + 1.6 * z.big) * (0.4 + 0.6 * k), [0.35 * k, 0, 0, 0.5 * k]); }
      }
      blades.draw(swords, time); stars.draw(falling, time);
      for (const q of falling) for (let i = 0; i < 6; i++) dust.add(q.at.x + R(q.size * 0.7), q.at.y + R(q.size * 0.7), q.at.z + R(q.size * 0.7), -4 + R(1.5), 7 + R(2), -2 + R(1.5), Math.random() > 0.6 ? [9, 5, 1.6] : [6, 1.7, 0.3], 0.1 + 0.3 * q.size * Math.random(), 0.3 + 0.4 * Math.random(), 0, 1.5);
      if (any) {
        const k = Math.min(1, any.t / 0.4), p = V(any.x, 1.2, -any.y), size = k * (1.35 + 0.1 * Math.sin(time * 14));
        hole.show(p, size, time, k); warp.hole(p, 1.15 * k, 0.75 * k);
        for (let i = 0; i < 9; i++) { const a = Math.random() * 6.283, r = 2 + 3.4 * Math.random(); dust.add(p.x + Math.cos(a) * r, height(p.x, p.z) + 0.1 + Math.random() * 1.8, p.z + Math.sin(a) * r, (-Math.cos(a) * 1.4 - Math.sin(a)) * r * 1.6, 0.5, (-Math.sin(a) * 1.4 + Math.cos(a)) * r * 1.6, [1.7, 0.8, 4.4], 0.04 + 0.05 * Math.random(), 0.5, 0, 0.4); }
        marks.stamp([p.x, p.z], 1.5, [0, 0, 0, 0.6]);
        if (!(any.lamp?.left > 0.3)) any.lamp = shine(p.x, p.y + 1, p.z, [0.55, 0.28, 1], 60, 0.8);
      } else if (hole) { hole.show(V(0, 0, 0), 0, time); warp.hole(V(0, 0, 0), 0, 0); }
      birds.forEach((bird, i) => {
        const fowl = fowls[i];
        if (!fowl) return bird.hide();
        const foe = fowl.team === "enemy", x = fowl.x + fowl.vx * ahead, z = -(fowl.y + fowl.vy * ahead), k = Math.min(1, fowl.left * 2.6, (1.9 - fowl.left) * 5), p = V(x, 1.75, z);
        bird.show(p, Math.atan2(-fowl.vx, fowl.vy), foe ? 1.05 : 1.2, time, k, foe);
        for (let i = 0; i < 3; i++) marks.stamp([x + R(1), z + R(1)], 0.8, [0.9, 0, 0, 0.8]);
        if (!(fowl.lamp?.left > 0.3)) fowl.lamp = shine(x, 2.2, z, foe ? [1, 0.2, 0.14] : [1, 0.5, 0.16], 130, 0.9);
        fowl.lamp.l.position.set(x, p.y + 0.4, z);
      });
      if (sim.finale) {                                        // the end: the whole bell hangs over the tower again
        const q = sim.finale, k = Math.min(1, q.t / 2.5), p = V(q.x, 9.2 - 1.6 * k, q.z);
        toll ??= { hit: 0 }; toll.hit *= Math.exp(-3 * dt);
        bell.show(p, 2.3, 0.3 * Math.sin((q.t - 2.6) * 3.14) * k, time, k, toll.hit);
        for (let i = 0; i < 3; i++) { const a = Math.random() * 6.283, s = 2 + 7 * Math.random(); dust.add(p.x + Math.cos(a) * s, height(p.x, p.z) + 0.2, p.z + Math.sin(a) * s, 0, 0.8 + Math.random(), 0, [3.4, 2.3, 0.9], 0.04 + 0.04 * Math.random(), 2.4, -0.2, 0.2); }
      } else if (tolling) {
        const k = Math.min(1, tolling.t / 0.5, (3.35 - tolling.t) / 0.4), p = V(tolling.x, 6.2 - 0.6 * k, -tolling.y);
        toll ??= { hit: 0 }; toll.hit *= Math.exp(-5 * dt);
        bell.show(p, 1.35, 0.42 * Math.sin((tolling.t - 0.75) * 3.7) * k, time, Math.max(0, k), toll.hit);
        if (Math.random() < 0.5) dust.add(p.x + R(1.8), p.y - 3.2 + R(0.3), p.z + R(1.8), 0, -1.2, 0, [4, 2.6, 0.9], 0.05, 1, 0, 0.3);
      } else { bell.hide(); toll = null; }
      if (still && sim.still) for (let i = 0; i < 2; i++) dust.add(still.x + R(8), height(still.x, still.z) + 2.6 * Math.random(), still.z + R(6), 0, 0.02, 0, [0.6, 1.1, 2.2], 0.035, 1.1, 0, 0);
    },
    update(dt) { time += dt; bolts.update(dt); ice.update(dt); rings.update(dt, time); warp.update(dt); },
  };
  return magic;
}
