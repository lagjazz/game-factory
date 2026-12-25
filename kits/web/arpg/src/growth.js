// What grows and shines in the dark: crystals in clusters, mushrooms from a hand to a house high. A scene's "grow" list places them:
// {"kind": "crystal" | "mushroom", "at": [x, z], "r": 1.4, "high": 3, "tone": 0..1} or {"kind": ..., "scatter": 40, "high": 0.5}.
import * as THREE from "three";
import { LOOK } from "./look.js";
import { NOISE } from "./magic/noise.glsl.js";
import { noise, rng } from "./noise.js";
import { SCENE } from "./scene.js";
import { COLUMNS, FIRES, HALF, WALLS, height, paved, toWall } from "./yard.js";

export const growthUniforms = { uTime: { value: 0 } };
const tone = (k) => { const a = LOOK.glow.one, b = LOOK.glow.two; return a.map((v, i) => v + (b[i] - v) * k); };

function spots(kind, chance) {
  const out = [];
  for (const g of SCENE.grow.filter((q) => q.kind === kind)) {
    if (g.at) { out.push({ ...g, tone: g.tone ?? chance() * 0.3 }); continue; }
    for (let i = 0, tries = 0; i < g.scatter && tries < 4000; tries++) {
      const x = (chance() - 0.5) * 2 * (HALF - 6), z = -13 + 24 * chance();
      if (paved(x, z) > 0.25 || noise(x * 0.35 + 9, z * 0.35) < 0.42 || (WALLS.length && toWall(x, z) < 0.3) || COLUMNS.some((c) => Math.hypot(x - c.at[0], z - c.at[1]) < 1)) continue;
      out.push({ kind, at: [x, z], r: 0.35 + 0.3 * chance(), high: g.high * (0.4 + chance()), tone: noise(x * 0.2 + 4, z * 0.2) > 0.5 ? 0.85 * chance() + 0.15 : 0.15 * chance() });
      i++;
    }
  }
  return out;
}

