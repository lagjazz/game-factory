// Spells: each one is a body, a trail, sparks, a light that moves with it, and a mark on the ground.
import * as THREE from "three";
import { rng } from "./noise.js";
import { PEOPLE, height } from "./yard.js";

const MANY = 5000;
export const STEP = 1 / 240;                                     // trails are laid by time, not by frame: the same at 30 and at 180 frames a second
const LIGHTS = 2;                                         // real lights for all spells together: the shaders stay short
const HERO = PEOPLE[0].at, FOES = [0, 1].map((k) => PEOPLE.slice(1).reduce((s, p) => s + p.at[k], 0) / (PEOPLE.length - 1));

/** One pool of glowing points: position, speed, colour above 1 so that the bloom takes it, size, life. */
function sparks(scene) {
  const at = new Float32Array(MANY * 3), col = new Float32Array(MANY * 3), look = new Float32Array(MANY * 2);
  const v = new Float32Array(MANY * 3), life = new Float32Array(MANY * 2), pull = new Float32Array(MANY * 2);
  const g = new THREE.BufferGeometry(), dyn = (a, n) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute("position", dyn(at, 3)); g.setAttribute("aCol", dyn(col, 3)); g.setAttribute("aLook", dyn(look, 2));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "attribute vec3 aCol; attribute vec2 aLook; varying vec3 vC; void main(){ vC = aCol * aLook.y; vec4 v = viewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * v; gl_PointSize = aLook.y > 0. ? aLook.x * 1900. / -v.z : 0.; }",
    fragmentShader: "varying vec3 vC; void main(){ float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; float a = pow(1. - d, 1.7); gl_FragColor = vec4(vC * a, a); }" }));
  p.frustumCulled = false; p.renderOrder = 7;
  scene.add(p);
  let n = 0;
  return {
    add(x, y, z, vx, vy, vz, colour, size, seconds, gravity = 0, drag = 1) {
      const i = n; n = (n + 1) % MANY;
      at.set([x, y, z], i * 3); v.set([vx, vy, vz], i * 3); col.set(colour, i * 3); look.set([size, 1], i * 2); life.set([seconds, seconds], i * 2); pull.set([gravity, drag], i * 2);
    },
    update(dt) {
      for (let i = 0; i < MANY; i++) {
        const l = life[i * 2]; if (l <= 0) { look[i * 2 + 1] = 0; continue; }
        life[i * 2] = l - dt;
        const k = Math.exp(-pull[i * 2 + 1] * dt), a = i * 3;
        v[a] *= k; v[a + 1] = v[a + 1] * k - pull[i * 2] * dt; v[a + 2] *= k;
        at[a] += v[a] * dt; at[a + 1] += v[a + 1] * dt; at[a + 2] += v[a + 2] * dt;
        if (at[a + 1] < 0.04 && v[a + 1] < 0) { at[a + 1] = 0.04; v[a + 1] *= -0.35; }
        const q = Math.max(0, l / life[i * 2 + 1]);
        look[i * 2 + 1] = Math.min(1, q * 1.6);
      }
      for (const k of Object.keys(g.attributes)) g.attributes[k].needsUpdate = true;
    },
  };
}

