// The great ones: a hole in the world, a bird of fire, a falling star, a bell of light, rings that run over the ground.
import * as THREE from "three";
import { NOISE } from "./noise.glsl.js";

const quad = (o) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, ...o });
const put = (scene, geometry, material, order = 5) => { const m = new THREE.Mesh(geometry, material); m.frustumCulled = false; m.renderOrder = order; m.visible = false; scene.add(m); return m; };
const PLAIN = "varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }";

/** A black ball in a turning disc of light. */
export function buildHole(scene) {
  const core = put(scene, new THREE.SphereGeometry(1, 32, 20), new THREE.ShaderMaterial({ vertexShader: "varying vec3 vN, vV; void main(){ vec4 v = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -v.xyz; gl_Position = projectionMatrix * v; }", fragmentShader: "varying vec3 vN, vV; void main(){ float f = pow(1. - max(dot(normalize(vN), normalize(vV)), 0.), 3.5); gl_FragColor = vec4(vec3(1.7,.7,3.6) * f * 1.6, 1.); }" }), 5);
  const disc = put(scene, new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), quad({ uniforms: { uTime: { value: 0 }, uK: { value: 1 } }, vertexShader: PLAIN,
    fragmentShader: `varying vec2 vU; uniform float uTime, uK; ${NOISE} void main(){ vec2 p = vU * 2. - 1.; float r = length(p), a = atan(p.y, p.x); float w = a + 5.5 / (r + .22) - uTime * 5.; vec2 q = vec2(cos(w), sin(w)) * (1.4 + r * 2.); float d = fb(q * 1.7 + r * 5.) * fb(q * 3.1 - uTime); float body = smoothstep(.2, .3, r) * smoothstep(1., .32, r);
      vec3 c = mix(vec3(6., 3.6, 5.), mix(vec3(2.1,.5,3.6), vec3(.16,.1,.9), smoothstep(.4,.9,r)), smoothstep(.24,.5,r)); gl_FragColor = vec4(c * d * body * 3.1 * uK, 1.); }` }), 6);
  return { show(at, size, t, k = 1) { core.visible = disc.visible = size > 0.01; core.position.copy(at); core.scale.setScalar(Math.max(0.001, size * 0.3)); disc.position.copy(at); disc.scale.setScalar(Math.max(0.001, size * 1.5)); disc.rotation.set(0.16 * Math.sin(t * 1.3), 0, 0.14 * Math.cos(t)); disc.material.uniforms.uTime.value = t; disc.material.uniforms.uK.value = k; } };
}

