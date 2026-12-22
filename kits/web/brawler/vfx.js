// What a blow looks like (kits/web/brawler): blackbody sparks, a white-hot core, a shockwave ring, a light just outside the
// body, ribbons behind the striking fist or foot, the fireballs, dust, and the aura of a super. Pooled, additive, short.
// Everything spawns on the contact frame (docs/VFX_AND_COMBAT_JUICE_SPEC.md: contact = hitstop = flash = VFX).
import * as THREE from "three";
import { chargeOf, makeKiBalls } from "./kiball.js";
import { makeTelegraphs } from "./telegraph.js";
import { RUSH_WARN, isRush } from "./ai.js";
import { TIERS, toWorld } from "./rules.js";

const MAX_SPARKS = 900;
const MAX_PUFFS = 160;
const MAX_RINGS = 24;
const RIBBON = 26; // points in a limb's ribbon
const v3 = (p) => new THREE.Vector3(p[0], p[2], -p[1]); // sim (x, y, z up) -> three

/** Colours by who strikes: the hero's tide, the Foundry's molten iron, the Scythe's embers, the thugs' plain sparks, Yan's jade wind. */
/** The spark palette of a ball's look: the red ki throws molten sparks. */
export const shotPalette = (look) => ({ ember: "ember", crimson: "molten", jade: "jade" })[look] ?? "tide";
export const PALETTE = {
  tide: { core: [1.6, 2.4, 3.2], hot: [0.6, 1.9, 3.4], cool: [0.05, 0.35, 1.2], ribbon: 0x6fd8ff },
  molten: { core: [3.2, 2.2, 1.2], hot: [3.0, 1.1, 0.25], cool: [0.9, 0.12, 0.02], ribbon: 0xff7a2a },
  ember: { core: [3.0, 1.6, 1.3], hot: [3.2, 0.7, 0.35], cool: [0.8, 0.05, 0.15], ribbon: 0xff3d4f },
  jade: { core: [1.6, 3.2, 2.2], hot: [0.5, 2.8, 1.4], cool: [0.03, 0.8, 0.35], ribbon: 0x7dffb0 },
  plain: { core: [3.0, 2.6, 2.0], hot: [3.0, 1.9, 0.7], cool: [1.2, 0.3, 0.05], ribbon: 0xfff0d0 },
};

