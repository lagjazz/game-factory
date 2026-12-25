// Lightning: a path broken again and again in the middle, with side branches, redrawn twenty times a second while it lasts.
import * as THREE from "three";

const MOST = 1600;
export function buildBolts(scene) {
  const g = new THREE.InstancedBufferGeometry(), dyn = (n) => new THREE.InstancedBufferAttribute(new Float32Array(MOST * n), n).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const A = dyn(3), B = dyn(3), C = dyn(4), L = dyn(3);          // from, to, colour + width, birth + life + strength
  g.setAttribute("aA", A); g.setAttribute("aB", B); g.setAttribute("aC", C); g.setAttribute("aL", L);
  g.instanceCount = MOST;
  const u = { uTime: { value: 0 } };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `uniform float uTime; attribute vec3 aA, aB, aL; attribute vec4 aC; varying vec2 vU; varying vec3 vC; varying float vLen;
      void main(){ float k = (uTime - aL.x) / max(aL.y, 1e-4); if (k < 0. || k > 1.) { gl_Position = vec4(2.); return; }
        vec4 a = viewMatrix * vec4(aA, 1.), b = viewMatrix * vec4(aB, 1.); vec2 d = b.xy - a.xy; float l = max(length(d), 1e-4); d /= l; float w = aC.w * 6.;
        vec4 p = mix(a, b, position.x); p.xy += vec2(-d.y, d.x) * position.y * w + d * (position.x * 2. - 1.) * w * .35; vU = vec2(position.x, position.y); vLen = w / (l + w); vC = aC.rgb * aL.z * (1. - k * k); gl_Position = projectionMatrix * p; }`,
    fragmentShader: `varying vec2 vU; varying vec3 vC; varying float vLen; void main(){ float y = min(1., abs(vU.y)); float core = smoothstep(.17, .03, y), glow = pow(1. - y, 3.) * .16; float end = smoothstep(0., .12, vU.x) * smoothstep(1., .88, vU.x) * .35 + .65; gl_FragColor = vec4((vC * glow * .55 + (vC * .5 + .55 * dot(vC, vec3(.3))) * core) * end, 1.); }` }));
  mesh.frustumCulled = false; mesh.renderOrder = 8;
  scene.add(mesh);
  let n = 0, now = 0;
  const arcs = [], P = () => new THREE.Vector3();
  function piece(a, b, colour, width, life, strength) {
    A.setXYZ(n, a.x, a.y, a.z); B.setXYZ(n, b.x, b.y, b.z); C.setXYZW(n, ...colour, width); L.setXYZ(n, now, life, strength);
    n = (n + 1) % MOST;
  }
  /** One shape of a bolt. rough: how far it strays, as a part of its length. */
  function strike(a, b, { colour = [2.2, 3.6, 7], width = 0.035, rough = 0.16, branches = 3, life = 0.07, strength = 1, fine = 5 } = {}) {
    let line = [a.clone(), b.clone()], stray = a.distanceTo(b) * rough;
    for (let k = 0; k < fine; k++) {
      const next = [line[0]];
      for (let i = 1; i < line.length; i++) next.push(P().lerpVectors(line[i - 1], line[i], 0.35 + 0.3 * Math.random()).add(P().randomDirection().multiplyScalar(stray * (0.4 + 0.6 * Math.random()))), line[i]);
      line = next; stray *= 0.52;
    }
    for (let i = 1; i < line.length; i++) { const k = i / line.length; piece(line[i - 1], line[i], colour, width * (1 - 0.35 * k), life, strength); }
    for (let q = 0; q < branches; q++) {
      const i = 1 + Math.floor(Math.random() * (line.length - 2)), from = line[i], long = a.distanceTo(b) * (0.12 + 0.22 * Math.random());
      const to = P().subVectors(b, a).normalize().add(P().randomDirection().multiplyScalar(0.9)).normalize().multiplyScalar(long).add(from);
      strike(from, to, { colour, width: width * 0.5, rough: 0.2, branches: 0, life, strength: strength * 0.6, fine: 3 });
    }
  }
  return {
    strike,
    /** A bolt that stands for a while; ends may be functions giving a place. */
    arc(a, b, seconds, how = {}) { arcs.push({ a, b, t: 0, seconds, how, due: 0 }); },
    update(dt) {
      now += dt; u.uTime.value = now;
      for (const q of arcs) {
        q.t += dt; q.due -= dt;
        if (q.due <= 0) { q.due = 0.035 + 0.03 * Math.random(); strike(typeof q.a === "function" ? q.a() : q.a, typeof q.b === "function" ? q.b() : q.b, { ...q.how, strength: (q.how.strength ?? 1) * (0.55 + 0.45 * Math.random()) * Math.min(1, 1.4 * (1 - q.t / q.seconds) + 0.15) }); }
      }
      for (let i = arcs.length - 1; i >= 0; i--) if (arcs[i].t >= arcs[i].seconds) arcs.splice(i, 1);
      A.needsUpdate = B.needsUpdate = C.needsUpdate = L.needsUpdate = true;
    },
  };
}
