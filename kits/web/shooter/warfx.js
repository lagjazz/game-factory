// What a fight does to the place, over the shared bursts (td/effects.js) and the gun feel (gunfx.js): lumps of masonry
// thrown out that bounce and lie there, a ring of dust racing over the ground, fires left burning and smoke standing
// over them, dust shaken off the walls near a blast, holes in the plaster where bullets struck.
import * as THREE from "three";
import { THICK } from "./map.js";

const around = (v) => (Math.random() - 0.5) * 2 * v;
const pick = (a, b) => a + Math.random() * (b - a);
const LUMPS = 260;
const HOLES = 300;
const RINGS = 8;
const BURNS = 24;
const DUST = [0.46, 0.4, 0.33];
const SMOKE = [0.1, 0.095, 0.09];
const G = 14; // m/s², a little heavier than life: things this small should not float
const PALE = new THREE.Color(0xb9ad9b);
const BRICK = new THREE.Color(0x7d5142);
const EARTH = new THREE.Color(0x4a3f33);

/** The wall face a bullet flying along `yaw` struck near (x, y): {x, y, nx, ny} on the plaster, or null. */
export function faceOf(walls, x, y, yaw) {
  let best = null;
  for (const [ax, ay, bx, by] of walls) {
    const [dx, dy] = [bx - ax, by - ay];
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
    const [px, py] = [ax + dx * t, ay + dy * t];
    const d = Math.hypot(px - x, py - y);
    if (d > 0.7 || (best && d >= best.d)) continue;
    const l = Math.sqrt(l2);
    let [nx, ny] = [-dy / l, dx / l];
    if (nx * Math.cos(yaw) + ny * Math.sin(yaw) > 0) [nx, ny] = [-nx, -ny]; // the side it came from
    best = { d, x: px + nx * (THICK / 2 + 0.012), y: py + ny * (THICK / 2 + 0.012), nx, ny };
  }
  return best;
}

/** One step of a flying lump {p: [x, y, z], v, spin, rest}: falls, bounces, lies. Returns a new one. */
export function tumble(c, dt, ground) {
  if (c.rest) return c;
  const v = [c.v[0], c.v[1], c.v[2] - G * dt];
  const p = [c.p[0] + v[0] * dt, c.p[1] + v[1] * dt, c.p[2] + v[2] * dt];
  const floor = ground + c.size * 0.35;
  if (p[2] > floor || v[2] > 0) return { ...c, p, v, turn: c.turn + c.spin * dt };
  if (v[2] > -1.4) return { ...c, p: [p[0], p[1], floor], v: [0, 0, 0], rest: true };
  return { ...c, p: [p[0], p[1], floor], v: [v[0] * 0.5, v[1] * 0.5, -v[2] * 0.32], spin: c.spin * 0.5, turn: c.turn };
}

