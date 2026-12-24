// Dry, matted grass: short blades that lie in all directions in tufts, thousands of them, thin at the edge of a patch.
import * as THREE from "three";
import { LOOK } from "./look.js";
import { fbm, noise, rng, step } from "./noise.js";
import { HALF, grassy, height, toWall } from "./yard.js";

const BLADES = 150000;

function blade() {
  const g = new THREE.BufferGeometry(), pos = [], k = [], idx = [], n = 4;
  for (let i = 0; i <= n; i++) {
    const t = i / n, w = 0.5 * (1 - t * t * 0.95);
    pos.push(-w, t, 0, w, t, 0); k.push(t, t);
    if (i) { const a = i * 2; idx.push(a - 2, a - 1, a, a - 1, a + 1, a); }
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aK", new THREE.Float32BufferAttribute(k, 1));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

export const grassUniforms = { uTime: { value: 0 } };

export function buildGrass(scene) {
  const chance = rng(99), root = new Float32Array(BLADES * 4), shape = new Float32Array(BLADES * 4), tone = new Float32Array(BLADES * 3);
  let n = 0;
  for (let tries = 0; n < BLADES && tries < 140000; tries++) {
    const cx = (chance() - 0.5) * 2 * (HALF - 1), cz = (chance() - 0.5) * 2 * (HALF - 3), g = grassy(cx, cz);
    if (g < 0.12 || chance() > g * 1.15) continue;
    const many = 5 + Math.floor(9 * chance() * (0.4 + g)), lay = noise(cx * 0.7, cz * 0.7, 9) * 9, tall = 0.6 + 0.7 * fbm(cx * 0.5, cz * 0.5, 55) + 0.5 * step(0.9, 0.2, toWall(cx, cz));
    const hue = fbm(cx * 0.45, cz * 0.45, 71);
    for (let i = 0; i < many && n < BLADES; i++, n++) {
      const a = chance() * 6.283, r = 0.16 * Math.sqrt(chance()), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      root.set([x, height(x, z) - 0.015, z, chance()], n * 4);
      shape.set([lay + (chance() - 0.5) * 3.4, (0.16 + 0.3 * chance()) * tall, 0.55 + 0.85 * chance(), 0.011 + 0.011 * chance()], n * 4); // way, length, lean, half width
      const v = 0.7 + 0.6 * chance();
      tone.set((hue < 0.46 ? LOOK.grass.green : LOOK.grass.dry).map((c) => c * v), n * 3);
    }
  }
  const g = new THREE.InstancedBufferGeometry().copy(blade());
  g.instanceCount = n;
  g.setAttribute("aRoot", new THREE.InstancedBufferAttribute(root.subarray(0, n * 4), 4));
  g.setAttribute("aShape", new THREE.InstancedBufferAttribute(shape.subarray(0, n * 4), 4));
  g.setAttribute("aTone", new THREE.InstancedBufferAttribute(tone.subarray(0, n * 3), 3));
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, grassUniforms);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float aK; attribute vec4 aRoot, aShape; attribute vec3 aTone; varying vec3 vTone; uniform float uTime;")
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = normalize(vec3(cos(aShape.x) * .35, 1., sin(aShape.x) * .35));")
      .replace("#include <begin_vertex>", `
        vec2 way = vec2(cos(aShape.x), sin(aShape.x));
        float lean = aShape.z * (1. + .1 * sin(uTime * 1.3 + aRoot.x * .8 + aRoot.z * .5 + aRoot.w * 2.));
        float an = lean * aK * 1.15;
        vec3 transformed = aRoot.xyz + vec3(way.x * sin(an), cos(an * .92), way.y * sin(an)) * aK * aShape.y + vec3(-way.y, 0., way.x) * position.x * 2. * aShape.w;
        vTone = aTone * mix(.22, .95, aK);`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vTone;").replace("#include <color_fragment>", "diffuseColor.rgb = vTone;")
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;");
  };
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return n;
}
