// Ice that shoots out of the ground: six-sided spikes, cold light inside, that stand a while and burst; and blades of light.
import * as THREE from "three";
import { NOISE } from "./noise.glsl.js";

const ease = (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;     // a little too far, then back
const ICE = {
  vertexShader: "attribute float aGone; varying vec3 vN, vV, vP; varying float vG; void main(){ vG = aGone; vP = position; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); vN = normalize(mat3(instanceMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }",
  fragmentShader: `varying vec3 vN, vV, vP; varying float vG; ${NOISE}
    void main(){ if (h21(floor(gl_FragCoord.xy)) < vG) discard; vec3 n = normalize(vN); float f = pow(1. - abs(dot(n, vV)), 2.); float vein = smoothstep(.62, .75, fb(vP.xy * vec2(9., 2.2) + vP.z * 6.)); float up = clamp(vP.y, 0., 1.);
      float inner = fb(vP.xz * 7. + vP.y * 3.); vec3 c = mix(vec3(.012,.045,.13), vec3(.05,.2,.46), up * .75 + .25 * inner); c += vec3(.12,.34,.62) * vein * .7; c += vec3(.35,.75,1.35) * f * .85 + vec3(.5,.95,1.6) * smoothstep(.86, 1., up) * .7; c += vec3(1.,.55,.22) * pow(max(dot(n, normalize(vec3(.55,.45,.35))), 0.), 9.) * .3; c += vec3(.7,.9,1.2) * pow(max(dot(reflect(-vV, n), normalize(vec3(-.6,.75,.2))), 0.), 26.) * 1.5; gl_FragColor = vec4(c, 1.);
      #include <tonemapping_fragment>
    }`,
};
export function buildCrystals(scene, dust) {
  const MOST = 150, g = new THREE.CylinderGeometry(0.02, 1, 1, 6, 5).translate(0, 0.5, 0).toNonIndexed(), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > 0.6) { p.setX(i, p.getX(i) + 0.12 * (y - 0.6)); } p.setXYZ(i, p.getX(i) * (y < 0.68 ? 1.1 : 1), y, p.getZ(i) * (y < 0.68 ? 0.85 : 0.9)); }
  g.computeVertexNormals();
  const gone = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute("aGone", gone);
  const mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial(ICE), MOST), all = Array.from({ length: MOST }, () => ({ t: 9, seconds: 0 })), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), O = new THREE.Vector3();
  mesh.frustumCulled = false; mesh.castShadow = true;
  scene.add(mesh);
  let next = 0;
  function put(i, c, k) { E.set(c.lean * Math.cos(c.way), c.turn, c.lean * Math.sin(c.way)); S.set(c.wide * Math.min(1, k * 1.4), Math.max(1e-4, c.high * k), c.wide * Math.min(1, k * 1.4)); mesh.setMatrixAt(i, M.compose(O.set(c.x, c.y - 0.05, c.z), Q.setFromEuler(E), S)); }
  for (let i = 0; i < MOST; i++) put(i, { x: 0, y: -50, z: 0, lean: 0, way: 0, turn: 0, wide: 0, high: 0 }, 0);
  return {
    mesh,
    /** One spike. lean: radians away from upright, way: towards where. wait: seconds before it comes. */
    grow(x, y, z, { high = 1.4, wide = 0.16, lean = 0.3, way = 0, seconds = 1.6, wait = 0 } = {}) { all[next] = { x, y, z, high, wide, lean, way, turn: Math.random() * 6, seconds, t: -wait }; next = (next + 1) % MOST; },
    update(dt) {
      all.forEach((c, i) => {
        if (c.t > c.seconds) return;
        const was = c.t;
        c.t += dt;
        if (c.t <= 0) return;
        put(i, c, c.t < 0.2 ? Math.max(0.01, ease(c.t / 0.2)) : 1);
        gone.setX(i, Math.max(0, (c.t - c.seconds + 0.25) / 0.25));
        if (was < c.seconds - 0.25 && c.t >= c.seconds - 0.25) for (let k = 0; k < 5; k++) dust.add(c.x, c.y + c.high * Math.random(), c.z, (Math.random() - 0.5) * 4, 1 + 2 * Math.random(), (Math.random() - 0.5) * 4, [1.2, 2.3, 4.2], 0.04 + 0.05 * Math.random(), 0.5 + 0.4 * Math.random(), 9, 1);
        if (c.t >= c.seconds) put(i, { ...c, y: -50 }, 0);
      });
      mesh.instanceMatrix.needsUpdate = gone.needsUpdate = true;
    },
  };
}

/** Swords of light: circle their master, then fly where they are sent. */
export function buildBlades(scene, dust) {
  const MOST = 24, s = new THREE.Shape();
  s.moveTo(0, 1); s.lineTo(0.065, 0.86); s.lineTo(0.055, 0.02); s.lineTo(0.19, 0.02); s.lineTo(0.19, -0.03); s.lineTo(0.03, -0.03); s.lineTo(0.03, -0.24); s.lineTo(0.06, -0.3); s.lineTo(-0.06, -0.3); s.lineTo(-0.03, -0.24); s.lineTo(-0.03, -0.03); s.lineTo(-0.19, -0.03); s.lineTo(-0.19, 0.02); s.lineTo(-0.055, 0.02); s.lineTo(-0.065, 0.86);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.012, bevelSegments: 1 });
  const foe = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute("aFoe", foe);
  const mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 } },
    vertexShader: "attribute float aFoe; varying float vF; varying vec3 vN, vV, vP; void main(){ vF = aFoe; vP = position; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); vN = normalize(mat3(instanceMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `uniform float uTime; varying float vF; varying vec3 vN, vV, vP; ${NOISE} void main(){ float f = pow(1. - abs(dot(normalize(vN), vV)), 1.5); float run = .6 + .7 * fb(vec2(vP.x * 9., vP.y * 3. - uTime * 3.)); float mid = smoothstep(.035, 0., abs(vP.x)); vec3 c = (vec3(.5,.32,1.5) * .55 + vec3(1.,.8,2.6) * f + vec3(1.9,1.7,3.2) * mid * .8) * run; gl_FragColor = vec4(mix(c, c.bgg * vec3(1.15,.35,.4), vF), 1.); }` }), MOST);
  mesh.frustumCulled = false; mesh.renderOrder = 6;
  scene.add(mesh);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), NONE = new THREE.Vector3(0, 0, 0), O = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), D = new THREE.Vector3();
  let shown = 0;
  return {
    mesh,
    /** list: [{at: Vector3, way: Vector3 (where the point looks), size, trail}] : drawn this frame. */
    draw(list, t) {
      mesh.material.uniforms.uTime.value = t;
      shown = Math.min(MOST, list.length);
      for (let i = 0; i < MOST; i++) {
        const b = list[i];
        if (!b) { mesh.setMatrixAt(i, M.compose(O.set(0, -50, 0), Q.identity(), NONE)); continue; }
        mesh.setMatrixAt(i, M.compose(b.at, Q.setFromUnitVectors(UP, D.copy(b.way).normalize()), ONE.setScalar(b.size ?? 1)));
        foe.setX(i, b.foe ? 1 : 0);
        if (b.trail) dust.add(b.at.x, b.at.y, b.at.z, 0, 0, 0, b.foe ? [4.4, 0.6, 0.7] : [1.5, 0.9, 4.2], 0.13, 0.22);
      }
      mesh.instanceMatrix.needsUpdate = foe.needsUpdate = true;
      return shown;
    },
  };
}
