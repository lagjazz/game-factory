// What the iron-umbrella boss looks like (rules in umbrella.js): his umbrella, open in front of him while it stops
// blows and furled in his hand while he fights; and the shop signs he calls down: a red ring on the ground that fills
// as the sign comes, the sign falling the last moments, splinters and a shake when it lands, the sign lying there.
// All built from a few shapes: the pack has no umbrella and no hanging sign with a strong enough read from above.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { ARMS } from "./arms.js";
import { stand } from "./ground.js";
import { up } from "./umbrella.js";

const v3 = stand;
const IRON = new THREE.MeshStandardMaterial({ color: 0x2b2e31, metalness: 0.85, roughness: 0.38 });
const RIB = new THREE.MeshStandardMaterial({ color: 0x8c6f3e, metalness: 0.9, roughness: 0.3 });
const DROP = 0.4; // seconds a sign takes to fall the last stretch
const LIE = 2.2; // seconds it lies on the ground
const SIGNS = [["跌打", "#b3261e"], ["押", "#1d3f8a"], ["茶", "#2f6b33"], ["當", "#8a2a1d"]];

function umbrellaMesh() {
  const g = new THREE.Group();
  const canopy = new THREE.Mesh(new THREE.ConeGeometry(0.78, 0.32, 10, 1, true), IRON);
  canopy.material.side = THREE.DoubleSide;
  const ribs = new THREE.Mesh(new THREE.ConeGeometry(0.8, 0.33, 10, 1, true), new THREE.MeshStandardMaterial({ color: 0x8c6f3e, metalness: 0.9, roughness: 0.3, wireframe: true }));
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.95, 6), RIB);
  shaft.position.y = -0.4;
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.014, 5, 10, Math.PI), RIB);
  hook.position.y = -0.88;
  hook.rotation.z = Math.PI;
  const open = new THREE.Group();
  open.add(canopy, ribs);
  const shut = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.8, 8), IRON);
  shut.position.y = -0.05;
  g.add(open, shut, shaft, hook);
  for (const m of [canopy, ribs, shaft, hook, shut]) m.castShadow = true;
  return { g, open, shut };
}

/** Red oiled paper, the ribs showing through, a gold rim and a ring of folded lanterns' corners. */
function paperTexture() {
  const c = Object.assign(document.createElement("canvas"), { width: 1024, height: 256 }); // round the canopy, rim at the bottom
  const x = c.getContext("2d");
  const g = x.createLinearGradient(0, 0, 0, 256);
  for (const [at, colour] of [[0, "#5c0f0c"], [0.25, "#a3211a"], [0.8, "#c2342a"], [1, "#8e1a14"]]) g.addColorStop(at, colour);
  x.fillStyle = g;
  x.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < FOLDS; i++) {
    const at = (i * 1024) / FOLDS;
    x.fillStyle = "rgb(40 8 4 / 0.55)";
    x.fillRect(at - 2, 0, 5, 256);
    x.fillStyle = "rgb(255 190 130 / 0.14)";
    x.fillRect(at + 5, 0, 22, 256);
    x.fillStyle = "#e3b65c"; // the fold Tie taught Xiaoman: one corner turned in
    x.beginPath();
    x.moveTo(at + 22, 176);
    x.lineTo(at + 42, 176);
    x.lineTo(at + 32, 198);
    x.fill();
  }
  x.fillStyle = "#e3b65c";
  x.fillRect(0, 236, 1024, 7);
  x.fillRect(0, 150, 1024, 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}
const FOLDS = 20;