/** Smoke and cold breath: soft sheets that take the colour of the spell and thin out as they grow. */
function smoke(scene) {
  const n = 160, at = new Float32Array(n * 4), col = new Float32Array(n * 4), life = new Float32Array(n * 6);
  const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1)), dyn = (a) => new THREE.InstancedBufferAttribute(a, 4).setUsage(THREE.DynamicDrawUsage);
  g.instanceCount = n;
  g.setAttribute("aAt", dyn(at)); g.setAttribute("aCol", dyn(col));
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
    vertexShader: "attribute vec4 aAt, aCol; varying vec2 vU; varying vec4 vC; varying float vS; void main(){ vU = uv; vC = aCol; vS = float(gl_InstanceID) * 3.7; vec4 c = viewMatrix * vec4(aAt.xyz, 1.); c.xy += (uv - .5) * aAt.w; gl_Position = projectionMatrix * c; }",
    fragmentShader: `varying vec2 vU; varying vec4 vC; varying float vS; float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){ vec2 q = vU * 2. - 1.; float e = max(0., 1. - dot(q, q)); float d = .6 * n(vU * 3. + vS) + .4 * n(vU * 7. + vS); gl_FragColor = vec4(vC.rgb, vC.a * e * smoothstep(.25, .8, d)); }` }));
  m.frustumCulled = false; m.renderOrder = 4;
  scene.add(m);
  let next = 0;
  return {
    add(x, y, z, vx, vy, vz, colour, alpha, size, seconds) { const i = next; next = (next + 1) % n; at.set([x, y, z, size], i * 4); col.set([...colour, alpha], i * 4); life.set([seconds, seconds, vx, vy, vz, alpha], i * 6); },
    update(dt) {
      for (let i = 0; i < n; i++) {
        const l = life[i * 6]; if (l <= 0) { col[i * 4 + 3] = 0; at[i * 4 + 3] = 0; continue; }
        life[i * 6] = l - dt;
        const q = Math.max(0, l / life[i * 6 + 1]);
        for (let k = 0; k < 3; k++) at[i * 4 + k] += life[i * 6 + 2 + k] * dt;
        at[i * 4 + 3] += dt * 0.9;
        col[i * 4 + 3] = life[i * 6 + 5] * Math.min(1, (1 - q) * 6) * q;
      }
      g.attributes.aAt.needsUpdate = g.attributes.aCol.needsUpdate = true;
    },
  };
}