function sparkLayer(scene) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const attr = (n) => new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPARKS * n), n).setUsage(THREE.DynamicDrawUsage);
  const a = { aPos: attr(3), aVel: attr(3), aLook: attr(4), aHot: attr(3), aCool: attr(3) }; // look: birth, life, size, drag
  for (const [k, v] of Object.entries(a)) geo.setAttribute(k, v);
  geo.instanceCount = MAX_SPARKS;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 } },
    vertexShader: `uniform float uTime; attribute vec3 aPos, aVel, aHot, aCool; attribute vec4 aLook;
      varying vec2 vUv; varying float vAge; varying vec3 vHot, vCool;
      void main() {
        float t = uTime - aLook.x; vAge = t / aLook.y; vUv = position.xy; vHot = aHot; vCool = aCool;
        if (vAge > 1.0 || vAge < 0.0) { gl_Position = vec4(2.0); return; }
        float k = aLook.w;                      // air drag: fast at first, then hanging
        float travel = (1.0 - exp(-k * t)) / k;
        vec3 p = aPos + aVel * travel + vec3(0.0, -6.5, 0.0) * t * t * 0.5;
        vec3 vel = aVel * exp(-k * t) + vec3(0.0, -6.5, 0.0) * t;
        vec4 c = modelViewMatrix * vec4(p, 1.0);
        vec3 v = (modelViewMatrix * vec4(vel, 0.0)).xyz;
        float speed = length(v.xy);
        vec2 d = speed > 0.01 ? v.xy / speed : vec2(1.0, 0.0);
        float s = aLook.z * (1.0 - vAge * 0.7);
        float stretch = 1.0 + min(speed * 0.06, 5.0);  // a fast spark is a streak
        c.xy += d * position.x * s * stretch + vec2(-d.y, d.x) * position.y * s;
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: `varying vec2 vUv; varying float vAge; varying vec3 vHot, vCool;
      void main() {
        float r = max(0.0, 1.0 - length(vUv));
        // blackbody: white, then the hot colour, then the cool one as it dies
        vec3 white = vec3(4.0);
        vec3 c = vAge < 0.15 ? mix(white, vHot, vAge / 0.15) : mix(vHot, vCool, (vAge - 0.15) / 0.85);
        gl_FragColor = vec4(c * r * r * (1.0 - vAge * vAge), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  scene.add(mesh);
  let next = 0;
  return {
    mat,
    emit(pos, vel, life, size, drag, hot, cool) {
      const i = next++ % MAX_SPARKS;
      a.aPos.setXYZ(i, pos.x, pos.y, pos.z);
      a.aVel.setXYZ(i, vel.x, vel.y, vel.z);
      a.aLook.setXYZW(i, mat.uniforms.uTime.value, life, size, drag);
      a.aHot.setXYZ(i, ...hot);
      a.aCool.setXYZ(i, ...cool);
      for (const v of Object.values(a)) v.needsUpdate = true;
    },
  };
}

/** Soft round puffs: dust (normal blending) and glows (additive), as camera-facing sprites. */
function puffLayer(scene, additive) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const attr = (n) => new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * n), n).setUsage(THREE.DynamicDrawUsage);
  const a = { aPos: attr(3), aVel: attr(3), aLook: attr(4), aColor: attr(4) }; // look: birth, life, size0, size1
  for (const [k, v] of Object.entries(a)) geo.setAttribute(k, v);
  geo.instanceCount = MAX_PUFFS;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `uniform float uTime; attribute vec3 aPos, aVel; attribute vec4 aLook, aColor; varying vec2 vUv; varying float vAge; varying vec4 vColor;
      void main() {
        float t = uTime - aLook.x; vAge = t / aLook.y; vUv = position.xy; vColor = aColor;
        if (vAge > 1.0 || vAge < 0.0) { gl_Position = vec4(2.0); return; }
        vec3 p = aPos + aVel * (1.0 - exp(-3.0 * t)) / 3.0;
        vec4 c = modelViewMatrix * vec4(p, 1.0);
        float s = mix(aLook.z, aLook.w, 1.0 - (1.0 - vAge) * (1.0 - vAge));
        c.xy += position.xy * s;
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: `varying vec2 vUv; varying float vAge; varying vec4 vColor;
      void main() {
        float r = length(vUv);
        float soft = smoothstep(1.0, 0.0, r);
        float fade = ${additive ? "(1.0 - vAge) * (1.0 - vAge)" : "smoothstep(0.0, 0.12, vAge) * (1.0 - vAge)"};
        gl_FragColor = vec4(vColor.rgb ${additive ? "* soft * soft * fade" : ""}, ${additive ? "1.0" : "vColor.a * soft * fade"});
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = additive ? 6 : 4;
  scene.add(mesh);
  let next = 0;
  return {
    mat,
    emit(pos, vel, life, s0, s1, color) {
      const i = next++ % MAX_PUFFS;
      a.aPos.setXYZ(i, pos.x, pos.y, pos.z);
      a.aVel.setXYZ(i, vel.x, vel.y, vel.z);
      a.aLook.setXYZW(i, mat.uniforms.uTime.value, life, s0, s1);
      a.aColor.setXYZW(i, ...color);
      for (const v of Object.values(a)) v.needsUpdate = true;
    },
  };
}

