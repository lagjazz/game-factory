// A canal through a chapter (level.water): the surface with the far bank mirrored in it, rings where a body goes in,
// lanterns drifting, boats that rock, mist lying on it. The mirror draws only layer FAR (the far bank's props and the
// boats), not the street and the fighters again.
import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const FAR = 1; // the layer of what the water mirrors
const RINGS = 6;
const DROPS = 260;
const GRAVITY = 11;

const SURFACE = {
  name: "canal",
  uniforms: {
    color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uTime: { value: 0 }, uFog: { value: new THREE.Color() }, uDense: { value: 0 },
    uSun: { value: new THREE.Vector3() }, uWarm: { value: new THREE.Color() }, uRings: { value: Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, 99, 0)) },
  },
  vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
    void main() { vUv = textureMatrix * vec4(position, 1.0); vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
  fragmentShader: `uniform vec3 color; uniform sampler2D tDiffuse; uniform float uTime; uniform vec3 uFog; uniform float uDense; uniform vec3 uSun; uniform vec3 uWarm;
    uniform vec4 uRings[${RINGS}]; varying vec4 vUv; varying vec3 vW;
    // slope of the surface: a few crossing waves drifting along the canal, and the rings of whatever fell in
    vec2 slope(vec2 p) {
      vec2 s = vec2(0.0);
      vec2 q = p + 0.35 * vec2(sin(p.y * 1.3 + uTime * 0.21), sin(p.x * 0.7 - uTime * 0.17));
      float calm = 0.45 + 0.55 * sin(p.x * 0.23 + 1.3 * sin(p.y * 0.31) + uTime * 0.05); // flat reaches between the ruffled ones
      s += vec2(0.25, 1.0) * cos(dot(q, vec2(1.9, 7.0)) + uTime * 1.5) * 0.30;
      s += vec2(-0.3, 1.0) * cos(dot(q, vec2(-3.1, 11.0)) + uTime * 2.1 + 1.6 * sin(q.x * 1.7)) * 0.26;
      s += vec2(0.5, 0.9) * cos(dot(q, vec2(6.3, 15.0)) + uTime * 2.9 + 1.4 * sin(q.x * 2.9 + q.y)) * 0.20;
      s += vec2(-0.7, 0.8) * cos(dot(q, vec2(-10.0, 21.0)) - uTime * 3.6 + 2.0 * sin(q.y * 2.7)) * 0.13;
      s *= 0.35 + 0.65 * max(calm, 0.0);
      for (int i = 0; i < ${RINGS}; i++) {
        vec4 r = uRings[i];
        if (r.z > 4.0) continue;
        vec2 d = p - r.xy; float l = length(d) + 1e-4; float front = r.z * 1.9;
        float w = exp(-pow((l - front) * 1.6, 2.0)) + 0.5 * exp(-pow((l - front * 0.6) * 2.2, 2.0));
        s += d / l * sin((l - front) * 9.0) * w * r.w * 4.0 * exp(-r.z * 0.9);
      }
      return s;
    }
    void main() {
      vec2 s = slope(vW.xz);
      vec3 eye = cameraPosition - vW; float far = length(eye); eye /= far;
      vec3 n = normalize(vec3(-s.x * 0.10, 1.0, -s.y * 0.10));
      vec2 uv = vUv.xy / vUv.w + s * vec2(0.005, 0.016);
      vec3 mirror = min(texture2D(tDiffuse, uv).rgb, vec3(4.0));
      float fres = 0.20 + 0.62 * pow(1.0 - max(dot(eye, n), 0.0), 3.0);
      vec3 c = mix(color * (0.8 + 0.12 * s.y), mirror * vec3(0.93, 0.99, 0.95), fres);
      c += uWarm * pow(max(dot(reflect(-eye, n), uSun), 0.0), 220.0) * 3.0;
      float mist = 1.0 - exp(-uDense * uDense * far * far);
      gl_FragColor = vec4(mix(c, uFog, mist), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

const hash = (n) => ((Math.sin(n * 127.1) * 43758.5453) % 1 + 1) % 1;

/** One flat piece over all the water, lying in its own xy plane (the Reflector's way). */
function surfaceOf(water) {
  const flat = water.map(({ rect: [x0, y0, x1, y1] }) => new THREE.PlaneGeometry(x1 - x0, y1 - y0).translate((x0 + x1) / 2, (y0 + y1) / 2, 0));
  return flat.length === 1 ? flat[0] : mergeGeometries(flat);
}

/** River lanterns: paper barrels with a wooden foot, a flame's glow inside, drifting down the canal and round again. */
function lanternsOf(scene, spec, z) {
  const [x0, x1] = spec.x;
  const [y0, y1] = spec.y;
  const n = spec.n ?? 14;
  const paper = new THREE.LatheGeometry([[0.10, 0.03], [0.17, 0.10], [0.185, 0.22], [0.165, 0.34], [0.10, 0.41]].map(([r, h]) => new THREE.Vector2(r, h)), 10);
  const wood = mergeGeometries([new THREE.CylinderGeometry(0.2, 0.17, 0.05, 10).translate(0, 0.01, 0), new THREE.CylinderGeometry(0.105, 0.105, 0.03, 10).translate(0, 0.42, 0)]);
  const lit = new THREE.InstancedMesh(paper, new THREE.MeshStandardMaterial({ color: 0xf4dcb0, emissive: 0xff9a3c, emissiveIntensity: 1.5, roughness: 0.9, side: THREE.DoubleSide }), n);
  const foot = new THREE.InstancedMesh(wood, new THREE.MeshStandardMaterial({ color: 0x4a3120, roughness: 0.8 }), n);
  const all = Array.from({ length: n }, (_, i) => ({ x: x0 + ((x1 - x0) * (i + hash(i) * 0.8)) / n, y: y0 + (y1 - y0) * hash(i + 40), v: 0.12 + 0.12 * hash(i + 9), k: hash(i + 70) * 6.3, s: 0.85 + 0.4 * hash(i + 23) }));
  for (const m of [lit, foot]) {
    m.frustumCulled = false;
    m.layers.enable(FAR);
    scene.add(m);
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  return (dt, t) => {
    all.forEach((l, i) => {
      l.x += l.v * dt;
      if (l.x > x1) l.x = x0;
      e.set(Math.sin(t * 1.3 + l.k) * 0.07, t * 0.12 + l.k, Math.sin(t * 1.1 + l.k * 2) * 0.07);
      m.compose(new THREE.Vector3(l.x, z + Math.sin(t * 1.5 + l.k) * 0.02, -l.y), q.setFromEuler(e), new THREE.Vector3(l.s, l.s, l.s));
      lit.setMatrixAt(i, m);
      foot.setMatrixAt(i, m);
    });
    lit.instanceMatrix.needsUpdate = foot.instanceMatrix.needsUpdate = true;
  };
}

/** Water thrown up where a body goes in: a crown of drops, one instanced mesh. */
function dropsOf(scene) {
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.045, 1), new THREE.MeshStandardMaterial({ color: 0xdfeee8, roughness: 0.15, transparent: true, opacity: 0.8 }), DROPS);
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const live = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  return {
    burst(at, k) {
      for (let i = 0; i < 130 * k && live.length < DROPS; i++) {
        const a = Math.random() * 6.2832;
        const out = 0.5 + Math.random() * 1.9;
        const inner = i % 3 === 0;
        live.push({ p: at.clone(), v: new THREE.Vector3(Math.cos(a) * out * (inner ? 0.35 : 1), (inner ? 5.2 : 2.4) + Math.random() * 2.4, Math.sin(a) * out * (inner ? 0.35 : 1)), s: 0.4 + Math.random() * 1.5, y: at.y });
      }
    },
    update(dt) {
      for (let i = live.length - 1; i >= 0; i--) {
        const d = live[i];
        d.v.y -= GRAVITY * dt;
        d.p.addScaledVector(d.v, dt);
        if (d.p.y < d.y - 0.05) live.splice(i, 1);
      }
      mesh.count = live.length;
      live.forEach((d, i) => mesh.setMatrixAt(i, m.compose(d.p, q, new THREE.Vector3(d.s, d.s * (1 + Math.min(2, Math.abs(d.v.y) * 0.3)), d.s))));
      if (live.length) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Morning mist lying on the water: long soft sheets sliding past each other, one instanced mesh facing south. */
function mistOf(scene, water, look) {
  const rows = water.flatMap(({ rect: [x0, y0, x1, y1], z }, k) => {
    if (x1 - x0 < 20) return [];
    return Array.from({ length: Math.ceil((x1 - x0) / 7) }, (_, i) => ({ x: x0 + i * 7, y: y0 + (y1 - y0) * (0.35 + 0.6 * hash(i + k * 9)), z, w: 13 + 9 * hash(i + 5), h: 1.3 + 1.2 * hash(i + 77), k: hash(i + 31) * 6.3 }));
  });
  if (!rows.length) return { color: new THREE.Color(), move: () => {} };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uColor: { value: new THREE.Color(look.fog) }, uTime: { value: 0 } },
    vertexShader: "varying vec2 vUv; varying float vI; void main() { vUv = uv; vI = float(gl_InstanceID); gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }",
    fragmentShader: `varying vec2 vUv; varying float vI; uniform vec3 uColor; uniform float uTime;
      void main() {
        float x = vUv.x * 9.0 + vI * 3.7 + uTime * 0.08;
        float top = 0.55 + 0.22 * sin(x) + 0.14 * sin(x * 2.3 + 1.0 + uTime * 0.05);
        float a = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(top * 0.3, top, vUv.y)) * smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x);
        gl_FragColor = vec4(uColor * 1.04, a * 0.34);
      }`,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), mat, rows.length);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const m = new THREE.Matrix4();
  return { color: mat.uniforms.uColor.value, move: (t) => {
    mat.uniforms.uTime.value = t;
    rows.forEach((r, i) => mesh.setMatrixAt(i, m.makeScale(r.w, r.h, 1).setPosition(r.x + Math.sin(t * 0.05 + r.k) * 3, r.z - 0.1, -r.y)));
    mesh.instanceMatrix.needsUpdate = true;
  } };
}

/**
 * @param {{water: {rect: number[], z: number}[], river?: {x: number[], y: number[], n?: number}}} arena
 * @param {{prop: object, parts: {mesh: THREE.InstancedMesh, i: number, m: THREE.Matrix4}[]}[]} floats props that rock on the water
 */
export function makeCanal(scene, arena, look, sunWay, floats) {
  const z = arena.water[0].z;
  const surface = new Reflector(surfaceOf(arena.water), { shader: SURFACE, color: look.water ?? 0x24352c, textureWidth: 1024, textureHeight: 576, multisample: 0, clipBias: 0.02 });
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = z;
  const u = surface.material.uniforms;
  scene.add(surface);
  const drifts = [arena.river ?? []].flat().map((r) => lanternsOf(scene, r, z));
  const drops = dropsOf(scene);
  const mist = mistOf(scene, arena.water, look);
  const seen = arena.water.reduce((b, { rect }) => Math.max(b, rect[3]), -Infinity);
  let next = 0;
  const light = (l, way) => {
    u.uFog.value.set(l.fog);
    u.uDense.value = l.dense;
    u.uSun.value.copy(way).negate();
    u.uWarm.value.set(l.sun);
    u.color.value.set(l.water ?? 0x24352c);
    mist.color.set(l.fog);
  };
  const pivot = new THREE.Matrix4();
  const turn = new THREE.Matrix4();
  const rock = new THREE.Matrix4();
  light(look, sunWay);
  return {
    surface,
    light,
    /** Marks what the water mirrors: the lights, the boats and every prop beyond the far edge. Once, after all is loaded. */
    mirror(camera) {
      surface.getReflectionCamera(camera).layers.set(FAR);
      const boats = new Set(floats.flatMap((f) => f.parts.map((p) => p.mesh)));
      const at = new THREE.Sphere();
      scene.traverse((o) => {
        if (o.isLight) o.layers.enable(FAR);
        const ball = o.boundingSphere ?? (o.name.startsWith("masonry") ? o.geometry.boundingSphere : null);
        if (!ball) return;
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        at.copy(ball).applyMatrix4(o.matrixWorld);
        const big = !o.isInstancedMesh || o.geometry.boundingSphere?.radius > 1.2; // a chair's reflection nobody will miss
        if (boats.has(o) || (big && -at.center.z > seen - 1)) o.layers.enable(FAR);
      });
    },
    splash([x, y, h], k = 1) {
      u.uRings.value[next++ % RINGS].set(x, -y, 0, k);
      drops.burst(new THREE.Vector3(x, h, -y), k);
    },
    update(dt, t) {
      u.uTime.value = t;
      for (const r of u.uRings.value) r.z += dt;
      for (const d of drifts) d(dt, t);
      drops.update(dt);
      mist.move(t);
      floats.forEach(({ prop, parts }, n) => {
        const [px, py, pz = 0] = prop.at;
        pivot.makeTranslation(px, pz, -py);
        rock.makeRotationFromEuler(new THREE.Euler(Math.sin(t * 0.9 + n * 2) * 0.022, 0, Math.sin(t * 0.7 + n) * 0.012)).setPosition(0, Math.sin(t * 0.8 + n * 1.7) * 0.03, 0);
        turn.copy(pivot).multiply(rock).multiply(pivot.invert());
        for (const p of parts) {
          p.mesh.setMatrixAt(p.i, turn.clone().multiply(p.m));
          p.mesh.instanceMatrix.needsUpdate = true;
        }
      });
    },
  };
}
