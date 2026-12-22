// What moves over the battlefield besides the war: birds in loose flocks by day, fireflies in the grass at night.
// Only the picture, a draw each.
import * as THREE from "three";

const BIRDS = 26;
const FLIES = 260;

function birds(scene, [x0, y0, x1, y1], look) {
  // two wings and a body: the wings beat in the shader, each bird in its own time
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute([0.22, 0, 0, -0.2, 0, 0.05, -0.12, 0, -0.62, 0.22, 0, 0, -0.12, 0, 0.62, -0.2, 0, -0.05, 0.3, 0, 0, -0.34, 0, 0.05, -0.34, 0, -0.05], 3));
  const seeds = new Float32Array(BIRDS * 4);
  for (let i = 0; i < BIRDS; i++) {
    const flock = i % 3;
    seeds.set([flock, (Math.floor(i / 3) % 5) * 1.5 + Math.random(), (i / 3 - 4) * 0.9 + Math.random(), Math.random() * 6.28], i * 4);
  }
  geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
  geo.instanceCount = BIRDS;
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: { value: 0 }, uMid: { value: new THREE.Vector3((x0 + x1) / 2, 0, -(y0 + y1) / 2) }, uInk: { value: new THREE.Color(look.ink) } }, fog: true,
    vertexShader: `#include <fog_pars_vertex>
      attribute vec4 aSeed; uniform float uTime; uniform vec3 uMid;
      vec3 way(float t, float f) { float r = 24.0 + f * 9.0; return uMid + vec3(cos(t) * r * 1.5, 11.0 + f * 2.5 + sin(t * 2.3) * 1.6, sin(t) * r); }
      void main() {
        float t = uTime * (0.10 - aSeed.x * 0.018) + aSeed.x * 2.2 - aSeed.y * 0.022;
        vec3 at = way(t, aSeed.x); vec3 to = normalize(way(t + 0.02, aSeed.x) - at);
        vec3 side = normalize(cross(to, vec3(0.0, 1.0, 0.0)));
        at += side * aSeed.z + vec3(0.0, sin(uTime * 0.9 + aSeed.w) * 0.3, 0.0);
        float glide = smoothstep(-0.2, 0.5, sin(uTime * 0.5 + aSeed.w));
        float beat = sin(uTime * 9.0 + aSeed.w) * glide + 0.25 * (1.0 - glide);
        vec3 p = at + (to * position.x + side * position.z + vec3(0.0, abs(position.z) * beat * 0.75, 0.0)) * 0.8;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: "#include <fog_pars_fragment>\nuniform vec3 uInk; void main() { gl_FragColor = vec4(uInk, 1.0);\n#include <fog_fragment>\n}",
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = "birds";
  scene.add(mesh);
  return mat.uniforms.uTime;
}

function fireflies(scene, [x0, y0, x1, y1], groundAt, ok) {
  const pos = [];
  for (let i = 0; i < FLIES * 6 && pos.length < FLIES * 3; i++) {
    const [x, y] = [x0 + Math.random() * (x1 - x0), y0 + Math.random() * (y1 - y0)];
    if (ok(x, y)) pos.push(x, groundAt(x, y) + 0.4 + Math.random() * 1.4, -y);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uOn: { value: 0 } },
    vertexShader: `uniform float uTime; varying float vOn;
      void main() { float k = fract(position.x * 7.13 + position.z * 3.71); vec3 p = position + 0.6 * vec3(sin(uTime * (0.4 + k) + k * 40.0), 0.5 * sin(uTime * 0.7 + k * 17.0), cos(uTime * (0.3 + k) + k * 23.0));
        vOn = pow(max(0.0, sin(uTime * (0.8 + k) + k * 60.0)), 3.0); vec4 c = modelViewMatrix * vec4(p, 1.0); gl_PointSize = 150.0 / -c.z; gl_Position = projectionMatrix * c; }`,
    fragmentShader: "uniform float uOn; varying float vOn; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.6, 2.2, 0.5) * vOn * uOn * pow(max(0.0, 1.0 - r), 2.0), 1.0); }",
  });
  const flies = new THREE.Points(geo, mat);
  flies.frustumCulled = false;
  flies.name = "fireflies";
  scene.add(flies);
  return mat.uniforms;
}

/** theme: map.theme. Returns {update(dt, lamps)}: lamps is how dark it is, 0 to 1 (mood.js). */
export function makeWildlife(scene, { slab, theme = "field", groundAt, road, water }) {
  const ink = { snow: 0x1c2026, coast: 0xe8ecef, desert: 0x2a1d16, city: 0x202226 }[theme] ?? 0x23241f;
  const sky = birds(scene, slab, { ink });
  const grass = theme === "field" || theme === "coast" ? fireflies(scene, slab, groundAt, (x, y) => road(x, y) > 3 && water(x, y) > 3) : null;
  return {
    update(dt, lamps) {
      sky.value += dt;
      if (!grass) return;
      grass.uTime.value += dt;
      grass.uOn.value = Math.max(0, (lamps - 0.6) / 0.4);
    },
  };
}