/** The hero's umbrella, open (his folded one is armory.js's model): the point along +y. */
function paperBrella() {
  const g = new THREE.Group();
  const bow = [[0.012, 0.16], [0.12, 0.125], [0.3, 0.055], [0.5, -0.03], [0.68, -0.13], [0.76, -0.19]].map(([r, y]) => new THREE.Vector2(r, y));
  const canopy = new THREE.Mesh(new THREE.LatheGeometry(bow, FOLDS), new THREE.MeshStandardMaterial({ map: paperTexture(), roughness: 0.45, side: THREE.DoubleSide }));
  canopy.geometry.attributes.uv.needsUpdate = true;
  const uv = canopy.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); // the profile runs from the point out, the picture from the top down
  const wood = new THREE.MeshStandardMaterial({ color: 0x3b2110, roughness: 0.5 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.015, 1.1, 8), wood);
  shaft.position.y = -0.36;
  const ribs = Array.from({ length: FOLDS / 2 }, (_, i) => {
    const a = (i / (FOLDS / 2)) * Math.PI * 2;
    const [from, to] = [new THREE.Vector3(0, -0.22, 0), new THREE.Vector3(Math.cos(a) * 0.5, -0.045, Math.sin(a) * 0.5)];
    const rib = new THREE.CylinderGeometry(0.005, 0.005, from.distanceTo(to), 4);
    const turn = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
    return rib.applyMatrix4(turn.setPosition(from.add(to).multiplyScalar(0.5)));
  });
  g.add(canopy, shaft, new THREE.Mesh(mergeGeometries(ribs), wood));
  for (const m of g.children) m.castShadow = true;
  g.visible = false;
  return g;
}

function signTexture(text, colour) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const x = c.getContext("2d");
  x.fillStyle = "#e9dfc6";
  x.fillRect(0, 0, 256, 128);
  x.strokeStyle = colour;
  x.lineWidth = 10;
  x.strokeRect(6, 6, 244, 116);
  x.fillStyle = colour;
  x.font = "bold 84px serif";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, 128, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** @param carried does a hero of this game carry one (game.reward)? Then it is made now: nothing is built mid-fight. */
