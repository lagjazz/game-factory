// Blade trail, sparks, flash, dust. Pooled, additive, short.
import * as THREE from "three";
import { bladeAt } from "../core/hit.js";

const MAX_SPARKS = 400;
const TRAIL = 14;

export function makeEffects(scene) {
  // sparks: stretched quads that always face the camera
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const attr = (n) => new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPARKS * n), n);
  const a = { aPos: attr(3), aVel: attr(3), aLook: attr(4) }; // look: birth, life, size, stretch
  for (const [k, v] of Object.entries(a)) geo.setAttribute(k, v);
  geo.instanceCount = MAX_SPARKS;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 } },
    vertexShader: `uniform float uTime; attribute vec3 aPos, aVel; attribute vec4 aLook; varying vec2 vUv; varying float vAge;
      void main() {
        float t = uTime - aLook.x; vAge = t / aLook.y; vUv = position.xy;
        if (vAge > 1.0 || vAge < 0.0) { gl_Position = vec4(2.0); return; }
        vec3 g = vec3(0.0, -9.0, 0.0);
        vec3 p = aPos + aVel * t * (1.0 - 0.35 * vAge) + 0.5 * g * t * t;
        vec4 c = modelViewMatrix * vec4(p, 1.0);
        vec3 v = (modelViewMatrix * vec4(aVel + g * t, 0.0)).xyz;
        vec2 d = length(v.xy) > 0.01 ? normalize(v.xy) : vec2(1.0, 0.0);
        float s = aLook.z * (1.0 - vAge);
        c.xy += d * position.x * s * (1.0 + aLook.w) + vec2(-d.y, d.x) * position.y * s;
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: `varying vec2 vUv; varying float vAge;
      void main() {
        float r = max(0.0, 1.0 - length(vUv));
        vec3 hot = mix(vec3(6.0, 4.6, 2.4), vec3(4.0, 0.9, 0.15), vAge);
        gl_FragColor = vec4(hot * r * r, 1.0);
      }`,
  });
  const sparks = new THREE.Mesh(geo, mat);
  sparks.frustumCulled = false;
  scene.add(sparks);
  let next = 0;
  let time = 0;
  function emit(pos, vel, life, size, stretch) {
    const i = next++ % MAX_SPARKS;
    a.aPos.setXYZ(i, ...pos);
    a.aVel.setXYZ(i, ...vel);
    a.aLook.setXYZW(i, time, life, size, stretch);
    for (const v of Object.values(a)) v.needsUpdate = true;
  }
  const flash = new THREE.PointLight(0xffc070, 0, 6, 2);
  scene.add(flash);

  const trails = new Map();
  const trailMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  function trailOf(f) {
    let t = trails.get(f.id);
    if (!t) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 3), 3));
      g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 3), 3));
      const index = [];
      for (let i = 0; i < TRAIL - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      g.setIndex(index);
      const mesh = new THREE.Mesh(g, trailMat);
      mesh.frustumCulled = false;
      scene.add(mesh);
      trails.set(f.id, (t = { mesh, points: [] }));
    }
    return t;
  }

  return {
    hit([x, y, z], angle, kill) {
      const pos = [x, z, -y];
      for (let i = 0; i < (kill ? 40 : 22); i++) {
        const spread = angle + (Math.random() - 0.5) * 1.7;
        const v = 2 + Math.random() * 7;
        emit(pos, [Math.cos(spread) * v, (Math.random() - 0.15) * 5, -Math.sin(spread) * v], 0.18 + Math.random() * 0.3, 0.025 + Math.random() * 0.02, 4 + Math.random() * 4);
      }
      emit(pos, [0, 0.01, 0], 0.11, kill ? 0.65 : 0.42, 0);
      flash.position.set(...pos);
      flash.intensity = kill ? 60 : 30;
    },
    warn(f) {
      emit([f.x, f.z + f.height + 0.1, -f.y], [0, 0.3, 0], 0.4, 0.16, 0);
    },
    update(dt, sim) {
      time += dt;
      mat.uniforms.uTime.value = time;
      flash.intensity *= Math.exp(-14 * dt);
      for (const f of sim.fighters) {
        const clip = f.char.clips[f.clip];
        const cutting = f.state === "attack" && clip.window && f.t >= clip.window[0] - 0.05 && f.t <= clip.window[1] + 0.03;
        if (!cutting && !trails.has(f.id)) continue;
        const t = trailOf(f);
        if (cutting) t.points.push({ ...bladeAt(f, clip, f.t, false), life: 1 });
        for (const p of t.points) p.life -= dt * 6.5;
        t.points = t.points.filter((p) => p.life > 0).slice(-TRAIL);
        const pos = t.mesh.geometry.attributes.position;
        const col = t.mesh.geometry.attributes.color;
        const tone = f.team === "player" ? [1.1, 1.7, 2.6] : [2.6, 0.8, 0.4];
        for (let i = 0; i < TRAIL; i++) {
          const p = t.points[Math.min(i, t.points.length - 1)] ?? { base: [0, 0, -9], tip: [0, 0, -9], life: 0 };
          const k = [0.4, 0.4, 0.4].map((w, j) => p.base[j] + (p.tip[j] - p.base[j]) * w);
          pos.setXYZ(i * 2, k[0], k[2], -k[1]);
          pos.setXYZ(i * 2 + 1, p.tip[0], p.tip[2], -p.tip[1]);
          const v = p.life * p.life;
          col.setXYZ(i * 2, 0, 0, 0);
          col.setXYZ(i * 2 + 1, tone[0] * v, tone[1] * v, tone[2] * v);
        }
        pos.needsUpdate = col.needsUpdate = true;
      }
    },
    reset() {
      for (const t of trails.values()) scene.remove(t.mesh);
      trails.clear();
    },
  };
}