/** Thin soft rings that grow and fade: the shockwave of a heavy blow, flat on the ground or facing the camera. */
function ringLayer(scene) {
  const geo = new THREE.PlaneGeometry(2, 2);
  const rings = [];
  for (let i = 0; i < MAX_RINGS; i++) {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uAge: { value: 1 }, uColor: { value: new THREE.Color() }, uWidth: { value: 0.08 } },
      vertexShader: "varying vec2 vUv; void main() { vUv = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec2 vUv; uniform float uAge; uniform vec3 uColor; uniform float uWidth;
        void main() {
          float r = length(vUv);
          float w = uWidth * (1.0 - uAge * 0.6);
          float band = exp(-pow((r - (1.0 - w)) / w, 2.0)) * step(r, 1.0);
          float inner = smoothstep(1.0 - w * 4.0, 1.0, r) * 0.25 * step(r, 1.0); // a faint wash inside the edge
          float edge = 1.0 - smoothstep(0.96, 1.0, r);
          gl_FragColor = vec4(uColor * (band + inner) * edge * pow(1.0 - uAge, 1.6), 1.0);
        }`,
    });
    const m = new THREE.Mesh(geo, mat);
    m.visible = false;
    m.renderOrder = 6;
    m.frustumCulled = false;
    scene.add(m);
    rings.push({ m, age: 1, life: 1, r0: 0, r1: 1 });
  }
  let next = 0;
  return {
    spawn(pos, r0, r1, life, color, flat, camera, width = 0.09) {
      const r = rings[next++ % MAX_RINGS];
      Object.assign(r, { age: 0, life, r0, r1 });
      r.m.material.uniforms.uColor.value.setRGB(...color.map((c) => c * 0.55));
      r.m.material.uniforms.uWidth.value = width;
      r.m.position.copy(pos);
      if (flat) r.m.rotation.set(-Math.PI / 2, 0, 0);
      else r.m.quaternion.copy(camera.quaternion);
      r.m.visible = true;
    },
    update(dt) {
      for (const r of rings) {
        if (!r.m.visible) continue;
        r.age += dt / r.life;
        if (r.age >= 1) {
          r.m.visible = false;
          continue;
        }
        const k = 1 - (1 - r.age) ** 3;
        r.m.scale.setScalar(r.r0 + (r.r1 - r.r0) * k);
        r.m.material.uniforms.uAge.value = r.age;
      }
    },
  };
}

/** A fading ribbon behind a striking fist or foot. */
function ribbonOf(scene) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(RIBBON * 2 * 3);
  const uv = Float32Array.from({ length: RIBBON * 4 }, (_, i) => (i % 2 ? Math.floor(i / 2) % 2 : Math.floor(i / 4) / (RIBBON - 1)));
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  const idx = [];
  for (let i = 0; i < RIBBON - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  g.setIndex(idx);
  // a brush stroke of light: white-hot along the fist, its colour behind, bristles tearing it open toward the tail.
  // Premultiplied: it both covers and glows, so it reads against a sunlit wall, where adding light shows nothing
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uColor: { value: new THREE.Color() }, uHeat: { value: 0 }, uLen: { value: 1 }, uSeed: { value: Math.random() * 9 } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 uColor; uniform float uHeat; uniform float uLen; uniform float uSeed; varying vec2 vUv;
      float h(float n) { return fract(sin(n * 91.7 + uSeed) * 43758.5); }
      float n1(float x) { float i = floor(x); return mix(h(i), h(i + 1.0), smoothstep(0.0, 1.0, fract(x))); }
      void main() {
        float along = vUv.x / max(uLen, 0.05);        // 0 at the fist, 1 at the tail
        float edge = 1.0 - vUv.y;                       // 1 on the fist's own path
        float hair = n1(vUv.y * 22.0) * 0.6 + n1(vUv.y * 57.0) * 0.4;
        float body = smoothstep(0.0, 0.10, edge) * (1.0 - along);
        body *= smoothstep(along * 1.15 - 0.25, along * 1.15 + 0.05, hair + 0.25 * edge);
        float core = pow(edge, 5.0) * (1.0 - along) * (1.0 - along);
        float a = clamp(body * uHeat, 0.0, 1.0);
        vec3 c = uColor * (0.55 + edge * 0.9) * a + vec3(1.9) * core * uHeat;
        gl_FragColor = vec4(c, a * 0.78);
      }` });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  scene.add(mesh);
  return { mesh, pts: [], color: new THREE.Color(), heat: 0 };
}