function holeTexture() {
  const c = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
  const x = c.getContext("2d");
  x.translate(32, 32);
  const blob = (r, rough, fill) => {
    x.fillStyle = fill;
    x.beginPath();
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const k = r * (1 - rough + rough * 2 * Math.abs(Math.sin(i * 2.7)));
      x.lineTo(Math.cos(a) * k, Math.sin(a) * k);
    }
    x.fill();
  };
  blob(22, 0.25, "rgb(70 58 50 / 0.9)"); // the plaster gone, brick under it
  blob(17, 0.2, "rgb(44 33 28 / 1)");
  blob(7, 0.1, "rgb(8 6 5 / 1)");
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** @param map game.map @param lift ground height @param fx td/effects.js @param mood td/mood.js */
export function makeWarFx(scene, { map, lift, fx, mood, scale = 1 }) {
  const { puffs, sparks, at3, now } = fx.parts;
  const walls = map.cover.filter((s) => ["wall", "sill", "high", "ruin"].includes(s[4]));
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e3 = new THREE.Euler();
  const v3 = new THREE.Vector3();
  const s3 = new THREE.Vector3();
  const none = new THREE.Matrix4().makeScale(0, 0, 0);

  // ---- lumps ----
  const rock = new THREE.IcosahedronGeometry(0.5, 0);
  const pos = rock.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const k = 0.8 + 0.35 * Math.abs(Math.sin(pos.getX(i) * 9.1 + pos.getY(i) * 5.3 + pos.getZ(i) * 7.7)); // same corner, same push: no cracks
    pos.setXYZ(i, pos.getX(i) * k * 1.25, pos.getY(i) * k * 0.75, pos.getZ(i) * k);
  }
  rock.computeVertexNormals();
  const lumpMesh = new THREE.InstancedMesh(rock, new THREE.MeshStandardMaterial({ roughness: 0.95 }), LUMPS);
  lumpMesh.castShadow = true;
  const lumps = Array.from({ length: LUMPS }, () => null);
  let nextLump = 0;
  // ---- holes ----
  const holeMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map: holeTexture(), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }), HOLES);
  let nextHole = 0;
  // ---- scorched ground, over the paving (td/scenery.js scorches only the earth under it) ----
  const burnMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
    vertexShader: "varying vec2 vP; varying vec2 vS; void main() { vP = uv * 2.0 - 1.0; vec4 w = instanceMatrix * vec4(position, 1.0); vS = w.xz; gl_Position = projectionMatrix * modelViewMatrix * w; }",
    fragmentShader: `varying vec2 vP; varying vec2 vS;
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() { float r = length(vP); float a = atan(vP.y, vP.x);
        float rays = n(vec2(a * 7.0, 1.0)) * 0.35 + n(vec2(a * 19.0, r * 2.0)) * 0.2; // thrown outward in streaks
        float k = smoothstep(1.0, 0.25, r + rays) * (0.75 + 0.25 * n(vS * 5.0));
        gl_FragColor = vec4(vec3(0.018, 0.015, 0.013), k * 0.88); }`,
  }), BURNS);
  burnMesh.renderOrder = 1;
  let nextBurn = 0;
  // ---- the ring of dust ----
  const ringMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: "attribute float age; varying vec2 vP; varying float vAge; void main() { vP = position.xz; vAge = age; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
    fragmentShader: `varying vec2 vP; varying float vAge;
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() { float r = length(vP); float a = atan(vP.y, vP.x);
        float edge = smoothstep(0.55, 0.93, r) * smoothstep(1.0, 0.95, r + 0.08 * n(vec2(a * 5.0, vAge * 3.0)));
        gl_FragColor = vec4(vec3(0.62, 0.55, 0.46), edge * (1.0 - vAge) * 0.55 * (0.5 + 0.5 * n(vec2(a * 9.0, r * 4.0)))); }`,
  });
  const ringGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  ringGeo.setAttribute("age", new THREE.InstancedBufferAttribute(new Float32Array(RINGS).fill(1), 1).setUsage(THREE.DynamicDrawUsage));
  const ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, RINGS);
  ringMesh.renderOrder = 2;
  const rings = Array.from({ length: RINGS }, () => ({ t: 9, life: 1, r: 1, at: [0, 0] }));
  let nextRing = 0;
  for (const m of [lumpMesh, holeMesh, burnMesh, ringMesh]) {
    m.frustumCulled = false;
    for (let i = 0; i < m.count; i++) m.setMatrixAt(i, none);
    scene.add(m);
  }
  lumpMesh.setColorAt(0, PALE); // the colours' buffer exists from the start: no shader built mid-fight

  function lump(at, v, size, colour) {
    const i = nextLump++ % LUMPS;
    lumps[i] = { p: [...at], v, size, turn: pick(0, 6), spin: around(16), rest: false, fresh: true };
    lumpMesh.setColorAt(i, colour);
    lumpMesh.instanceColor.needsUpdate = true;
  }
  const fires = []; // {x, y, left, heat, owed}

  /** Fire and smoke at f {x, y, z, heat 0-1, wide} for this step; wrecks and drums use it too (ambience.js). */
  function smoulder(f, dt) {
    f.owed = (f.owed ?? 0) + dt * 13; // so many puffs a second, whatever the screen's rate
    while (f.owed >= 1) {
      f.owed -= 1;
      fx.burn(f.x + around(f.wide ?? 0.2), f.y + around(f.wide ?? 0.2), f.z ?? 0, f.heat);
    }
  }

  return {
    smoulder,
    /** smoke: puffs of it that stand over the place afterwards */
    boom([x, y, z], r, smoke = 16) {
      const low = z < 2;
      const n = Math.round(10 + r * 5);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = pick(1.5, 3.2 + r * 1.3) * scale;
        lump([x + Math.cos(a) * 0.3, y + Math.sin(a) * 0.3, lift(x, y) + z + 0.2], [Math.cos(a) * s, Math.sin(a) * s, pick(3, 5 + r * 1.1) * Math.sqrt(scale)], pick(0.07, 0.24) * scale, [PALE, BRICK, EARTH][i % 3]);
      }
      if (!low) return;
      Object.assign(rings[nextRing++ % RINGS], { t: 0, life: 0.42, r: r * 1.5, at: [x, y] });
      burnMesh.setMatrixAt(nextBurn++ % BURNS, m4.compose(v3.set(x, lift(x, y) + 0.19, -y), q.setFromEuler(e3.set(0, pick(0, 6), 0)), s3.set(r * 0.75, 1, r * 0.75)));
      burnMesh.instanceMatrix.needsUpdate = true;
      const time = now();
      // smoke standing over the place, leaning with the wind
      for (let i = 0; i < smoke; i++) puffs.emit(time + 0.15 + i * 0.22, at3([x + around(0.7), y + around(0.7), 0.5]), { vel: [around(0.3), pick(1.4, 2.4), around(0.3)], drag: 0.35, life: pick(3.5, 6), from: 1.1, to: pick(3.2, 5.0), tint: SMOKE, alpha: 0.5, turn: pick(0, 6) });
      for (let i = 0; i < 26; i++) sparks.emit(time, at3([x, y, 0.3]), [around(9), pick(3, 12), around(9)], pick(0.7, 1.7), pick(0.018, 0.04), 2);
      const k = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < k; i++) fires.push({ x: x + around(r * 0.5), y: y + around(r * 0.5), z: -0.4, left: pick(2.5, 6), heat: pick(0.3, 0.55) });
      if (fires.length > 14) fires.splice(0, fires.length - 14);
      // the walls round about shed their dust
      let shed = 0;
      for (const [ax, ay, bx, by] of walls) {
        const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
        const d = Math.hypot(mx - x, my - y);
        if (d > r * 1.7 || shed > 9) continue;
        shed++;
        for (let i = 0; i < 3; i++) {
          const t = Math.random();
          puffs.emit(time + d * 0.02 + pick(0, 0.15), at3([ax + (bx - ax) * t, ay + (by - ay) * t, pick(0.8, 2.4)]), { vel: [around(0.5), -pick(0.2, 0.7), around(0.5)], drag: 1.2, life: pick(1.4, 2.6), from: 0.3, to: pick(1.1, 1.7), tint: DUST, alpha: 0.42, turn: pick(0, 6) });
        }
      }
    },
    /** A bullet into something hard: chips that fly, and on a wall a hole that stays. */
    strike(at, what, yaw, heavy) {
      const n = what === "wall" ? (heavy ? 5 : 2) : what === "ground" ? 1 : 0;
      for (let i = 0; i < n; i++) lump([at[0], at[1], lift(at[0], at[1]) + at[2]], [-Math.cos(yaw) * pick(0.8, 3) + around(1.4), -Math.sin(yaw) * pick(0.8, 3) + around(1.4), pick(1, 3.4)], pick(0.03, 0.075), what === "wall" ? (Math.random() < 0.6 ? PALE : BRICK) : EARTH);
      if (what !== "wall") return;
      const f = faceOf(walls, at[0], at[1], yaw);
      if (!f) return;
      // below the height a cut-away wall sinks to (townview.js CUT), or the hole would hang in the air
      const size = pick(0.16, 0.24) * (heavy ? 1.7 : 1);
      e3.set(0, Math.atan2(f.nx, -f.ny), pick(0, 6), "YXZ");
      holeMesh.setMatrixAt(nextHole++ % HOLES, m4.compose(v3.set(f.x, lift(f.x, f.y) + Math.min(at[2], 0.84) + around(0.05), -f.y), q.setFromEuler(e3), s3.set(size, size, 1)));
      holeMesh.instanceMatrix.needsUpdate = true;
    },
    update(dt) {
      let moved = false;
      for (let i = 0; i < LUMPS; i++) {
        const c = lumps[i];
        if (!c || (c.rest && !c.fresh)) continue;
        const next = tumble(c, Math.min(dt, 0.05), lift(c.p[0], c.p[1]));
        lumps[i] = { ...next, fresh: !next.rest };
        e3.set(next.turn, next.turn * 0.7, next.turn * 1.3);
        lumpMesh.setMatrixAt(i, m4.compose(v3.set(next.p[0], next.p[2], -next.p[1]), q.setFromEuler(e3), s3.setScalar(next.size)));
        moved = true;
      }
      if (moved) lumpMesh.instanceMatrix.needsUpdate = true;
      rings.forEach((r, i) => {
        r.t += dt;
        const k = Math.min(1, r.t / r.life);
        const size = r.r * (1 - (1 - k) ** 3);
        ringMesh.setMatrixAt(i, k >= 1 ? none : m4.compose(v3.set(r.at[0], lift(...r.at) + 0.2, -r.at[1]), q.identity(), s3.set(size, 1, size)));
        ringGeo.attributes.age.setX(i, k);
      });
      ringMesh.instanceMatrix.needsUpdate = ringGeo.attributes.age.needsUpdate = true;
      for (const f of fires) {
        f.left -= dt;
        smoulder(f, dt);
      }
      if (fires.some((f) => f.left <= 0)) fires.splice(0, fires.length, ...fires.filter((f) => f.left > 0));
      const near = fires.at(-1);
      if (near) mood.fire("blast", near.x, near.y, 0.2, near.heat);
    },
    clear() {
      fires.length = 0;
      lumps.fill(null);
      for (const m of [lumpMesh, holeMesh, burnMesh]) {
        for (let i = 0; i < m.count; i++) m.setMatrixAt(i, none);
        m.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
