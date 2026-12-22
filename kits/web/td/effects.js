// Fire, smoke, dust, tracers. The smoke is a real fluid simulation baked into flipbooks (factory/workers/flipbook_worker.py);
// one flipbook holds sun light, sky light, glow and thickness, so it can be black smoke or brown dust under any sky.
import * as THREE from "three";
import { boardOf } from "../core/lightboard.js";

const around = (v) => (Math.random() - 0.5) * 2 * v;
const pick = (a, b) => a + Math.random() * (b - a);
const WIND = [0.75, 0, -0.3];
const EARTH = [0.36, 0.28, 0.2];
const SOOT = [0.05, 0.047, 0.045];
const GREY = [0.4, 0.38, 0.36];
const PALE = [0.78, 0.76, 0.73];

// size: how many sprites may live at once
// every flash, puff and spark is drawn this much smaller than it was made: the units are small now
export const FX = 0.5625; // every flash, blast and puff at this scale (0.75 x 0.75: smaller twice, as asked)

function flipbookPool(scene, texture, max, loop, light, first = 0) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const make = (n) => new THREE.InstancedBufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage);
  const a = { aPos: make(3), aVel: make(4), aLife: make(4), aTint: make(4), aMore: make(4) };
  // vel.w: how fast it stops; life: birth, length, size from, size to; tint.w: opacity; more: turn, glow, lift, mirrored
  for (const [k, v] of Object.entries(a)) geo.setAttribute(k, v);
  for (let i = 0; i < max; i++) a.aLife.setXYZW(i, -99, 1, 0, 0);
  geo.instanceCount = max;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uTime: { value: 0 }, uMap: { value: texture }, uSun: { value: light.sun }, uSky: { value: light.sky }, uLoop: { value: loop ? 1 : 0 }, uFirst: { value: first } },
    vertexShader: `uniform float uTime; attribute vec3 aPos; attribute vec4 aVel, aLife, aTint, aMore;
      varying vec2 vUv; varying float vAge, vT; varying vec4 vTint; varying float vGlow;
      void main() {
        float t = uTime - aLife.x; vAge = t / aLife.y; vT = t; vTint = aTint; vGlow = aMore.y;
        if (vAge >= 1.0 || vAge < 0.0) { gl_Position = vec4(2.0); return; }
        vUv = vec2(position.x * aMore.w, position.y) * 0.5 + 0.5;
        float k = max(aVel.w, 0.01);
        vec3 p = aPos + aVel.xyz * (1.0 - exp(-k * t)) / k + vec3(${WIND.map((v) => v.toFixed(2)).join(", ")}) * t * smoothstep(0.0, 1.0, t) ;
        float s = mix(aLife.z, aLife.w, 1.0 - pow(1.0 - vAge, 2.0));
        vec4 c = modelViewMatrix * vec4(p, 1.0);
        float ca = cos(aMore.x), sa = sin(aMore.x);
        c.xy += mat2(ca, sa, -sa, ca) * position.xy * s + vec2(0.0, aMore.z * s);
        c.z += s * 0.9; // in front of the ground it would cut into
        vec4 clip = projectionMatrix * vec4(c.xy * (c.z / (c.z - s * 0.9)), c.z, 1.0);
        gl_Position = clip;
      }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uSun, uSky; uniform float uLoop, uFirst; varying vec2 vUv; varying float vAge, vT; varying vec4 vTint; varying float vGlow;
      const vec2 GRID = vec2(8.0, 6.0); const float N = 48.0;
      vec4 cell(float f) { f = mod(f, N); vec2 o = vec2(mod(f, GRID.x), GRID.y - 1.0 - floor(f / GRID.x)); return texture2D(uMap, (o + clamp(vUv, 0.004, 0.996)) / GRID); }
      void main() {
        float f = uLoop > 0.5 ? vT * 24.0 : min(uFirst + pow(vAge, 0.85) * (N - 1.0 - uFirst), N - 1.001);
        vec4 s = mix(cell(floor(f)), uLoop > 0.5 ? cell(floor(f) + 1.0) : cell(min(floor(f) + 1.0, N - 1.0)), fract(f));
        s.rgb *= s.rgb; // the sheet is stored in gamma 2
        float a = s.a * vTint.a * smoothstep(1.0, 0.55, vAge) * smoothstep(1.0, 0.72, length(vUv * 2.0 - 1.0));
        float heat = s.b * vGlow * (uLoop > 0.5 ? smoothstep(1.0, 0.8, vAge) : 1.0);
        vec3 col = vTint.rgb * (uSun * s.r * 2.2 + uSky * s.g) * a;
        vec3 fire = vec3(1.0, 0.27, 0.04) * heat * 3.2 + vec3(1.0, 0.62, 0.22) * heat * heat * 5.0;
        gl_FragColor = vec4(col + fire * s.a * vTint.a, a);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  scene.add(mesh);
  let next = 0;
  return {
    mat,
    // o: {vel, drag, life, from, to, tint, alpha, glow, lift, turn}
    emit(time, p, o) {
      const i = next++ % max;
      const v = (o.vel ?? [0, 0, 0]).map((x) => x * FX);
      a.aPos.setXYZ(i, p.x, p.y, p.z);
      a.aVel.setXYZW(i, v[0], v[1], v[2], o.drag ?? 1.5);
      a.aLife.setXYZW(i, time, o.life, o.from * FX, o.to * FX);
      a.aTint.setXYZW(i, ...(o.tint ?? GREY), o.alpha ?? 1);
      a.aMore.setXYZW(i, o.turn ?? 0, o.glow ?? 0, o.lift ?? 0, Math.random() < 0.5 ? -1 : 1);
      for (const x of Object.values(a)) x.needsUpdate = true;
    },
    clear() {
      for (let i = 0; i < max; i++) a.aLife.setX(i, -99);
      a.aLife.needsUpdate = true;
    },
  };
}

// small hard things: sparks (bright) and clods of earth (dark), pulled down by gravity
function specks(scene, max, bright) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const make = (n) => new THREE.InstancedBufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage);
  const a = { aPos: make(3), aVel: make(3), aLife: make(4) }; // birth, length, width, stretch
  for (const [k, v] of Object.entries(a)) geo.setAttribute(k, v);
  for (let i = 0; i < max; i++) a.aLife.setXYZW(i, -99, 1, 0, 0);
  geo.instanceCount = max;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: bright ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uTime: { value: 0 } },
    vertexShader: `uniform float uTime; attribute vec3 aPos, aVel; attribute vec4 aLife; varying vec2 vUv; varying float vAge;
      void main() {
        float t = uTime - aLife.x; vAge = t / aLife.y; vUv = position.xy;
        if (vAge > 1.0 || vAge < 0.0) { gl_Position = vec4(2.0); return; }
        vec3 p = aPos + aVel * t + vec3(0.0, -4.9 * t * t, 0.0); p.y = max(p.y, 0.05);
        vec4 c = modelViewMatrix * vec4(p, 1.0);
        vec3 v = (modelViewMatrix * vec4(aVel + vec3(0.0, -9.8 * t, 0.0), 0.0)).xyz;
        vec2 d = length(v.xy) > 0.01 ? normalize(v.xy) : vec2(1.0, 0.0);
        float s = aLife.z * (1.0 - vAge * 0.6);
        c.xy += d * position.x * s * (1.0 + aLife.w) + vec2(-d.y, d.x) * position.y * s;
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: `varying vec2 vUv; varying float vAge;
      void main() { float r = max(0.0, 1.0 - length(vUv)); ${bright ? "gl_FragColor = vec4(mix(vec3(9.0, 6.0, 2.6), vec3(4.0, 0.8, 0.1), vAge) * r * r * (1.0 - vAge * vAge), 1.0);" : "gl_FragColor = vec4(0.035, 0.027, 0.02, smoothstep(0.0, 0.4, r) * smoothstep(1.0, 0.8, vAge));"} }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = bright ? 6 : 3;
  scene.add(mesh);
  let next = 0;
  return {
    mat,
    emit(time, p, vel, life, width, stretch) {
      const i = next++ % max;
      a.aPos.setXYZ(i, p.x, p.y, p.z);
      a.aVel.setXYZ(i, ...vel.map((x) => x * FX));
      a.aLife.setXYZW(i, time, life, width * FX, stretch);
      for (const v of Object.values(a)) v.needsUpdate = true;
    },
  };
}

export async function makeEffects(scene, env, look, ground) {
  const at3 = ([x, y, z]) => new THREE.Vector3(x, z + ground.groundAt(x, y), -y); // game height is above the ground
  const DIRT = ground.puff ?? EARTH; // what a blast throws up: snow, sand, brick dust
  const loader = new THREE.TextureLoader();
  const sheet = async (kind) => {
    const t = await loader.loadAsync(`${env.dir ?? "./assets/env/0/"}${env.flipbooks[kind]}`);
    t.premultiplyAlpha = false;
    t.anisotropy = 4;
    return t;
  };
  const [tBlast, tPuff, tFire] = await Promise.all(["explosion", "puff", "fire"].map(sheet));
  const light = { sun: new THREE.Color(look.sun).multiplyScalar(look.power * 0.32), sky: new THREE.Color(look.haze).multiplyScalar(look.sky * 1.1) };
  const puffs = flipbookPool(scene, tPuff, 1400, false, light, 11);
  const blasts = flipbookPool(scene, tBlast, 160, false, light);
  const fires = flipbookPool(scene, tFire, 160, true, light);
  blasts.mat.side = fires.mat.side = puffs.mat.side = THREE.DoubleSide;
  const sparks = specks(scene, 900, true);
  const clods = specks(scene, 700, false);

  // flashes: a soft round glare
  const glareMat = new THREE.SpriteMaterial({ map: glareTexture(), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true });
  const glares = Array.from({ length: 24 }, () => {
    const s = new THREE.Sprite(glareMat.clone());
    s.visible = false;
    s.renderOrder = 7;
    scene.add(s);
    return { s, t: 9, life: 1, power: 0 };
  });
  let glare = 0;
  const flash = (p, size, power, life = 0.09) => {
    const g = glares[glare++ % glares.length];
    Object.assign(g, { t: 0, life, power });
    g.s.position.copy(p);
    g.s.scale.setScalar(size * FX);
    g.s.material.rotation = Math.random() * 6;
  };

  const tracers = [];
  const tracerMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.04, 0.04), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 5, 1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 160);
  tracerMesh.frustumCulled = false;
  scene.add(tracerMesh);

  const lamps = Array.from({ length: 5 }, () => {
    return boardOf(scene).lamp(0xff9a45, 0, 22, 1.7);
  });
  let lamp = 0;
  const shine = (p, power) => {
    const l = lamps[lamp++ % lamps.length];
    l.position.copy(p).add(new THREE.Vector3(0, 1.5, 0));
    l.intensity = power;
  };
  let time = 0;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const X = new THREE.Vector3(1, 0, 0);
  const ring = (n, f) => Array.from({ length: n }, (_, i) => f((i + Math.random() * 0.6) / n * Math.PI * 2));

  return {
    // the raw pools, for a kit that draws its own effects (the shooter's gun feel); the tower defence does not use them
    parts: { puffs, sparks, clods, flash, shine, at3, now: () => time },
    muzzle(from, yaw, weapon) {
      const p = at3(from);
      const d = [Math.cos(yaw), 0, -Math.sin(yaw)];
      const big = weapon === "shell" || weapon === "missile";
      flash(p, big ? 2.6 : pick(0.7, 1.1), big ? 0.4 : 0.6, big ? 0.1 : 0.045);
      if (!big) {
        if (Math.random() < 0.35) puffs.emit(time, p, { vel: [d[0] * 2, 0.3, d[2] * 2], life: pick(0.7, 1.1), from: 0.15, to: 0.7, tint: PALE, alpha: 0.25, turn: pick(0, 6) });
        return;
      }
      shine(p, 60);
      if (weapon === "shell") {
        for (let i = 0; i < 4; i++) blasts.emit(time, p.clone().addScaledVector(new THREE.Vector3(...d), i * 0.35), { vel: d.map((v) => v * (7 - i)), drag: 5, life: pick(0.5, 0.8), from: 0.3, to: 1.1, tint: GREY, alpha: 0.7, glow: 1, turn: pick(0, 6) });
        // the blast whips up the ground around the gun
        ring(8, (t) => puffs.emit(time, at3([from[0], from[1], 0.15]), { vel: [Math.cos(t) * 4.5, 0.35, Math.sin(t) * 4.5], drag: 3, life: pick(1.1, 1.8), from: 0.3, to: 1.5, tint: DIRT, alpha: 0.4, turn: pick(0, 6) }));
      } else for (let i = 0; i < 7; i++) puffs.emit(time, p, { vel: [-d[0] * pick(3, 9) + around(1), pick(0, 0.8), -d[2] * pick(3, 9) + around(1)], drag: 3, life: pick(1.2, 2.2), from: 0.3, to: 1.4, tint: PALE, alpha: 0.6, turn: pick(0, 6) });
    },
    tracer(from, to, weapon) {
      const a = at3(from);
      const b = at3(to).add(new THREE.Vector3(around(0.25), 0.6 + around(0.2), around(0.25)));
      tracers.push({ a, b, t: 0, life: Math.max(0.05, a.distanceTo(b) / 95) });
      if (weapon !== "bullet") return;
      for (let i = 0; i < 2; i++) sparks.emit(time + 0.06, b, [around(3), pick(1, 4), around(3)], pick(0.12, 0.3), 0.025, 4);
      if (to[2] < 1 && Math.random() < 0.45) {
        const g = at3([to[0] + around(0.7), to[1] + around(0.7), 0.1]);
        puffs.emit(time + 0.06, g, { vel: [0, pick(0.8, 1.8), 0], drag: 2.5, life: pick(0.6, 1), from: 0.1, to: 0.55, tint: DIRT, alpha: 0.5, turn: pick(0, 6) });
      }
    },
    trail(x, y, z, missile) {
      const p = at3([x, y, z]);
      if (!missile) return void (Math.random() < 0.4 && puffs.emit(time, p, { life: 0.5, from: 0.08, to: 0.25, tint: PALE, alpha: 0.2, turn: pick(0, 6) }));
      flash(p, 0.9, 0.9, 0.035);
      puffs.emit(time, p, { vel: [around(0.25), 0.2, around(0.25)], life: pick(1.8, 2.8), from: 0.14, to: pick(0.5, 0.8), tint: PALE, alpha: 0.5, turn: pick(0, 6) });
    },
    // air: nothing but a burst; otherwise earth flies
    boom(at, r) {
      const p = at3(at);
      const air = at[2] > 2;
      if (air && r < 1.2) { // flak
        flash(p, 1.8, 0.5, 0.07);
        blasts.emit(time, p, { life: 1.6, from: 0.5, to: 1.0, tint: SOOT, alpha: 0.85, glow: 0.8, turn: pick(0, 6) });
        for (let i = 0; i < 5; i++) sparks.emit(time, p, [around(7), around(7), around(7)], pick(0.15, 0.3), 0.04, 5);
        return;
      }
      flash(p.clone().add(new THREE.Vector3(0, r * 0.3, 0)), r * 4.2, 0.5, 0.13);
      shine(p, 70 * r);
      const size = r * 1.35;
      blasts.emit(time, p, { life: 1.5 + r * 0.22, from: size * 1.75, to: size * 1.45, tint: air ? SOOT : ground.puff ? DIRT.map((v) => v * 0.42) : [0.15, 0.12, 0.095], glow: 1.5, lift: air ? 0 : 0.34, turn: around(0.12) });
      if (r > 2.2) for (let i = 0; i < 3; i++) blasts.emit(time + pick(0.03, 0.16), p.clone().add(new THREE.Vector3(around(r * 0.5), pick(0, r * 0.3), around(r * 0.5))), { life: pick(1.2, 2), from: size * 0.95, to: size * 0.8, tint: [0.12, 0.1, 0.085], glow: 1.3, lift: 0.3, turn: around(0.4) });
      const n = Math.round(8 + r * 10);
      for (let i = 0; i < n; i++) sparks.emit(time, p, [around(r * 4), pick(2, 3 + r * 4), around(r * 4)], pick(0.3, 0.9), pick(0.02, 0.05), 5);
      // smoke that stays and drifts away with the wind
      for (let i = 0; i < 3 + r * 2; i++) puffs.emit(time + pick(0.25, 0.7), p.clone().add(new THREE.Vector3(around(r * 0.5), pick(0.2, r * 0.8), around(r * 0.5))), { vel: [around(0.5), pick(0.5, 1.2), around(0.5)], drag: 0.5, life: pick(2.5, 4.5), from: r * 0.4, to: r * pick(0.9, 1.4), tint: air ? SOOT : [0.14, 0.125, 0.11], alpha: 0.5, turn: pick(0, 6) });
      if (air) return;
      for (let i = 0; i < n; i++) clods.emit(time, p, [around(r * 2.6), pick(3, 4 + r * 3), around(r * 2.6)], pick(0.7, 1.4), pick(0.04, 0.11), 0.5);
      ring(Math.round(6 + r * 3), (t) => puffs.emit(time, p.clone().setY(0.2), { vel: [Math.cos(t) * r * 3, 0.5, Math.sin(t) * r * 3], drag: 2.4, life: pick(1.3, 2.3), from: r * 0.22, to: r * 0.8, tint: DIRT, alpha: 0.55, turn: pick(0, 6) }));
      ground.scorch(at[0], at[1], r * 1.15);
    },
    // called while a wreck burns
    burn(x, y, z, heat) {
      const p = at3([x + around(0.35), y + around(0.35), z + 0.55]);
      if (Math.random() < 0.5 * heat) fires.emit(time + Math.random() * 0.1, p, { life: pick(0.7, 1.1), from: 0.75, to: 1.0, glow: 0.55 * heat, tint: SOOT, alpha: 0.5, lift: 0.5, drag: 1, turn: around(0.15) });
      puffs.emit(time, p.clone().add(new THREE.Vector3(0, 0.7, 0)), { vel: [around(0.25), pick(1.3, 2), around(0.25)], drag: 0.3, life: pick(2.6, 4), from: 0.35, to: pick(1.2, 1.9), tint: SOOT, alpha: 0.62 * heat + 0.1, turn: pick(0, 6) });
    },
    // a flamethrower's tongue at `at` [x, y, z], `far` metres out of the nozzle: small and bright there, wide and smoky at the end
    flame(at, [vx, vy], far) {
      if (Math.random() > 0.3) return;
      const p = at3(at);
      const size = 0.35 + far * 0.2;
      fires.emit(time, p, { vel: [vx * 0.12, pick(0.3, 1.1), -vy * 0.12], drag: 2, life: pick(0.25, 0.5), from: size * 0.7, to: size * 1.5, glow: 1.15, tint: SOOT, alpha: 0.75, lift: 0.15, turn: pick(0, 6) });
      if (far > 5 && Math.random() < 0.3) puffs.emit(time, p, { vel: [0, pick(1, 1.8), 0], drag: 0.6, life: pick(0.8, 1.4), from: 0.4, to: 1.3, tint: SOOT, alpha: 0.35, turn: pick(0, 6) });
    },
    // a bullet striking: sparks off walls, a puff off the ground, a dark spray off a body
    hit(at, what) {
      const p = at3(at);
      if (what === "body") {
        for (let i = 0; i < 2; i++) puffs.emit(time, p, { vel: [around(0.8), pick(0.2, 0.8), around(0.8)], drag: 3, life: pick(0.35, 0.6), from: 0.12, to: 0.4, tint: [0.22, 0.03, 0.02], alpha: 0.7, turn: pick(0, 6) });
        return;
      }
      const n = what === "wall" ? 5 : 2;
      for (let i = 0; i < n; i++) sparks.emit(time, p, [around(3), pick(0.5, 3.5), around(3)], pick(0.1, 0.28), 0.02, 5);
      puffs.emit(time, p, { vel: [around(0.4), pick(0.4, 1.2), around(0.4)], drag: 2.5, life: pick(0.5, 0.9), from: 0.1, to: 0.45, tint: what === "wall" ? PALE : DIRT, alpha: 0.45, turn: pick(0, 6) });
    },
    dust(x, y, size = 1) {
      puffs.emit(time, at3([x, y, 0.2]), { vel: [around(0.4), 0.35, around(0.4)], life: pick(1.2, 2), from: 0.2 * size, to: 0.8 * size, tint: DIRT, alpha: 0.28, turn: pick(0, 6) });
    },
    // a perfect win: a firework bursting high over (x, y), in gold
    firework(x, y, height) {
      const p = at3([x, y, height]);
      flash(p, 9, 1.4, 0.35);
      shine(p, 120);
      const n = 70;
      for (let i = 0; i < n; i++) {
        const [u, v] = [Math.random() * 2 - 1, Math.random() * Math.PI * 2];
        const s = pick(5, 7) / FX; // the scale shrinks bursts of war, not the celebration
        const w = Math.sqrt(1 - u * u);
        sparks.emit(time, p, [w * Math.cos(v) * s, u * s, w * Math.sin(v) * s], pick(1.1, 1.8), pick(0.05, 0.08) / FX, 1.2);
      }
    },
    // far fires on the horizon
    plume(x, y, z) {
      puffs.emit(time, at3([x + around(0.5), y, z]), { vel: [around(0.3), pick(1.5, 2.2), 0], drag: 0.12, life: pick(7, 9), from: 1, to: pick(4, 6), tint: SOOT, alpha: 0.5, turn: pick(0, 6) });
    },
    update(dt) {
      time += dt;
      for (const o of [puffs, blasts, fires, sparks, clods]) o.mat.uniforms.uTime.value = time;
      for (const l of lamps) l.intensity *= Math.exp(-9 * dt);
      for (const g of glares) {
        g.t += dt;
        g.s.visible = g.t < g.life;
        const k = 1 - g.t / g.life;
        g.s.material.color.setRGB(10 * g.power * k, 6.4 * g.power * k, 2.8 * g.power * k);
      }
      let n = 0;
      for (const t of tracers) {
        t.t += dt;
        if (n >= 160 || t.t > t.life) continue;
        const d = t.b.clone().sub(t.a);
        q.setFromUnitVectors(X, d.clone().normalize());
        m.compose(t.a.clone().addScaledVector(d, t.t / t.life), q, new THREE.Vector3(Math.min(1.6, d.length() * 0.5), 1, 1));
        tracerMesh.setMatrixAt(n++, m);
      }
      tracerMesh.count = n;
      tracerMesh.instanceMatrix.needsUpdate = true;
      for (let i = tracers.length - 1; i >= 0; i--) if (tracers[i].t > tracers[i].life) tracers.splice(i, 1);
    },
    clear() {
      for (const o of [puffs, blasts, fires]) o.clear();
      tracers.length = 0;
    },
  };
}

function glareTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const p = c.getContext("2d");
  const g = p.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.15, "rgba(255,255,255,.55)");
  g.addColorStop(0.4, "rgba(255,255,255,.13)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  p.fillStyle = g;
  p.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