export function makeIronbrella(scene, debris, carried = false) {
  const paper = carried ? paperBrella() : null;
  if (paper) scene.add(paper);
  let spread = 0; // 0 folded, 1 open
  const brellas = new Map(); // fighter id -> {g, open, shut, hand}
  const rings = [];
  const signs = SIGNS.map(([text, colour]) => {
    const face = new THREE.MeshStandardMaterial({ map: signTexture(text, colour), roughness: 0.7 });
    const edge = new THREE.MeshStandardMaterial({ color: 0x5a3b22, roughness: 0.8 });
    return [edge, edge, edge, edge, face, face];
  });
  const box = new THREE.BoxGeometry(1.7, 0.85, 0.09);
  const ringGeo = new THREE.RingGeometry(0.88, 1, 40).rotateX(-Math.PI / 2);
  const discGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  const falling = []; // {mesh, ring, disc, at, fall (sim frame), t, landed, lie}

  function brellaOf(f, body) {
    let b = brellas.get(f.id);
    if (!b && body) {
      b = umbrellaMesh();
      body.group.traverse((o) => {
        if (!b.hand && o.isBone && /RightHand$/.test(o.name)) b.hand = o;
      });
      b.hand ??= null;
      scene.add(b.g);
      brellas.set(f.id, b);
    }
    return b;
  }

  return {
    /** A sign called down: its ring on the ground now, the sign itself to fall in time. */
    warn(ev) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xff3a22, transparent: true, opacity: 0.85, depthWrite: false });
      const ring = new THREE.Mesh(ringGeo, mat);
      const disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: 0xff3a22, transparent: true, opacity: 0.25, depthWrite: false }));
      for (const m of [ring, disc]) {
        m.position.copy(v3(ev.at[0], ev.at[1], 0.03));
        m.scale.setScalar(ev.r);
        m.renderOrder = 3;
        scene.add(m);
      }
      const mesh = new THREE.Mesh(box, signs[Math.floor(Math.random() * signs.length)]);
      mesh.castShadow = true;
      mesh.visible = false;
      scene.add(mesh);
      falling.push({ mesh, ring, disc, at: ev.at, r: ev.r, from: ev.frame, fall: ev.fall, landed: false, lie: 0, yaw: Math.random() * Math.PI });
    },
    /** The sign lands: splinters, and it lies flat. */
    land(ev) {
      const s = falling.find((x) => !x.landed && Math.hypot(x.at[0] - ev.at[0], x.at[1] - ev.at[1]) < 0.01);
      if (!s) return;
      s.landed = true;
      s.mesh.visible = true;
      s.mesh.position.copy(v3(s.at[0], s.at[1], 0.06));
      s.mesh.rotation.set(-Math.PI / 2, 0, s.yaw);
      for (const m of [s.ring, s.disc]) (scene.remove(m), m.material.dispose());
      debris.burst([s.at[0], s.at[1], 0.3], 0, 0x7a5230, 18, 1);
      debris.burst([s.at[0], s.at[1], 0.2], Math.PI, 0xe9dfc6, 8, 0.8);
    },
    /** The hero's: snapped open before him while he guards, overhead while he glides. */
    carry(dt, sim, bodies) {
      const f = sim.player;
      const on = !!ARMS[f?.arm?.kind]?.shield && !f.acting && (up(f) || f.gliding);
      spread = on ? Math.min(1, spread + dt * 9) : 0;
      paper.visible = on;
      if (!on) return;
      const k = f.scale ?? 1;
      const wide = 0.35 + 0.65 * spread * (2 - spread) + 0.12 * Math.sin(Math.PI * spread); // a little past open, and back
      paper.scale.set(wide, 1, wide);
      const at = bodies.get(f.id)?.group.position ?? v3(f.x, f.y, f.z);
      if (f.gliding) {
        paper.position.set(at.x, at.y + 2.12 * k, at.z);
        paper.rotation.set(0.06 * f.vy, f.yaw, -0.06 * Math.hypot(f.vx, f.vy));
        return;
      }
      const ahead = 0.62 - (f.state === "blockstun" ? 0.12 : 0);
      paper.position.set(at.x + Math.cos(f.yaw) * ahead, at.y + (f.state === "crouch" || f.crouch ? 0.72 : 1.12) * k, at.z - Math.sin(f.yaw) * ahead);
      paper.rotation.set(0, f.yaw, 0);
      paper.rotateZ(-Math.PI / 2 + 0.22);
      paper.rotateY(sim.frame * 0.01);
    },
    draw(dt, sim, bodies, frame) {
      if (paper) this.carry(dt, sim, bodies);
      // the umbrellas: open toward the foe in front of him, furled in his hand when he swings or reels
      for (const f of sim.fighters) {
        if (!f.def.shield) continue;
        const b = brellaOf(f, bodies.get(f.id));
        if (!b) continue;
        const open = up(f) && !f.acting; // in a scene he lowers it: one sees his face
        b.open.visible = open;
        b.shut.visible = !open;
        if (open) {
          // held out at chest height, the canopy's point toward the foe, a little up
          const ahead = 0.55;
          b.g.position.copy(v3(f.x + Math.cos(f.yaw) * ahead, f.y + Math.sin(f.yaw) * ahead, f.z + 1.15 * (f.scale ?? 1)));
          b.g.rotation.set(0, f.yaw, 0);
          b.g.rotateZ(-Math.PI / 2 + 0.15);
        } else if (b.hand) {
          b.hand.getWorldPosition(b.g.position);
          b.hand.getWorldQuaternion(b.g.quaternion);
          b.g.rotateX(Math.PI / 2);
          b.g.translateY(-0.35);
        } else b.g.position.copy(v3(f.x, f.y, f.z + 1));
      }
      for (const [id, b] of brellas) if (!sim.fighters.some((f) => f.id === id)) (scene.remove(b.g), brellas.delete(id));
      // the signs
      for (const s of [...falling]) {
        if (!s.landed) {
          const total = Math.max(1, s.fall - s.from);
          const k = Math.min(1, (frame - s.from) / total);
          s.disc.scale.setScalar(s.r * Math.max(0.05, k));
          s.ring.material.opacity = 0.55 + 0.4 * Math.abs(Math.sin(frame * 0.25));
          const left = (s.fall - frame) / 60;
          if (left < DROP) {
            s.mesh.visible = true;
            const h = 0.4 + 9 * (left / DROP) ** 2;
            s.mesh.position.copy(v3(s.at[0], s.at[1], h));
            s.mesh.rotation.set(-0.2 - (1 - left / DROP) * 1.2, 0, s.yaw);
          }
          continue;
        }
        s.lie += dt;
        if (s.lie > LIE) {
          s.mesh.position.y -= dt * 0.4; // it sinks away
          if (s.lie > LIE + 0.6) (scene.remove(s.mesh), falling.splice(falling.indexOf(s), 1));
        }
      }
    },
    reset() {
      for (const s of falling) for (const m of [s.mesh, s.ring, s.disc]) scene.remove(m);
      falling.length = 0;
      for (const b of brellas.values()) scene.remove(b.g);
      brellas.clear();
    },
  };
}
