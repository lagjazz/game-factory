// Soldiers: the real ones (troops.js) for units that name a character, else stand-ins: body, legs, a helmet with a glowing visor and a rifle,
// each side its own colours. They crouch, come up to shoot, roll and fall. Do not edit: change game.json instead.
import * as THREE from "three";
import { feel } from "./feel.js";
import { weathered } from "../td/units.js";
import { makeTroop } from "./troops.js";

const FAR = 34; // metres from the player: past the edge of the picture
const IDLE = 0.1; // seconds between two steps of a body nobody sees
const NEW_PER_FRAME = 3; // real soldiers made in one frame at most: each is a copy of a rigged body

const LOOK = {
  player: { cloth: 0x5d6a74, armour: 0x8a949c, visor: new THREE.Color(0.2, 2.2, 2.6) },
  us: { cloth: 0x59604a, armour: 0x7c8268, visor: new THREE.Color(0.2, 1.8, 1.2) },
  them: { cloth: 0x2e2c2e, armour: 0x4a4644, visor: new THREE.Color(3.2, 0.25, 0.12) },
};

/** troops: loadTroops(game); a unit whose def names a char gets the real soldier, the rest stand-ins. */
export function makeSoldiers(scene, troops = { kits: {}, guns: {} }) {
  const real = new Map(); // unit id -> real soldier
  const parts = new Map(); // unit id -> group
  const mats = {};
  const mat = (key, make) => (mats[key] ??= make());
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  function build(u, player) {
    const look = player ? LOOK.player : LOOK[u.side];
    const key = player ? "player" : u.side;
    const cloth = mat(`${key}c`, () => weathered(new THREE.MeshStandardMaterial({ color: look.cloth, roughness: 0.9 }), { camo: false }));
    const armour = mat(`${key}a`, () => weathered(new THREE.MeshStandardMaterial({ color: look.armour, roughness: 0.6, metalness: 0.25 }), { camo: false }));
    const visor = mat(`${key}v`, () => new THREE.MeshBasicMaterial({ color: look.visor, toneMapped: false }));
    const gunMat = mat("gun", () => new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.5, metalness: 0.5 }));
    const g = new THREE.Group();
    const hips = new THREE.Group();
    const legL = new THREE.Mesh(box(0.16, 0.85, 0.18).translate(0, -0.42, 0), cloth);
    const legR = legL.clone();
    legL.position.set(0, 0, 0.12);
    legR.position.set(0, 0, -0.12);
    hips.add(legL, legR);
    hips.position.y = 0.88;
    const chest = new THREE.Group();
    chest.position.y = 0.88;
    const torso = new THREE.Mesh(box(0.3, 0.62, 0.46).translate(0, 0.31, 0), armour);
    const pack = new THREE.Mesh(box(0.18, 0.4, 0.34).translate(-0.23, 0.38, 0), cloth);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10).translate(0, 0.8, 0), armour);
    const eye = new THREE.Mesh(box(0.05, 0.06, 0.2).translate(0.13, 0.8, 0), visor);
    const gun = new THREE.Mesh(box(0.85, 0.09, 0.07).translate(0.42, 0, 0), gunMat);
    gun.position.set(0.1, 0.42, -0.16);
    chest.add(torso, pack, head, eye, gun);
    g.add(hips, chest);
    for (const m of [legL, legR, torso, pack, head, gun]) m.castShadow = true;
    scene.add(g);
    return { g, hips, chest, legL, legR, gun, fall: 0 };
  }
  return {
    /** unit id -> troop body, for the gate (planted feet) */
    get bodies() {
      return real;
    },
    /** Where u's bullets leave its gun, in the world: into out; null if u is not drawn yet. */
    muzzle(u, out) {
      const t = real.get(u.id);
      if (t) return t.muzzle(out);
      const s = parts.get(u.id);
      if (!s) return null;
      s.gun.updateWorldMatrix(true, false);
      return s.gun.localToWorld(out.set(0.85, 0, 0));
    },
    /** shown(u): is u to be seen (reveal.js)? Hidden ones still move and animate, unseen. */
    draw(sim, dt, lift, shown = () => true, about = sim.player) {
      const seen = new Set();
      let made = 0;
      for (const u of sim.units) {
        if (u.def.vehicle && !u.def.fixed) continue; // (at a heavy gun he stands behind it)
        seen.add(u.id);
        const kit = troops.kits[u.def.char];
        if (kit) {
          let t = real.get(u.id);
          if (!t) {
            if (made >= NEW_PER_FRAME) continue; // a wave of reinforcements comes in over a few frames, not in one hitch
            made += 1;
            real.set(u.id, (t = makeTroop(scene, kit, troops.guns, u)));
          }
          // what is hidden or out of the picture moves its limbs only now and then, and its bones leave the scene
          const p = about;
          const seenNow = shown(u) && Math.hypot(u.x - p.x, u.y - p.y) < FAR;
          t.owed = (t.owed ?? 0) + dt;
          if (seenNow !== t.g.visible) {
            t.g.visible = seenNow;
            if (seenNow) scene.add(t.g);
            else scene.remove(t.g);
          } else if (!seenNow && t.owed < IDLE) continue;
          t.draw(sim, Math.min(t.owed, 0.1), lift);
          t.owed = 0;
          continue;
        }
        let s = parts.get(u.id);
        if (!s) parts.set(u.id, (s = build(u, u === sim.player)));
        const st = sim.stance(u);
        s.g.position.set(u.x, lift(u.x, u.y), -u.y);
        s.g.visible = shown(u);
        if (!u.alive) {
          // thrown back the way the killing shot pushed, then lies still
          s.fall = Math.min(1, s.fall + dt * 3.5);
          const face = u.fallYaw + Math.PI; // facing the shooter, falling away from him
          const slide = Math.sin(s.fall * Math.PI * 0.5) * 0.7;
          s.g.position.x += Math.cos(u.fallYaw) * slide;
          s.g.position.z -= Math.sin(u.fallYaw) * slide;
          s.g.rotation.set(0, 0, 0);
          s.chest.rotation.set(0, face, s.fall * 1.45);
          s.chest.position.y = 0.88 - s.fall * 0.7;
          s.hips.rotation.set(0, face, s.fall * 1.5);
          s.hips.position.y = 0.88 - s.fall * 0.55;
          continue;
        }
        s.fall = 0;
        // the legs walk the way the body goes; the chest turns to the aim
        s.g.rotation.set(0, 0, 0);
        const swing = u.moving ? Math.sin(u.stride * 4) * 0.6 : 0;
        s.hips.rotation.set(0, Math.atan2(u.vy, u.vx) * (u.moving ? 1 : 0) + (u.moving ? 0 : u.aimYaw), 0);
        s.legL.rotation.z = swing;
        s.legR.rotation.z = -swing;
        const low = st === "crouch" ? 1 : st === "peek" ? 0.35 : 0;
        // the body tells what it knows: at ease it stands tall, gun hanging; once it has found you it bends its
        // knees, leans in and holds the gun up; unsure, the gun comes half up
        const want = u.alert ? 1 : u.aware > 0.35 ? 0.5 : 0;
        s.ready = (s.ready ?? want) + (want - (s.ready ?? want)) * Math.min(1, dt * 5);
        const bend = st === "stand" ? s.ready * 0.12 : 0;
        s.hips.position.y = 0.88 - low * 0.38 - bend;
        s.legL.scale.y = s.legR.scale.y = 1 - low * 0.35 - bend * 0.9;
        s.chest.position.y = 0.88 - low * 0.42 - bend;
        s.gun.rotation.z = -(1 - s.ready) * 0.75; // muzzle down at ease
        s.gun.position.y = 0.42 - (1 - s.ready) * 0.08;
        // a hit rocks the body back from the shot for a moment
        const rock = u.flinch > 0 ? Math.sin((u.flinch / 0.22) * Math.PI) * 0.45 : 0;
        s.chest.rotation.set(0, u.aimYaw, u.roll ? -u.roll * 14 : low * -0.25 - (st === "stand" ? s.ready * 0.22 : 0) + rock * Math.cos(u.fallYaw - u.aimYaw));
        s.g.scale.setScalar(sim.time - u.hurtAt < 0.07 ? 1.08 : 1);
        s.chest.rotation.order = "YZX";
        // the kick of each shot: the gun slides back, a heavy one rocks the shoulders too
        const w = u.guns?.[u.gun]?.w;
        const handle = w ? feel(w) : { back: 0.06 };
        const k = Math.max(0, 1 - (sim.time - u.firedAt) * (handle.back > 0.09 ? 6 : 14));
        s.gun.position.x = 0.1 - k * handle.back;
        if (handle.back > 0.09) s.chest.rotation.z += k * handle.back * 1.4;
      }
      for (const [id, t] of real)
        if (!seen.has(id)) {
          t.remove();
          real.delete(id);
        }
      for (const [id, s] of parts)
        if (!seen.has(id)) {
          scene.remove(s.g);
          parts.delete(id);
        }
    },
    clear() {
      for (const s of parts.values()) scene.remove(s.g);
      parts.clear();
      for (const t of real.values()) t.remove();
      real.clear();
    },
  };
}