/** hitfx: the anime hit sparks (hitfx.js), or null. */
export function makeVfx(scene, camera, reduced = false, hitfx = null) {
  // which way on screen a blow going dir (radians in the sim's ground plane) points: the sparks follow it
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const onScreen = (p, dir) => {
    A.copy(p).project(camera);
    B.set(p.x + Math.cos(dir), p.y, p.z - Math.sin(dir)).project(camera);
    return Math.atan2((B.y - A.y), (B.x - A.x) * camera.aspect);
  };
  const sparks = sparkLayer(scene);
  const dust = puffLayer(scene, false);
  const glow = puffLayer(scene, true);
  const rings = ringLayer(scene);
  const light = new THREE.PointLight(0xffd2a0, 0, 7, 2);
  scene.add(light);
  let lightT = 0;
  let time = 0;
  const ribbons = new Map(); // fighter id + limb -> ribbon
  const orbs = new Map(); // projectile id -> mesh (only without the pack sprites)
  const kiballs = makeKiBalls(scene, camera, hitfx?.maps);
  const tele = makeTelegraphs(scene, hitfx?.maps);
  const shotLights = [0].map(() => {
    const l = new THREE.PointLight(0xffffff, 0, 5, 2);
    scene.add(l);
    return l;
  });
  const freeLight = (l) => {
    if (!l) return;
    l.intensity = 0;
    l.userData.busy = false;
  };
  const orbGeo = new THREE.SphereGeometry(1, 24, 16);
  const lanceGeo = new THREE.ConeGeometry(0.5, 1, 18, 1, true).rotateZ(-Math.PI / 2);
  const shellMat = (color) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(...color) } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() { vec4 w = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -w.xyz; vP = position; gl_Position = projectionMatrix * w; }`,
    fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        float swirl = 0.5 + 0.5 * sin(atan(vP.z, vP.x) * 5.0 + vP.y * 9.0 - uTime * 14.0);
        float core = pow(abs(dot(normalize(vN), normalize(vV))), 8.0);
        float bands = smoothstep(0.55, 1.0, swirl) * (1.0 - rim);   // curling streaks of sea-light across the face
        gl_FragColor = vec4(uColor * (rim * (0.6 + swirl) * 0.9 + bands * 0.55 + core * 0.7), 1.0);
      }`,
  });
  const tint = (f) => PALETTE[f.def.palette ?? (f.team === "player" ? "tide" : "plain")] ?? PALETTE.plain;

  function burst(at, dir, tier, pal, scale = 1) {
    const t = TIERS[tier] ?? TIERS.light;
    const p = v3(at);
    const d = new THREE.Vector3(Math.cos(dir), 0, -Math.sin(dir));
    const n = Math.round(t.sparks * (reduced ? 0.5 : 1) * scale);
    for (let i = 0; i < n; i++) {
      // a cone along the blow, some sprayed wide
      const spread = i % 4 === 0 ? 1.4 : 0.6;
      const v = d.clone().multiplyScalar(4 + Math.random() * 9)
        .add(new THREE.Vector3((Math.random() - 0.5) * 9 * spread, Math.random() * 6 - 1, (Math.random() - 0.5) * 9 * spread));
      sparks.emit(p, v, 0.2 + Math.random() * 0.45, 0.025 + Math.random() * 0.035, 4 + Math.random() * 4, pal.hot, pal.cool);
    }
    // a small white-hot core; the star, the shapes and the rings are the anime sparks' (hitfx.js) when they are
    // loaded. Big soft glows here, under the bloom, made a white globe that hid the blow
    const big = { light: 0.35, medium: 0.5, heavy: 0.72, crit_finisher: 1.0 }[tier] ?? 0.4;
    const soft = hitfx ? 0.3 : 1;
    glow.emit(p, new THREE.Vector3(), 0.08, big * 0.5 * soft, big * 0.9 * soft, [...pal.core.map((c) => c * (hitfx ? 0.5 : 1)), 1]);
    if (!hitfx) {
      glow.emit(p, d.clone().multiplyScalar(0.8), 0.26, big * 0.5, big * 2.0, [pal.hot[0] * 0.55, pal.hot[1] * 0.55, pal.hot[2] * 0.55, 1]);
      glow.emit(p, new THREE.Vector3(), 0.07, big * 1.6, big * 2.4, [pal.core[0] * 0.35, pal.core[1] * 0.35, pal.core[2] * 0.35, 1]);
      if (tier !== "light") rings.spawn(p, big * 0.15, big * (tier === "crit_finisher" ? 1.9 : 1.1), tier === "crit_finisher" ? 0.34 : 0.22, pal.hot, false, camera, 0.07);
    }
    if (tier === "heavy" || tier === "crit_finisher") rings.spawn(new THREE.Vector3(p.x, 0.04, p.z), 0.3, big * 2.4, 0.45, pal.hot.map((c) => c * 0.35), true, null, 0.05);
    // the light sits outside the body, toward the camera, so it lights the fighters and not their insides
    const toCam = camera.position.clone().sub(p).normalize();
    light.position.copy(p).addScaledVector(toCam, 0.9);
    light.color.setRGB(...pal.core.map((c) => c / 3.2));
    // a lick of light on the faces, not a floodlight: at 30 x tier, 0.9 m off, it lit the struck body white under the
    // bloom and the blow vanished into it
    light.intensity = (hitfx ? 6 : 30) * big;
    lightT = 0.07;
  }

  function puff(at, n, size, color = [0.55, 0.47, 0.38, 0.55]) {
    const p = v3(at);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = new THREE.Vector3(Math.cos(a) * (1.2 + Math.random() * 1.6), 0.3 + Math.random() * 0.6, Math.sin(a) * (1.2 + Math.random() * 1.6));
      dust.emit(p.clone().add(new THREE.Vector3(Math.cos(a) * 0.2, 0.1, Math.sin(a) * 0.2)), v, 0.7 + Math.random() * 0.6, size * 0.4, size * (1.2 + Math.random() * 0.6), color);
    }
  }

  const vfx = {
    /** The colour of f's light: its palette's hot tone. */
    colorOf: (f) => tint(f).hot,
    /** One sim event, on the frame it happens. */
    event(e, sim) {
      if (e.type === "startup" && !isRush(e.move)) tele?.start(e.f, e.move); // a rush was marked when announced
      if (e.type === "warn") tele?.warn(e, RUSH_WARN);
      if (e.type === "hit") {
        const pal = tint(e.att);
        const tier = e.counter ? (e.tier === "light" ? "medium" : "heavy") : e.tier;
        burst(e.at, e.dir, tier, pal, e.ko ? 1.8 : 1);
        hitfx?.spawn(e.ko ? "crit_finisher" : tier, v3(e.at), onScreen(v3(e.at), e.dir), pal);
        if (e.throw) puff([e.o.x, e.o.y, 0], 8, 0.8);
      } else if (e.type === "block") {
        // a block is a flat blue-white flash and a few sparks off the forearms
        const p = v3(e.at);
        hitfx?.spawn("block", p, 0, PALETTE.plain);
        if (!hitfx) {
          glow.emit(p, new THREE.Vector3(), 0.1, 0.25, 0.7, [1.2, 1.8, 2.6, 1]);
          rings.spawn(p, 0.12, 0.55, 0.16, [0.6, 0.9, 1.4], false, camera, 0.1);
        }
        for (let i = 0; i < 8; i++) sparks.emit(p, new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6), 0.18, 0.012, 7, [1.6, 2.2, 3.0], [0.2, 0.4, 1.0]);
      } else if (e.type === "land") {
        puff([e.f.x, e.f.y, 0], e.heavy ? 12 : 4, e.heavy ? 1.0 : 0.5);
        if (e.heavy) hitfx?.dust(new THREE.Vector3(e.f.x, 0.4, -e.f.y));
      } else if (e.type === "ko") {
        burst(e.at, e.dir, "crit_finisher", tint(e.att), 1.5);
        if (!hitfx) rings.spawn(v3(e.at), 0.3, 2.8, 0.5, [2.0, 1.8, 1.5], false, camera, 0.05);
      } else if (e.type === "clash") {
        burst(e.at, 0, "heavy", PALETTE.plain, 1.4);
        if (kiballs) kiballs.burst({ x: e.at[0], y: e.at[1], z: e.at[2], size: 0.5, look: "tide" });
        else rings.spawn(v3(e.at), 0.2, 2.2, 0.36, [2.0, 2.0, 2.0], false, camera, 0.06);
      } else if (e.type === "fizzle") {
        kiballs?.burst(e.p, e.p.life > 0);
        const pal = PALETTE[shotPalette(e.p.look)];
        glow.emit(new THREE.Vector3(e.p.x, e.p.z, -e.p.y), new THREE.Vector3(), 0.25, 0.3, 1.2, [...pal.hot, 1]);
      } else if (e.type === "super") {
        // the flash of a super: a tall column of the fighter's colour and a ring on the floor
        const pal = tint(e.f);
        const p = new THREE.Vector3(e.f.x, 1.0, -e.f.y);
        rings.spawn(new THREE.Vector3(e.f.x, 0.05, -e.f.y), 0.4, 3.6, 0.6, pal.hot, true, null, 0.06);
        if (kiballs) kiballs.burst({ x: e.f.x, y: e.f.y, z: 1.0, size: 0.45, look: e.f.def.palette === "ember" || e.f.def.palette === "molten" ? "ember" : "tide" });
        else {
          glow.emit(p, new THREE.Vector3(), 0.55, 0.6, 2.6, [...pal.core, 1]);
          rings.spawn(p, 0.2, 1.8, 0.45, pal.core, false, camera, 0.06);
        }
        for (let i = 0; i < 60; i++) {
          const a = (i / 60) * Math.PI * 2;
          sparks.emit(new THREE.Vector3(e.f.x + Math.cos(a) * 0.5, 0.2 + Math.random() * 1.6, -e.f.y - Math.sin(a) * 0.5),
            new THREE.Vector3(Math.cos(a) * 1.5, 3 + Math.random() * 4, -Math.sin(a) * 1.5), 0.6, 0.018, 2, pal.hot, pal.cool);
        }
      } else if (e.type === "ex") {
        // an EX: a quick gold flare round the body and sparks rising, a lesser super flash
        const p = new THREE.Vector3(e.f.x, 1.0, -e.f.y);
        glow.emit(p, new THREE.Vector3(), 0.3, 0.4, 1.6, [2.4, 1.9, 0.6, 1]);
        rings.spawn(new THREE.Vector3(e.f.x, 0.05, -e.f.y), 0.3, 1.9, 0.35, [2.4, 1.9, 0.6], true, null, 0.06);
        for (let i = 0; i < 28; i++) {
          const a = (i / 28) * Math.PI * 2;
          sparks.emit(new THREE.Vector3(e.f.x + Math.cos(a) * 0.4, 0.2 + Math.random() * 1.4, -e.f.y - Math.sin(a) * 0.4),
            new THREE.Vector3(Math.cos(a) * 1.2, 2.5 + Math.random() * 3, -Math.sin(a) * 1.2), 0.45, 0.016, 3, [2.6, 2.1, 0.8], [1.2, 0.5, 0.1]);
        }
      } else if (e.type === "rush") {
        // the rush: a green burst at the heels and a ring, the colour SF6 players read as Drive
        puff([e.f.x, e.f.y, 0], 6, 0.6, [0.35, 0.9, 0.5, 0.6]);
        rings.spawn(new THREE.Vector3(e.f.x, 0.05, -e.f.y), 0.25, 1.5, 0.3, [0.6, 2.2, 1.0], true, null, 0.08);
        glow.emit(new THREE.Vector3(e.f.x, 1.0, -e.f.y), new THREE.Vector3(), 0.22, 0.35, 1.2, [0.6, 2.0, 1.0, 1]);
      } else if (e.type === "wall") {
        // a body slammed into a wall: dust off the wall, a white jolt where it hit
        puff([e.f.x, e.f.y, 0.6], 10, 0.9);
        hitfx?.dust(new THREE.Vector3(e.f.x, 0.8, -e.f.y));
        burst(e.at, e.dir, "heavy", PALETTE.plain, 1.1);
      } else if (e.type === "blast") {
        const p = v3(e.at);
        for (let i = 0; i < 26; i++) {
          const a = Math.random() * 6.28;
          const v = new THREE.Vector3(Math.cos(a) * (1 + Math.random() * 5), 1 + Math.random() * 5, Math.sin(a) * (1 + Math.random() * 4));
          glow.emit(p, v, 0.3 + Math.random() * 0.35, 0.5, 1.5, i % 3 ? [3, 1.1, 0.2, 1] : [3.4, 2.6, 1.2, 1]);
          dust.emit(p, v.clone().multiplyScalar(0.7), 1.4 + Math.random(), 0.7, 2.6, [0.16, 0.14, 0.13, 0.6]);
        }
        rings.spawn(new THREE.Vector3(p.x, 0.05, p.z), 0.4, e.r * 1.5, 0.45, [3, 1.8, 0.8], true, null, 0.12);
        burst(e.at, 0, "crit_finisher", PALETTE.molten, 2.2);
      } else if (e.type === "smash") puff([e.b.x, e.b.y, 0.2], 8, 0.7);
      else if (e.type === "dash") puff([e.f.x, e.f.y, 0], 3, 0.45);
      else if (e.type === "dizzy") rings.spawn(new THREE.Vector3(e.f.x, 2.0, -e.f.y), 0.2, 0.6, 0.6, [2.2, 2.0, 0.6], true, null, 0.12);
      void sim;
    },

    update(dt, sim) {
      time += dt;
      for (const m of [sparks.mat, dust.mat, glow.mat]) m.uniforms.uTime.value = time;
      rings.update(dt);
      hitfx?.update(dt);
      tele?.update(dt);
      lightT -= dt;
      light.intensity = lightT > 0 ? light.intensity : light.intensity * Math.exp(-dt * 40);
      this.ribbons(sim);
      this.shots(dt, sim);
      // a fighter with a full bar glows faintly at the feet; a dizzy one sees stars
      for (const f of sim.fighters) {
        if (f.state === "ko") continue;
        if (f.meter >= 100 && Math.random() < dt * 8 * Math.floor(f.meter / 100)) {
          const pal = tint(f);
          const a = Math.random() * Math.PI * 2;
          sparks.emit(new THREE.Vector3(f.x + Math.cos(a) * 0.35, f.z + 0.1, -f.y - Math.sin(a) * 0.35), new THREE.Vector3(0, 1.5 + Math.random() * 1.5, 0), 0.6, 0.014, 1.5, pal.hot, pal.cool);
        }
        if (f.state === "dizzy" && Math.random() < dt * 14) {
          const a = time * 5 + Math.random();
          glow.emit(new THREE.Vector3(f.x + Math.cos(a) * 0.35, f.z + 1.95, -f.y - Math.sin(a) * 0.35), new THREE.Vector3(), 0.35, 0.05, 0.09, [2.5, 2.2, 0.6, 1]);
        }
      }
    },

    /** Ribbons behind the fist or foot that is striking, from the same baked track the blows land with. */
    ribbons(sim) {
      const live = new Set();
      for (const f of sim.fighters) {
        if (f.state !== "attack" || !f.row?.limbs) continue;
        const fps = f.row.fps ?? 30;
        for (const h of f.row.hits) {
          if (f.t < h.window[0] - 0.12 || f.t > h.window[1] + 0.08) continue;
          const track = f.row.limbs[h.limb];
          if (!track) continue;
          const id = `${f.id}:${h.limb}`;
          live.add(id);
          let r = ribbons.get(id);
          if (!r) ribbons.set(id, (r = ribbonOf(scene)));
          r.color.set(tint(f).ribbon);
          r.heat = { light: 0.75, medium: 1.0, heavy: 1.35, crit_finisher: 1.7 }[f.move.tier] ?? 0.8;
          if (f.team !== "player") r.heat *= 0.7; // the hero's strokes are the bold ones
          const k = f.t * fps;
          const i = Math.min(track.length - 1, Math.floor(k));
          const j = Math.min(track.length - 1, i + 1);
          const u = k - i;
          const p = track[i].map((c, n) => c + (track[j][n] - c) * u);
          const w = toWorld(f, p, f.scale);
          const tip = v3(w);
          // a ribbon is a short band: the limb and a point a little behind it toward the body
          const wide = { light: 0.7, medium: 0.58, heavy: 0.42, crit_finisher: 0.3 }[f.move.tier] ?? 0.6; // the heavier, the broader
          const back = v3(toWorld(f, [p[0] * wide, p[1] * wide, p[2] * (0.72 + wide * 0.28) + 0.25 * (1 - wide)], f.scale));
          r.pts.unshift([tip, back]);
          if (r.pts.length > RIBBON) r.pts.length = RIBBON;
        }
      }
      for (const [id, r] of ribbons) {
        if (!live.has(id)) {
          r.pts.pop(); // the tail catches up with the fist after the blow
          if (!r.pts.length) {
            scene.remove(r.mesh);
            r.mesh.geometry.dispose();
            r.mesh.material.dispose();
            ribbons.delete(id);
            continue;
          }
        }
        const pos = r.mesh.geometry.attributes.position;
        for (let n = 0; n < RIBBON; n++) {
          const [a, b] = r.pts[Math.min(n, r.pts.length - 1)];
          pos.setXYZ(n * 2, a.x, a.y, a.z);
          pos.setXYZ(n * 2 + 1, b.x, b.y, b.z);
        }
        const u = r.mesh.material.uniforms;
        u.uColor.value.copy(r.color);
        u.uHeat.value = r.heat;
        u.uLen.value = Math.max(2, r.pts.length) / RIBBON;
        pos.needsUpdate = true;
      }
    },

    /** Fireballs: a tide orb (a swirling sphere of sea-light) or an ember lance (a spear of fire). */
    shots(dt, sim) {
      if (kiballs) return this.wakes(dt, sim);
      const live = new Set();
      for (const p of sim.projectiles) {
        live.add(p.id);
        let o = orbs.get(p.id);
        const ember = p.look === "ember";
        const pal = PALETTE[shotPalette(p.look)];
        if (!o) {
          const g = new THREE.Group();
          const mat = shellMat(pal.hot);
          const shell = new THREE.Mesh(ember ? lanceGeo : orbGeo, mat);
          // a small hot heart in the fighter's colour, not a white bulb: the shell's swirl carries the look
          const core = new THREE.Mesh(orbGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(...pal.hot.map((c) => c * 0.55)) }));
          core.scale.setScalar(ember ? 0.08 : 0.1);
          g.add(shell, core);
          // lights come from a fixed pool: adding a light to the scene recompiles every lit material,
          // which on Windows (ANGLE/D3D) is a stall of seconds
          const light = shotLights.find((l) => !l.userData.busy);
          if (light) {
            light.userData.busy = true;
            light.color.setRGB(...pal.hot.map((c) => c / 3.4));
            light.intensity = 6;
          }
          scene.add(g);
          orbs.set(p.id, (o = { g, mat, shell, light }));
        }
        const yaw = Math.atan2(p.vy, p.vx);
        o.g.position.set(p.x, p.z, -p.y);
        o.g.rotation.set(0, yaw, 0);
        o.light?.position.copy(o.g.position);
        if (ember) o.shell.scale.set(p.size * 3.2, p.size * 0.8, p.size * 0.8);
        else o.shell.scale.setScalar(p.size * (1 + 0.08 * Math.sin(time * 30)));
        o.mat.uniforms.uTime.value = time;
        // a wake of spray behind it
        const back = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
        for (let i = 0; i < (reduced ? 1 : 3); i++) {
          const jitter = new THREE.Vector3((Math.random() - 0.5) * p.size, (Math.random() - 0.5) * p.size, (Math.random() - 0.5) * p.size);
          sparks.emit(o.g.position.clone().add(jitter), back.clone().multiplyScalar(2 + Math.random() * 3).add(jitter.multiplyScalar(4)), 0.3, 0.02, 3, pal.hot, pal.cool);
        }
        if (Math.random() < dt * 30) glow.emit(o.g.position.clone(), back.clone(), 0.25, p.size * 0.8, p.size * 1.4, [pal.hot[0] * 0.3, pal.hot[1] * 0.3, pal.hot[2] * 0.3, 1]);
      }
      for (const [id, o] of orbs) {
        if (live.has(id)) continue;
        scene.remove(o.g);
        o.mat.dispose();
        freeLight(o.light);
        orbs.delete(id);
      }
    },

    /** The sprite fireballs (kiball.js) and the spray they leave behind. */
    wakes(dt, sim) {
      kiballs.track(sim.projectiles, dt);
      kiballs.charge((sim.fighters ?? []).map(chargeOf).filter(Boolean), dt);
      kiballs.update(dt);
      for (const p of sim.projectiles) {
        const pal = PALETTE[shotPalette(p.look)];
        const yaw = Math.atan2(p.vy, p.vx);
        const at = new THREE.Vector3(p.x, p.z, -p.y);
        const back = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
        for (let i = 0; i < (reduced ? 1 : 2); i++) {
          const jitter = new THREE.Vector3((Math.random() - 0.5) * p.size, (Math.random() - 0.5) * p.size, (Math.random() - 0.5) * p.size);
          sparks.emit(at.clone().add(jitter), back.clone().multiplyScalar(2 + Math.random() * 3).add(jitter.multiplyScalar(5)), 0.28, 0.018, 3, pal.hot, pal.cool);
        }
      }
    },

    /** For the warm-up: one of each thing the fight makes as it goes (a ribbon, a fireball of each look), shown
     * now so its shader is built under the loading screen. Returns what takes them away again. */
    stand() {
      const unhit = hitfx?.stand() ?? (() => {});
      const unball = kiballs?.stand() ?? (() => {});
      const untele = tele?.stand() ?? (() => {});
      const ribbon = ribbonOf(scene);
      ribbon.mesh.geometry.setDrawRange(0, 6);
      const shots = ["ember", "tide"].map((look, k) => ({ id: -1 - k, look, x: k, y: 0, z: 1, vx: 1, vy: 0, size: 0.3 }));
      this.shots(0, { projectiles: shots });
      return () => {
        scene.remove(ribbon.mesh);
        ribbon.mesh.geometry.dispose();
        this.shots(0, { projectiles: [] });
        unball();
        untele();
        unhit();
      };
    },

    /** A wok's fire at `at` ([x, y, z]), k 0..1 of a full flare: called each frame it burns. */
    fire(at, k, dt) {
      if (Math.random() > dt * (14 + k * 60)) return;
      const p = v3(at).add(new THREE.Vector3((Math.random() - 0.5) * 0.24, 0, (Math.random() - 0.5) * 0.18));
      const s = 0.08 + k * 0.2;
      glow.emit(p, new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.8 + k * 2.4, 0), 0.22 + k * 0.25, s, s * 0.35, [2.6, 0.95, 0.18, 1]);
      if (k > 0.5 && Math.random() < 0.3) sparks.emit(p, new THREE.Vector3((Math.random() - 0.5) * 1.6, 2.5 + Math.random() * 2, (Math.random() - 0.5)), 0.6, 0.012, 1.5, [3, 1.4, 0.3], [0.9, 0.15, 0.02]);
    },

    /** One firecracker going off. */
    pop(at) {
      const p = v3(at);
      glow.emit(p, new THREE.Vector3(), 0.07, 0.12, 0.42, [3, 2.6, 1.8, 1]);
      dust.emit(p, new THREE.Vector3((Math.random() - 0.5), 0.4, (Math.random() - 0.5)), 0.9, 0.1, 0.5, [0.85, 0.83, 0.8, 0.35]);
      for (let i = 0; i < 7; i++) sparks.emit(p, new THREE.Vector3((Math.random() - 0.5) * 7, Math.random() * 4, (Math.random() - 0.5) * 5), 0.35, 0.02, 4, [3, 1.8, 0.6], [1.4, 0.1, 0.05]);
    },

    reset() {
      for (const r of ribbons.values()) scene.remove(r.mesh);
      ribbons.clear();
      for (const o of orbs.values()) {
        scene.remove(o.g);
        freeLight(o.light);
      }
      orbs.clear();
      kiballs?.clear();
      tele?.clear();
    },
  };
  return vfx;
}