function crystals(scene, chance) {
  const all = spots("crystal", chance), rows = [];
  for (const q of all) {
    const n = Math.round(3 + q.r * 5);
    for (let i = 0; i < n; i++) { const a = chance() * 6.283, d = i ? Math.sqrt(chance()) : 0, x = q.at[0] + Math.cos(a) * d * q.r * 0.75, z = q.at[1] + Math.sin(a) * d * q.r * 0.75, h = q.high * (i ? (1 - 0.72 * d) * (0.45 + 0.5 * chance()) : 1); rows.push({ x, z, h, w: 0.06 + h * (0.075 + 0.05 * chance()), lean: (i ? 0.12 + 0.75 * d : 0.1) * (0.6 + 0.8 * chance()), way: a, turn: chance() * 6, c: tone(Math.min(1, q.tone + 0.15 * chance())) }); }
  }
  if (!rows.length) return;
  const g = new THREE.CylinderGeometry(0.0, 1, 1, 6, 6).translate(0, 0.5, 0).toNonIndexed(), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = y > 0.76 ? (1 - y) / 0.24 : 1; const l = Math.hypot(p.getX(i), p.getZ(i)) || 1; p.setX(i, (p.getX(i) / l) * k * (l > 1e-4 || y < 0.99 ? 1 : 0)); p.setZ(i, (p.getZ(i) / l) * k * 0.86); if (y < 0.01 && l < 0.02) p.setXYZ(i, 0, 0, 0); }
  g.computeVertexNormals();
  const col = new Float32Array(rows.length * 3), m = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ uniforms: growthUniforms,
    vertexShader: "attribute vec3 aC; varying vec3 vN, vV, vP, vC, vW; void main(){ vC = aC; vP = position; vec4 w = instanceMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(instanceMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `uniform float uTime; varying vec3 vN, vV, vP, vC, vW; ${NOISE} void main(){ vec3 n = normalize(vN); float f = pow(1. - abs(dot(n, vV)), 2.); float in1 = fb(vP.xz * 3. + vP.y * vec2(2.2, 5.) + vW.xz), vein = smoothstep(.03, 0., abs(in1 - .5)); float beat = .82 + .18 * sin(uTime * .9 + vW.x * .8 + vW.z);
      vec3 c = vC * mix(.05, .3, vP.y) * (.5 + in1); c += vC * vC * 1.5 * vein * (1. - .5 * vP.y) + vC * 1.35 * f * beat + mix(vC, vec3(1.), .4) * smoothstep(.72, 1., vP.y) * .75 * beat; float r = max(dot(reflect(-vV, n), normalize(vec3(-.72,.62,-.34))), 0.); c += vec3(.8,.9,1.2) * pow(max(r, 0.), 40.) * 1.4; gl_FragColor = vec4(c, 1.); }` }), rows.length);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
  rows.forEach((q, i) => { E.set(q.lean * Math.sin(q.way), q.turn, -q.lean * Math.cos(q.way)); m.setMatrixAt(i, M.compose(new THREE.Vector3(q.x, height(q.x, q.z) - 0.1, q.z), Q.setFromEuler(E), new THREE.Vector3(q.w, q.h, q.w))); col.set(q.c, i * 3); });
  g.setAttribute("aC", new THREE.InstancedBufferAttribute(col, 3));
  m.castShadow = true; m.computeBoundingSphere();
  scene.add(m);
}

function mushrooms(scene, chance) {
  const all = spots("mushroom", chance), rows = [];
  for (const q of all) { const n = q.high > 1.5 ? 1 : 1 + Math.floor(chance() * 4); for (let i = 0; i < n; i++) { const a = chance() * 6.283, d = i ? 0.15 + q.high * 0.35 * chance() : 0, h = q.high * (i ? 0.35 + 0.5 * chance() : 1); rows.push({ x: q.at[0] + Math.cos(a) * d, z: q.at[1] + Math.sin(a) * d, h, lean: 0.06 + 0.2 * chance(), way: chance() * 6.283, c: tone(q.tone), s: chance() }); } }
  if (!rows.length) return;
  // one mushroom 1 m high: a bent stem, a cap with a rim that turns under, gills below. aPart: 0 stem, 1 cap, 2 gills
  const cap = [], under = [], stem = [];
  for (let i = 0; i <= 14; i++) { const k = i / 14; cap.push(new THREE.Vector2(0.5 * Math.sin(k * 1.66) * (1 - 0.05 * Math.sin(k * 9)), 0.715 + 0.235 * Math.max(0, Math.cos(k * 1.72)) ** 0.8 + (k > 0.9 ? -0.05 * (k - 0.9) * 10 : 0) + 0.05 * Math.exp(-((k * 5) ** 2)))); }
  for (let i = 0; i <= 8; i++) { const k = i / 8; under.push(new THREE.Vector2(0.49 - 0.43 * k, 0.66 + 0.075 * Math.sin(k * 3.1) - 0.01 * k)); }
  for (let i = 0; i <= 10; i++) { const k = i / 10; stem.push(new THREE.Vector2(0.085 - 0.035 * Math.sin(k * 2.6) + 0.03 * (1 - k) ** 4, k * 0.72)); }
  const parts = [[stem, 0, 12], [cap, 1, 30], [under, 2, 30]].map(([line, part, n]) => { const g = new THREE.LatheGeometry(line, n); g.setAttribute("aPart", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(part), 1)); return g; });
  const pos = [], nor = [], uv = [], pa = [], idx = [];
  for (const g of parts) { const o = pos.length / 3; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); uv.push(...g.attributes.uv.array); pa.push(...g.attributes.aPart.array); idx.push(...[...g.index.array].map((i) => i + o)); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute("aPart", new THREE.Float32BufferAttribute(pa, 1)); g.setIndex(idx);
  const col = new Float32Array(rows.length * 4), mat = new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, growthUniforms);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 aC; attribute float aPart; varying vec4 vC; varying vec3 vQ; varying float vPart; uniform float uTime;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvC = aC; vQ = position; vPart = aPart; transformed.x += .07 * sin(position.y * 2.6 + aC.w * 9.) * position.y + .012 * sin(uTime * .8 + aC.w * 20.) * position.y; if (aPart > .5) { float an = atan(position.z, position.x), rr = length(position.xz) * 2.; transformed.y += (.045 * sin(an * 3. + aC.w * 19.) + .03 * sin(an * 7. + aC.w * 31.) + .014 * sin(an * 17. + aC.w * 7.)) * rr * rr; transformed.xz *= 1. + (.07 * sin(an * 4. + aC.w * 23.) + .03 * sin(an * 11. + aC.w * 3.)) * rr; }");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec4 vC; varying vec3 vQ; varying float vPart; uniform float uTime; ${NOISE}`)
      .replace("#include <color_fragment>", `float ang = atan(vQ.z, vQ.x), rad = length(vQ.xz); float beat = .8 + .2 * sin(uTime * .9 + vC.w * 30.); vec3 glow = vec3(0.);
        if (vPart > 1.5) { float gill = .5 + .5 * sin(ang * 46.); diffuseColor.rgb = vC.rgb * .3; glow = vC.rgb * (.35 + 1.3 * gill) * smoothstep(.02, .3, rad) * beat * 1.25; }
        else if (vPart > .5) { float q = fb(vQ.xz * 9. + vC.w * 20.), fine = fb(vec2(ang * 9., rad * 5.) + vC.w * 7.); float wart = smoothstep(.60, .70, fb(vQ.xz * 15. + vC.w * 40.)) * smoothstep(.04, .16, rad); float ray = .5 + .5 * sin(ang * 38. + 5. * q); diffuseColor.rgb = mix(vec3(.055,.045,.05), vC.rgb * .20 + .02, .35 + .4 * q) * (.55 + .8 * fine) * (.85 + .25 * ray * smoothstep(.25,.5,rad)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.30,.28,.26), wart * .6); float rim = pow(clamp(rad / .5, 0., 1.), 7.); glow = vC.rgb * (wart * .5 + rim * (.55 + .5 * ray) + .10 * q) * beat; }
        else { diffuseColor.rgb = vec3(.34,.3,.27) * (.6 + .6 * fb(vec2(ang * 3., vQ.y * 14.))); glow = vC.rgb * smoothstep(.3, .72, vQ.y) * .16 * beat; }`)
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += glow;");
  };
  const m = new THREE.InstancedMesh(g, mat, rows.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
  rows.forEach((q, i) => { E.set(q.lean * Math.sin(q.way), q.way, -q.lean * Math.cos(q.way)); const w = q.h * (q.h > 2 ? 0.95 : 1.15); m.setMatrixAt(i, M.compose(new THREE.Vector3(q.x, height(q.x, q.z) - 0.03, q.z), Q.setFromEuler(E), new THREE.Vector3(w, q.h, w))); col.set([...q.c, q.s], i * 4); });
  g.setAttribute("aC", new THREE.InstancedBufferAttribute(col, 4));
  m.castShadow = m.receiveShadow = true; m.computeBoundingSphere();
  scene.add(m);
}
/** The broken bell: bronze gone green, a piece out of its rim, lying as it fell. {"kind": "bell", "at", "high", "lean", "turn"} */
function bells(scene) {
  for (const q of SCENE.grow.filter((g) => g.kind === "bell")) {
    const line = [[0, 1], [0.12, 0.99], [0.22, 0.94], [0.29, 0.84], [0.32, 0.66], [0.35, 0.46], [0.41, 0.28], [0.5, 0.12], [0.6, 0.02], [0.61, 0], [0.55, 0.01], [0.46, 0.13], [0.37, 0.29], [0.31, 0.47], [0.28, 0.66], [0.25, 0.83], [0, 0.93]].map(([x, y]) => new THREE.Vector2(x, y));
    const g = new THREE.LatheGeometry(line, 96), mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.42, 0.26, 0.11), metalness: 0.72, roughness: 0.42, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, growthUniforms);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vQ;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvQ = position;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vQ; uniform float uTime; ${NOISE}`).replace("#include <color_fragment>", `float a = atan(vQ.z, vQ.x), jag = .16 * (fb(vec2(a * 6., vQ.y * 7.)) - .5) + .03 * sin(a * 40.); float tear = abs(a - .7 + jag * 1.4) - .34 * smoothstep(.72, .0, vQ.y + jag); if (tear < 0.) discard; float old = fb(vec2(a * 3., vQ.y * 6.)) ; float band = smoothstep(.012, 0., abs(vQ.y - .24)) + smoothstep(.01, 0., abs(vQ.y - .29)) + smoothstep(.012, 0., abs(vQ.y - .74));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.10,.23,.19), smoothstep(.42, .72, old) * .85) * (.7 + .6 * old + .5 * band);`).replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vec3(3.2,1.7,.5) * smoothstep(.035, 0., tear) * (.55 + .45 * sin(uTime * 1.3));");
    };
    const m = new THREE.Mesh(g, mat);
    m.scale.setScalar(q.high); m.rotation.set(q.lean ?? 0.35, ((q.turn ?? 0) * Math.PI) / 180, 0, "YXZ"); m.position.set(q.at[0], height(...q.at) - 0.06 * q.high, q.at[1]); m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }
}
export function buildGrowth(scene) { const chance = rng(303); bells(scene); crystals(scene, chance); mushrooms(scene, chance); return FIRES.length; }
