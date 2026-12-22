// The country round the battlefield: the ground goes on past the slab into low hills and haze, with the roads and the
// river that cross it, and forests made of pictures of the theme's own trees. A battlefield cut out of the earth and
// hung in the dark was the first thing one saw of every level, and most of the screen was black.
import * as THREE from "three";
import { fbm } from "./land.js";

/** Ground lines from a to b: every 0.5 m where the slab is (so its edge is met exactly), wider and wider outside. */
export function lines(a, b, from, to, steps) {
  const out = [];
  const outer = (start, dir, end) => {
    const list = [];
    let [at, step] = [start, 0.6];
    while (dir > 0 ? at < end : at > end) {
      at += dir * step;
      step = Math.min(3.4, step * 1.13);
      list.push(dir > 0 ? Math.min(at, end) : Math.max(at, end));
    }
    return list;
  };
  out.push(...outer(from, -1, a).reverse());
  for (let i = 0; i <= steps; i++) out.push(from + ((to - from) * i) / steps);
  out.push(...outer(to, 1, b));
  return out;
}

/** The ground outside the slab as one geometry, in world coordinates. */
export function farGround(slab, wide, height) {
  const [x0, y0, x1, y1] = slab;
  const xs = lines(wide[0], wide[2], x0, x1, Math.round((x1 - x0) * 2));
  const ys = lines(wide[1], wide[3], y0, y1, Math.round((y1 - y0) * 2));
  const pos = new Float32Array(xs.length * ys.length * 3);
  ys.forEach((y, j) => xs.forEach((x, i) => pos.set([x, height(x, y), -y], (j * xs.length + i) * 3)));
  const index = [];
  const inside = (i, j) => xs[i] >= x0 - 1e-6 && xs[i + 1] <= x1 + 1e-6 && ys[j] >= y0 - 1e-6 && ys[j + 1] <= y1 + 1e-6;
  for (let j = 0; j + 1 < ys.length; j++) {
    for (let i = 0; i + 1 < xs.length; i++) {
      if (inside(i, j)) continue;
      const a = j * xs.length + i;
      const c = a + xs.length;
      index.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  // the slab's own ground gives the normals along the seam, or a line of light runs round it
  const normal = geo.attributes.normal;
  const e = 0.5;
  for (let j = 0; j < ys.length; j++) {
    for (let i = 0; i < xs.length; i++) {
      const [x, y] = [xs[i], ys[j]];
      if (x < x0 - 0.01 || x > x1 + 0.01 || y < y0 - 0.01 || y > y1 + 0.01) continue;
      const v = new THREE.Vector3(height(x - e, y) - height(x + e, y), 2 * e, height(x, y + e) - height(x, y - e)).normalize();
      normal.setXYZ(j * xs.length + i, v.x, v.y, v.z);
    }
  }
  return geo;
}

const VIEW = THREE.MathUtils.degToRad(38); // how far down the pictures are taken from: about how the player looks

/** A picture of a model from above at an angle, with nothing behind it: {texture, size}. size: metres across. */
function portrait(renderer, root) {
  const box = new THREE.Box3().setFromObject(root);
  const mid = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  const cam = new THREE.OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 0.1, size * 4);
  cam.position.set(mid.x + Math.sin(0.6) * Math.cos(VIEW) * size * 2, mid.y + Math.sin(VIEW) * size * 2, mid.z + Math.cos(0.6) * Math.cos(VIEW) * size * 2);
  cam.lookAt(mid);
  const studio = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xffffff, 5.2);
  key.position.set(-1, 2.2, 0.8);
  studio.add(root, key, new THREE.HemisphereLight(0xffffff, 0xb0b0a0, 3.2));
  const target = new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 });
  const [was, tone, shadows] = [renderer.getRenderTarget(), renderer.toneMapping, renderer.shadowMap.enabled];
  const clear = [renderer.getClearColor(new THREE.Color()), renderer.getClearAlpha()];
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = false;
  renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(studio, cam);
  renderer.setRenderTarget(was);
  renderer.toneMapping = tone;
  renderer.shadowMap.enabled = shadows;
  renderer.setClearColor(...clear);
  return { texture: target.texture, size, mid: mid.y - box.min.y };
}

/**
 * Forests of pictures: one draw for each kind of tree and one for the shade under them all.
 * roots: the trees' models; rows: [[x, y, metres tall], ...]. light: what falls on them, a colour kept by the caller.
 */