/** A bird made of flame: wings of single feathers that beat, a neck and a beak in front, a long tail; all of it burning backwards. */
export function buildPhoenix(scene, dust) {
  const pos = [], uv = [], arm = [], idx = [];
  // a feather: a narrow leaf from its root along a direction; aArm = how far out on the wing its root is (the beat bends there)
  const leaf = (x, y, z, dx, dz, long, wide, out, seed, lift = 0) => {
    const o = pos.length / 3, n = 7, l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l;
    for (let i = 0; i <= n; i++) { const k = i / n, w = wide * Math.sin(Math.min(1, k * 1.25 + 0.12) * 2.6) * (1 - 0.35 * k); for (const s of [-1, 1]) { pos.push(x + ux * long * k - uz * w * s, y + lift * k * k, z + uz * long * k + ux * w * s); uv.push(s * 0.5 + 0.5, k); arm.push(out, seed); } if (i) { const q = o + i * 2; idx.push(q - 2, q - 1, q, q - 1, q + 1, q); } }
  };
  for (const s of [-1, 1]) {
    for (let i = 0; i < 17; i++) { const k = i / 16, x = 0.18 + 2.35 * k, z = -0.28 - 0.5 * Math.sin(k * 2.2) + 0.55 * k * k; leaf(s * x, 0, z, s * (0.1 + 1.15 * k * k), 1 - 0.45 * k, 0.75 + 0.85 * Math.sin(0.5 + k * 1.9), 0.17, x, i + 20 * s); }      // the long ones
    for (let i = 0; i < 13; i++) { const k = i / 12, x = 0.12 + 2.1 * k, z = -0.42 - 0.5 * Math.sin(k * 2.2) + 0.5 * k * k; leaf(s * x, 0.05, z, s * (0.25 + 0.5 * k), 1, 0.62, 0.14, x, i + 50 + 20 * s); }                                              // and those that cover their roots
  }
  for (let i = 0; i < 9; i++) { const a = (i - 4) * 0.13; leaf(a * 0.5, 0, 0.55, Math.sin(a), Math.cos(a), 2 + 1.5 * (1 - Math.abs(i - 4) / 4), 0.1, 0, 90 + i, -0.1); }                                                                                      // tail
  for (let i = 0; i < 5; i++) leaf(0, 0.03 * i, -0.75 + 0.18 * i, (i - 2) * 0.12, 1, 1.2, 0.26, 0, 110 + i);                                                                                                                                                  // body
  leaf(0, 0.12, -0.55, 0, -1, 0.95, 0.15, 0, 120, 0.28); leaf(0, 0.38, -1.38, 0, -1, 0.34, 0.05, 0, 121, -0.1);                                                                                                                                                  // neck, beak
  for (const s of [-1, 0, 1]) leaf(0, 0.42, -1.3, s * 0.4, 1, 0.5, 0.03, 0, 122 + s, 0.25);                                                                                                                                                                      // crest
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute("aArm", new THREE.Float32BufferAttribute(arm, 2)); g.setIndex(idx);
  const m = put(scene, g, quad({ uniforms: { uTime: { value: 0 }, uK: { value: 1 }, uFoe: { value: 0 } },
    vertexShader: `uniform float uTime; attribute vec2 aArm; varying vec2 vU; varying float vS; void main(){ vU = uv; vS = aArm.y; vec3 p = position; float a = aArm.x / 2.5, b = sin(uTime * 8. - a * 1.1); p.y += a * a * (1.05 * b + .55) + a * .12; p.x *= 1. - .14 * a * abs(b); p.y += .1 * uv.y * sin(uTime * 8. - 2.2 + aArm.y); if (aArm.y > 85. && aArm.y < 105.) { float k = uv.y; p.x += .35 * k * k * sin(uTime * 4. - k * 3. + aArm.y); p.y += .2 * k * sin(uTime * 5. - k * 4.); } gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: `uniform float uTime, uK, uFoe; varying vec2 vU; varying float vS; ${NOISE} void main(){ float x = abs(vU.x * 2. - 1.); float n = fb(vec2(vU.x * 2.5 + vS * 3.1, vU.y * 3. - uTime * 3.2)); float body = smoothstep(1., .55, x + (n - .45) * .8 * vU.y) * smoothstep(1.02, .55, vU.y + n * .42); float rib = smoothstep(.2, 0., x) * (1. - vU.y); float hot = body * (.35 + .5 * (1. - vU.y)) + rib * .5;
      vec3 c = mix(vec3(1.5,.16,.02), vec3(3.6,1.05,.12), smoothstep(.1,.55,hot)); c = mix(c, vec3(5.2,3.,.9), smoothstep(.62, 1.1, hot)); c = mix(c, vec3(c.r * .95, c.g * .2, c.g * .24 + c.r * .05), uFoe); gl_FragColor = vec4(c * body * .34 * uK, 1.); }` }), 6);
  return {
    show(at, yaw, size, t, k = 1, foe = false) {
      m.material.uniforms.uFoe.value = foe ? 1 : 0;
      m.visible = k > 0.01; m.position.copy(at); m.rotation.y = yaw; m.scale.setScalar(size); m.material.uniforms.uTime.value = t; m.material.uniforms.uK.value = k;
      if (!m.visible) return;
      const beat = Math.sin(t * 8), c = Math.cos(yaw), s = Math.sin(yaw);
      for (let i = 0; i < 4; i++) { const a = (Math.random() * 2 - 1) * 2.5, b = 0.5 + 0.9 * Math.random(), y = (a / 2.5) ** 2 * (1.05 * beat + 0.55); dust.add(at.x + (a * c + b * s) * size, at.y + y * size, at.z + (-a * s + b * c) * size, (Math.random() - 0.5) * 0.8, -0.4 + Math.random(), (Math.random() - 0.5) * 0.8, foe ? (Math.random() > 0.7 ? [7, 2, 1.8] : [4.2, 0.35, 0.4]) : Math.random() > 0.7 ? [9, 5.5, 2] : [6, 1.8, 0.3], 0.04 + 0.07 * Math.random(), 0.3 + 0.6 * Math.random(), 0.8, 1.4); }
    },
    hide() { m.visible = false; },
  };
}

/** Stones out of the sky, glowing in their cracks. */
export function buildStars(scene) {
  const MOST = 8, g = new THREE.IcosahedronGeometry(1, 5), p = g.attributes.position, v = new THREE.Vector3();
  const lump = (a) => { let s = 0; for (const [f, k] of [[1.7, 0.2], [3.9, 0.1], [8.3, 0.045]]) s += k * Math.sin(a.x * f + 1.3) * Math.sin(a.y * f + 4.1) * Math.sin(a.z * f + 2.2) * 2; return 1 + s; };
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); v.multiplyScalar(lump(v)); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  const m = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 } }, vertexShader: "varying vec3 vP, vN; void main(){ vP = position; vN = normalize(mat3(instanceMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.); }",
    fragmentShader: `uniform float uTime; varying vec3 vP, vN; ${NOISE} void main(){ float n = fb(vP.xy * 2.1 + vP.z * 1.7); float crack = smoothstep(.09, .0, abs(n - .5)) + .5 * smoothstep(.06, 0., abs(fb(vP.zx * 4.3 + 3.) - .5)); float under = smoothstep(.35, -.9, vN.y); vec3 c = vec3(.05,.035,.03) * (.5 + n); c += vec3(7.,1.7,.22) * crack * (.6 + .4 * sin(uTime * 9. + n * 20.)) + vec3(5.,1.5,.25) * under * (.35 + .8 * n); gl_FragColor = vec4(c, 1.); }` }), MOST);
  m.frustumCulled = false; m.castShadow = true; scene.add(m);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), O = new THREE.Vector3();
  return { draw(list, t) { m.material.uniforms.uTime.value = t; for (let i = 0; i < MOST; i++) { const q = list[i]; m.setMatrixAt(i, q ? M.compose(q.at, Q.setFromEuler(E.set(t * 3 + i, t * 2, i)), S.setScalar(q.size)) : M.compose(O.set(0, -60, 0), Q.identity(), S.setScalar(0))); } m.instanceMatrix.needsUpdate = true; } };
}

/** A bell as high as a house, of light, that swings and rings. */
export function buildBell(scene) {
  const out = [[0, 2.5], [0.28, 2.48], [0.52, 2.36], [0.7, 2.1], [0.78, 1.7], [0.84, 1.2], [0.95, 0.75], [1.14, 0.35], [1.42, 0.08], [1.5, 0], [1.4, -0.04]].map(([x, y]) => new THREE.Vector2(x, y));
  const m = put(scene, new THREE.LatheGeometry(new THREE.SplineCurve(out).getPoints(60), 72).translate(0, -2.5, 0), quad({ uniforms: { uTime: { value: 0 }, uK: { value: 0 }, uHit: { value: 0 } },
    vertexShader: "varying vec3 vN, vV, vP; varying vec2 vU; uniform float uTime, uHit; void main(){ vU = uv; vP = position; vec3 p = position * (1. + uHit * .02 * sin(uTime * 90. + uv.y * 20.)); vec4 v = modelViewMatrix * vec4(p, 1.); vN = normalMatrix * normal; vV = -v.xyz; gl_Position = projectionMatrix * v; }",
    fragmentShader: `varying vec3 vN, vV, vP; varying vec2 vU; uniform float uTime, uK, uHit; ${NOISE} void main(){ float f = pow(1. - abs(dot(normalize(vN), normalize(vV))), 1.8); float y = -vP.y / 2.5; float band = smoothstep(.012, 0., abs(y - .3)) + smoothstep(.012, 0., abs(y - .36)) + smoothstep(.014, 0., abs(y - .78)) + smoothstep(.014, 0., abs(y - .85)); float a = atan(vP.z, vP.x) * 9.; vec2 cell = vec2(a * .8, 0.); float id = floor(cell.x); vec2 q = vec2(fract(cell.x) - .5, (y - .43) / .055); float g1 = h21(vec2(id, 1.)), g2 = h21(vec2(id, 2.)), g3 = h21(vec2(id, 5.));
      float line = min(abs(q.x), min(length(vec2(q.x - clamp(q.x, -.3, .3), q.y * .5 - (g1 - .5) * .7)), abs(q.x * (g2 > .5 ? 1. : -1.) * 1.2 - q.y * .5 + (g3 - .5) * .4))); float sign = smoothstep(.075, .03, line) * step(abs(q.y), 1.) * step(abs(q.x), .34);
      float run = .5 + .8 * fb(vec2(a * .5, y * 4. - uTime * .9));
      vec3 c = vec3(.9,.52,.16) * (.06 + f * 1.25) * run + vec3(1.9,1.2,.42) * (band * .5 + sign * .55) ; gl_FragColor = vec4(c * (1. + uHit * 1.3) * uK, 1.); }` }), 6);
  const M = m.material.uniforms;
  return { show(at, size, swing, t, k, hit) { m.visible = k > 0.01; m.position.copy(at); m.scale.setScalar(size); m.rotation.set(0, 0, swing); M.uTime.value = t; M.uK.value = k; M.uHit.value = hit; }, hide() { m.visible = false; } };
}

/** Rings of light over the ground, each with its own colour, reach and signs. */
export function buildRings(scene, height) {
  const MOST = 8, all = Array.from({ length: MOST }, () => { const m = put(scene, new THREE.PlaneGeometry(2, 2, 1, 1).rotateX(-Math.PI / 2), quad({ depthTest: true, uniforms: { uK: { value: 0 }, uC: { value: new THREE.Vector3() }, uW: { value: 0.1 }, uA: { value: 0 }, uSign: { value: 0 }, uTime: { value: 0 } }, vertexShader: PLAIN,
    fragmentShader: `varying vec2 vU; uniform float uK, uW, uA, uSign, uTime; uniform vec3 uC; ${NOISE} void main(){ vec2 p = vU * 2. - 1.; float r = length(p); if (r > 1.) discard; float a = atan(p.y, p.x); float edge = smoothstep(uW, 0., uK - r) * step(r, uK) + smoothstep(.02, 0., abs(r - uK)); float n = fb(vec2(a * 6., r * 5. - uTime * 2.)); float c = edge * edge * (.35 + .9 * n);
      if (uSign > .5) { float px = fwidth(r) * 1.4; float q = smoothstep(max(.01,px), 0., abs(r - .93)) + smoothstep(max(.007,px), 0., abs(r - .86)) + .8 * smoothstep(max(.007,px), 0., abs(r - .52)); float t = a + uTime * .4; float g = step(.45, h21(floor(vec2(t * 11., 3.)) )) * step(.875, r) * step(r, .915) * step(.25, fract(t * 11.)); float s = abs(fract(t / 6.28318 * 8.) - .5) * 6.28318 / 8. * r; g += smoothstep(max(.008,px), 0., s) * step(.52, r) * step(r, .86) * .6; c = (q + g) * uK + .06 * uK; }
      gl_FragColor = vec4(uC * c * uA * smoothstep(1., .97, r), 1.); }` }), 3); return { m, t: 1, seconds: 0 }; });
  let next = 0;
  return {
    /** A wave running outwards. */
    wave(x, z, reach, colour, seconds = 0.7, wide = 0.35) { const q = all[next]; next = (next + 1) % MOST; Object.assign(q, { t: 0, seconds, sign: false }); q.m.position.set(x, height(x, z) + 0.12, z); q.m.scale.setScalar(reach); q.m.material.uniforms.uC.value.set(...colour); q.m.material.uniforms.uW.value = wide; q.m.material.uniforms.uSign.value = 0; q.m.visible = true; },
    /** A drawn circle that stands under the one who casts. */
    sign(x, z, reach, colour, seconds) { const q = all[next]; next = (next + 1) % MOST; Object.assign(q, { t: 0, seconds, sign: true }); q.m.position.set(x, height(x, z) + 0.1, z); q.m.scale.setScalar(reach); q.m.material.uniforms.uC.value.set(...colour); q.m.material.uniforms.uSign.value = 1; q.m.visible = true; return q; },
    update(dt, t) { for (const q of all) { if (!q.m.visible) continue; q.t += dt; const k = q.t / q.seconds, u = q.m.material.uniforms; u.uTime.value = t; u.uK.value = q.sign ? Math.min(1, k * 5) : 1 - (1 - k) ** 2; u.uA.value = q.sign ? Math.min(1, (1 - k) * 4) : (1 - k); if (k >= 1) q.m.visible = false; } },
  };
}