function rune(scene) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 }, uK: { value: 0 } },
    vertexShader: "varying vec2 vU; void main(){ vU = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `varying vec2 vU; uniform float uT, uK; float ring(float r, float at, float w){ return smoothstep(w, w * .35, abs(r - at)); }
      void main(){ float r = length(vU), a = atan(vU.y, vU.x) + uT * .25; float px = fwidth(r) * 1.3;
        float c = ring(r, .955, max(.016, px)) + .7 * ring(r, .6, max(.011, px)); float s = abs(fract(a / 6.28318 * 14.) - .5) * 6.28318 / 14. * r;
        c += .8 * smoothstep(max(.013, px), 0., s) * step(.68, r) * step(r, .86) ; c += .5 * smoothstep(max(.012, px), 0., abs(s - .12 * (r - .68))) * step(.72, r) * step(r, .82);
        float fill = .05 * smoothstep(1., .3, r) + .22 * smoothstep(uK, uK - .3, r) * step(r, .95) * .4; float glow = .12 * smoothstep(.2, 0., abs(r - .955));
        gl_FragColor = vec4(vec3(3.2, .32, .16) * (c + glow) + vec3(.9, .1, .04) * fill, 1.) * smoothstep(1., .985, r) * smoothstep(0., .08, uK) * smoothstep(1.12, 1., uK); }` }));
  m.renderOrder = 2; m.visible = false;
  scene.add(m);
  return m;
}

export function buildSpells(scene, marks) {
  const chance = rng(77), dust = sparks(scene), haze = smoke(scene), circle = rune(scene), going = [];
  const lamps = Array.from({ length: LIGHTS }, () => { const l = new THREE.PointLight(0xffffff, 0, 0, 1.6); scene.add(l); return { l, left: 0, all: 1, power: 0 }; });
  const shine = (x, y, z, colour, power, seconds) => { const q = lamps.reduce((a, b) => (a.left * a.power < b.left * b.power ? a : b)); q.l.position.set(x, y, z); q.l.color.setRGB(...colour); Object.assign(q, { left: seconds, all: seconds, power }); return q; };
  const around = (s) => (chance() - 0.5) * 2 * s;
  const run = (seconds, each, end) => going.push({ t: 0, seconds, each, end });
  const way = (a, b) => { const d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...d); return [d[0] / l, d[1] / l, l]; };

  function blast(x, z, big = 1) {
    const y = height(x, z);
    shine(x, y + 0.9, z, [1, 0.45, 0.13], 130 * big, 0.75);
    marks.stamp([x, z], 1.5 * big, [1, 0, 0, 0.9]);
    for (let i = 0; i < 90 * big; i++) { const a = chance() * 6.28, s = 2 + 6 * chance(), hot = chance(); dust.add(x + around(0.2), y + 0.3, z + around(0.2), Math.cos(a) * s, 1.5 + 5.5 * chance(), Math.sin(a) * s, hot > 0.7 ? [9, 6, 2.6] : [6, 1.9, 0.3], 0.035 + 0.05 * chance(), 0.5 + 1.2 * chance(), 9, 1.6); }
    for (let i = 0; i < 26 * big; i++) dust.add(x + around(0.45), y + 0.2 + chance() * 0.8, z + around(0.45), around(1.2), 1 + 2.2 * chance(), around(1.2), [2.6, 0.75, 0.1], 0.32 + 0.4 * chance(), 0.25 + 0.4 * chance(), -1, 2.2);
    for (let i = 0; i < 7; i++) haze.add(x + around(0.6), y + 0.6 + chance(), z + around(0.6), around(0.4), 0.5 + 0.5 * chance(), around(0.4), [0.075, 0.05, 0.036], 0.5, 1.2 + chance(), 1.6 + 1.3 * chance());
  }
  const F = [1, 0.48, 0.16], I = [0.35, 0.65, 1], V = [0.45, 1, 0.16];
  /** What one flying thing leaves behind in one STEP at a place (metres, y = height above ground). */
  const trail = {
    fire(x, y, z, ux, uz) {
      for (let n = 0; n < 3; n++) dust.add(x + around(0.07), y + around(0.07), z + around(0.07), -ux * 1.5 + around(0.6), 0.4 + around(0.5), -uz * 1.5 + around(0.6), [6, 2.2, 0.4], 0.05 + 0.08 * chance(), 0.16 + 0.26 * chance(), -0.6, 2);
      dust.add(x, y, z, 0, 0, 0, [10, 6.5, 2.4], 0.32, 0.05);
    },
    venom(x, y, z, ux, uz) {
      marks.stamp([x, z], 0.6 + 0.35 * chance(), [0, 0, 0.9, 0]);
      for (let n = 0; n < 8; n++) { const b = n * 0.09; dust.add(x - ux * b, y + around(0.05), z - uz * b, around(0.5), around(0.5), around(0.5), [1.3, 4.2, 0.55], 0.2 - 0.016 * n, 0.1 + 0.3 * chance(), 0.4, 1); }
      if (chance() < 0.4) haze.add(x, y - 0.3, z, around(0.3), 0.12, around(0.3), [0.05, 0.1, 0.016], 0.24, 1.3 + chance(), 2 + 1.4 * chance());
    },
    soul(x, y, z) {
      dust.add(x, y, z, 0, 0, 0, [2.4, 4.4, 8], 0.4, 0.05);
      if (chance() < 0.6) dust.add(x + around(0.1), y + around(0.1), z + around(0.1), around(0.3), 0.3 + around(0.3), around(0.3), [0.7, 1.5, 3.6], 0.08 + 0.1 * chance(), 0.35 + 0.4 * chance(), -0.4, 1.5);
    },
    spit(x, y, z) {
      dust.add(x, y - 0.1, z, 0, 0, 0, [1.8, 5, 0.6], 0.42, 0.05);
      dust.add(x + around(0.12), y + around(0.12), z + around(0.12), around(0.5), -0.4, around(0.5), [1, 3.4, 0.4], 0.07 + 0.07 * chance(), 0.4, 5, 1);
    },
    crack(x, y, z) {
      marks.stamp([x, z], 0.55, [1, 0, 0, 0.8]);
      for (let n = 0; n < 2; n++) dust.add(x + around(0.3), 0.1 + y * 0, z + around(0.3), around(1), 2 + 3 * chance(), around(1), [6, 1.7, 0.3], 0.04 + 0.05 * chance(), 0.35 + 0.4 * chance(), 8, 1.2);
    },
  };
  const parts = {
    dust, haze, shine, blast, marks, trail, around, chance, colours: { fire: F, ice: I, venom: V },
    /** One front line of the cold, far metres out from [x, z] along [dx, dz]. */
    frost(x0, z0, dx, dz, far) {
      const wide = 0.35 + far * 0.34;
      for (let n = 0; n < 3; n++) {
        const s = around(wide), x = x0 + dx * far - dz * s, z = z0 + dz * far + dx * s, y = height(x, z);
        marks.stamp([x, z], 0.5 + 0.6 * chance(), [0, 0.95, 0, 0]);
        for (let q = 0; q < 4; q++) dust.add(x + around(0.3), y + 0.15, z + around(0.3), dx * 3 + around(1.4), 1 + 2.6 * chance(), dz * 3 + around(1.4), [1.3, 2.4, 4.6], 0.03 + 0.05 * chance(), 0.4 + 0.6 * chance(), 6, 1.4);
        if (n < 1) haze.add(x, y + 0.45, z, dx * 1.4, 0.15, dz * 1.4, [0.12, 0.17, 0.25], 0.26, 1 + chance(), 1.3 + chance());
      }
    },
    /** Earth thrown up where something heavy lands or comes out of the ground. */
    earth(x, z, big = 1) {
      const y = height(x, z);
      marks.stamp([x, z], 0.9 * big, [0, 0, 0, 0.7]);
      for (let i = 0; i < 26 * big; i++) { const a = chance() * 6.28, s = (0.6 + 2.2 * chance()) * big; dust.add(x + around(0.3), y + 0.1, z + around(0.3), Math.cos(a) * s, 1.5 + 2.6 * chance(), Math.sin(a) * s, [0.34, 0.25, 0.16], 0.06 + 0.07 * chance(), 0.5 + 0.5 * chance(), 9, 1); }
      for (let i = 0; i < 5 * big; i++) haze.add(x + around(0.5 * big), y + 0.35, z + around(0.5 * big), around(0.7), 0.35, around(0.7), [0.085, 0.068, 0.05], 0.4, 1 + chance() * big, 1.1 + chance());
    },
    /** A ring of light and sparks thrown outwards. */
    ring(x, z, r, colour, glow) {
      const y = height(x, z) + 0.7;
      shine(x, y + 0.4, z, glow, 30, 0.4);
      for (let i = 0; i < 110; i++) { const a = (i / 110) * 6.283 + around(0.03), s = r * (2.6 + 0.8 * chance()); dust.add(x + Math.cos(a) * 0.9, y + around(0.25), z + Math.sin(a) * 0.9, Math.cos(a) * s - Math.sin(a) * s * 0.9, around(0.5), Math.sin(a) * s + Math.cos(a) * s * 0.9, colour, 0.05 + 0.06 * chance(), 0.28 + 0.2 * chance(), 0.5, 3.4); }
    },
    lights: lamps, circle, chanceOf: chance,
  };
  const casts = {
    1() {                                                 // five fire bolts in a fan
      const [dx, dz, l] = way(HERO, FOES);
      for (let i = -2; i <= 2; i++) {
        const a = i * 0.17, ux = dx * Math.cos(a) - dz * Math.sin(a), uz = dx * Math.sin(a) + dz * Math.cos(a), lamp = i % 2 ? null : shine(...[HERO[0], 1.2, HERO[1]], [1, 0.5, 0.17], 34, 0.62);
        run(0.55, (k) => {
          const x = HERO[0] + ux * (0.6 + l * k), z = HERO[1] + uz * (0.6 + l * k), y = height(x, z) + 1.1;
          if (lamp) { lamp.l.position.set(x, y, z); lamp.left = 0.3; }
          for (let n = 0; n < 5; n++) dust.add(x + around(0.07), y + around(0.07), z + around(0.07), -ux * 1.5 + around(0.6), 0.4 + around(0.5), -uz * 1.5 + around(0.6), [6, 2.2, 0.4], 0.06 + 0.12 * chance(), 0.2 + 0.4 * chance(), -0.6, 2);
          dust.add(x, y, z, 0, 0, 0, [10, 6.5, 2.4], 0.34, 0.05);
        }, () => blast(HERO[0] + ux * (0.6 + l), HERO[1] + uz * (0.6 + l), i % 2 ? 0.6 : 0.9));
      }
    },
    2() {                                                 // a cone of frost that runs over the ground
      const [dx, dz, l] = way(HERO, FOES), lamp = shine(HERO[0], 1, HERO[1], [0.35, 0.65, 1], 34, 1.5);
      run(0.6, (k) => {
        const far = 0.8 + l * 1.15 * k, wide = 0.35 + far * 0.32;
        for (let n = 0; n < 4; n++) {
          const s = around(wide), x = HERO[0] + dx * far - dz * s, z = HERO[1] + dz * far + dx * s, y = height(x, z);
          marks.stamp([x, z], 0.55 + 0.7 * chance(), [0, 0.95, 0, 0]);
          for (let q = 0; q < 5; q++) dust.add(x + around(0.3), y + 0.15, z + around(0.3), dx * 3 + around(1.4), 1 + 2.6 * chance(), dz * 3 + around(1.4), [1.3, 2.4, 4.6], 0.03 + 0.05 * chance(), 0.4 + 0.7 * chance(), 6, 1.4);
          if (n < 2) haze.add(x, y + 0.45, z, dx * 1.4, 0.15, dz * 1.4, [0.12, 0.17, 0.25], 0.26, 1.0 + chance(), 1.3 + chance());
        }
        lamp.l.position.set(HERO[0] + dx * far, 1.1, HERO[1] + dz * far); lamp.left = 1.1;
      });
    },
    3() {                                                 // a poison spear and the cloud it leaves
      const [dx, dz, l] = way(HERO, FOES), lamp = shine(HERO[0], 1, HERO[1], [0.45, 1, 0.16], 46, 2.2);
      run(0.5, (k) => {
        const x = HERO[0] + dx * (0.6 + 1.5 * l * k), z = HERO[1] + dz * (0.6 + 1.5 * l * k), y = height(x, z) + 1;
        marks.stamp([x, z], 0.65 + 0.4 * chance(), [0, 0, 0.9, 0]);
        lamp.l.position.set(x, y, z); lamp.left = 1.8;
        for (let n = 0; n < 9; n++) { const b = n * 0.09; dust.add(x - dx * b, y + around(0.05), z - dz * b, around(0.5), around(0.5), around(0.5), [1.3, 4.2, 0.55], 0.2 - 0.016 * n, 0.1 + 0.3 * chance(), 0.4, 1); }
        haze.add(x, y - 0.3, z, around(0.3), 0.12, around(0.3), [0.05, 0.1, 0.016], 0.2, 1.3 + chance(), 2 + 1.4 * chance());
      });
    },
    4() {                                                 // a warning on the ground, then the blow
      circle.visible = true;
      circle.position.set(FOES[0], height(...FOES) + 0.1, FOES[1]); circle.scale.setScalar(3.2);
      run(1.7, (k, t) => { circle.material.uniforms.uK.value = k * 1.02; circle.material.uniforms.uT.value = t; }, () => { circle.visible = false; for (let i = 0; i < 4; i++) blast(FOES[0] + around(1.8), FOES[1] + around(1.8), 1); });
    },
  };
  return {
    ...parts,
    cast: (n) => casts[n]?.(),
    update(dt) {
      for (const g of [...going]) { for (g.due = (g.due ?? 0) + dt; g.due >= STEP && g.t < g.seconds; g.due -= STEP) { g.t += STEP; g.each(Math.min(1, g.t / g.seconds), g.t); } if (g.t >= g.seconds) { going.splice(going.indexOf(g), 1); g.end?.(); } }
      for (const q of lamps) { q.left = Math.max(0, q.left - dt); q.l.intensity = q.power * (q.left / q.all) ** 1.6; }
      dust.update(dt); haze.update(dt);
    },
  };
}