export function farWoods(scene, renderer, roots, rows, height, light, tint = [1, 1, 1]) {
  if (!roots.length || !rows.length) return;
  const m4 = new THREE.Matrix4();
  const quad = new THREE.PlaneGeometry(1, 1);
  roots.forEach((root, k) => {
    const mine = rows.filter((_, i) => i % roots.length === k);
    if (!mine.length) return;
    const tall = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).y;
    const { texture, size, mid } = portrait(renderer, root);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uMap: { value: texture }, uLight: light, uTint: { value: new THREE.Vector3(...tint) } }, fog: true,
      vertexShader: `#include <fog_pars_vertex>
        varying vec2 vUv; varying float vTone;
        void main() {
          vec3 at = instanceMatrix[3].xyz; float s = instanceMatrix[0].x;
          float turn = instanceMatrix[1].x; // mirrored or not, and a tone of its own
          vUv = uv; if (turn > 0.5) vUv.x = 1.0 - vUv.x;
          vTone = 0.78 + 0.44 * fract(at.x * 0.37 + at.z * 0.73);
          vec4 mvPosition = viewMatrix * vec4(at, 1.0);
          mvPosition.xy += position.xy * s;
          mvPosition.z += s * 0.25; // in front of the slope it stands on
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `#include <fog_pars_fragment>
        uniform sampler2D uMap; uniform vec3 uLight, uTint; varying vec2 vUv; varying float vTone;
        void main() {
          vec4 t = texture2D(uMap, vUv, 0.6); if (t.a < 0.35) discard;
          gl_FragColor = vec4(t.rgb / max(t.a, 0.35) * uLight * uTint * vTone * mix(0.62, 1.12, vUv.y), 1.0);
          #include <fog_fragment>
        }`,
    });
    mat.uniforms.uLight = light; // shared, not a copy: the time of day changes it
    const mesh = new THREE.InstancedMesh(quad, mat, mine.length);
    mine.forEach(([x, y, h], i) => {
      const s = (h / tall) * size;
      m4.set(s, i % 2, 0, x, 0, s, 0, height(x, y) + mid * (h / tall), 0, 0, s, -y, 0, 0, 0, 1);
      mesh.setMatrixAt(i, m4);
    });
    mesh.frustumCulled = false;
    mesh.name = "far woods";
    scene.add(mesh);
  });
  const shade = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    vertexShader: "varying vec2 vP; void main() { vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec2 vP; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.2 * smoothstep(1.0, 0.1, length(vP))); }",
  }), rows.length);
  const up = new THREE.Vector3(0, 1, 0);
  const lean = new THREE.Vector3();
  const q = new THREE.Quaternion();
  rows.forEach(([x, y, h], i) => {
    lean.set(height(x - 1, y) - height(x + 1, y), 2, height(x, y + 1) - height(x, y - 1)).normalize();
    shade.setMatrixAt(i, m4.compose(new THREE.Vector3(x + h * 0.12, height(x, y) + 0.12, -y), q.setFromUnitVectors(up, lean), new THREE.Vector3(h * 0.95, 1, h * 0.95)));
  });
  shade.frustumCulled = false;
  shade.renderOrder = 1;
  shade.name = "shade";
  scene.add(shade);
}

/** Where the far trees stand: in clumps, off the slab, the roads, the water and the steepest slopes. */
export function woodland({ slab, wide, ways, water, height, n, rnd, count, tall, distance, thick = 0.46 }) {
  const rows = [];
  const off = (x, y) => Math.hypot(Math.max(slab[0] - x, x - slab[2], 0), Math.max(slab[1] - y, y - slab[3], 0));
  for (let i = 0; i < count * 12 && rows.length < count; i++) {
    // more of them near by, where they are seen
    const [x, y] = [wide[0] + rnd() * (wide[2] - wide[0]), wide[1] + rnd() * (wide[3] - wide[1])];
    const d = off(x, y);
    if (d < 1.5 || rnd() > 1.25 - d / 80) continue;
    if (fbm(n, x * 0.055 + 40, y * 0.055) < thick || distance(ways, x, y) < 5 || water(x, y) < 5) continue;
    const h = height(x, y);
    if (h < -0.4) continue; // the sea
    if (Math.abs(height(x + 1, y) - h) + Math.abs(height(x, y + 1) - h) > 1.7) continue;
    rows.push([x, y, tall * (0.7 + rnd() * 0.6)]);
  }
  return rows;
}
