// Moonlight, the sky that the wet stones mirror, and mist that drifts low over the ground, warm beside a fire and blue elsewhere.
import * as THREE from "three";
import { LOOK, vec } from "./look.js";
import { rng } from "./noise.js";
import { FIRES, HALF, height } from "./yard.js";

export const FOG = new THREE.Color(...LOOK.fog.colour);
const MOON = new THREE.Vector3(...LOOK.moon.from).normalize();

export function buildAir(scene, renderer) {
  scene.background = new THREE.Color(0x05080f);
  scene.fog = new THREE.FogExp2(FOG, LOOK.fog.dense);
  const moon = new THREE.DirectionalLight(new THREE.Color(...LOOK.moon.colour), LOOK.moon.power);
  moon.position.copy(MOON).multiplyScalar(40);
  moon.castShadow = true;
  moon.shadow.mapSize.set(4096, 4096);
  Object.assign(moon.shadow.camera, { left: -24, right: 24, top: 22, bottom: -22, near: 5, far: 80 });
  moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.035; moon.shadow.radius = 3;
  scene.add(moon, new THREE.HemisphereLight(new THREE.Color(...LOOK.sky.above), new THREE.Color(...LOOK.sky.below), LOOK.sky.power));

  const sky = new THREE.Scene();
  sky.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: { uMoon: { value: MOON } },
    vertexShader: "varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `varying vec3 vD; uniform vec3 uMoon; void main(){ vec3 d = normalize(vD); float up = d.y; vec3 c = mix(vec3(.05,.07,.12), vec3(.10,.16,.32), smoothstep(-.1, .8, up));
      c += vec3(.5,.7,1.2) * pow(max(dot(d, uMoon), 0.), 9.) * 1.2; c += vec3(.35,.17,.06) * smoothstep(.35, 0., abs(up)) * .5; if (up < 0.) c *= .35; gl_FragColor = vec4(c, 1.); }`,
  })));
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(sky, 0.02).texture;
  scene.environmentIntensity = 0.5;
  return moon;
}

export const mistUniforms = { uTime: { value: 0 }, uFires: { value: FIRES.map((f) => new THREE.Vector4(f.at[0], 1.6, f.at[1], f.power)) } };

export function buildMist(scene) {
  const n = 150, chance = rng(12), at = new Float32Array(n * 4), size = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = (chance() - 0.5) * 2 * (HALF - 2), z = -HALF + 6 + (2 * HALF - 14) * chance();
    at.set([x, height(x, z) + 0.45 + 0.9 * chance(), z, chance()], i * 4);
    size.set([2.6 + 3.4 * chance(), 0.8 + 0.9 * chance()], i * 2);
  }
  const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  g.instanceCount = n;
  g.setAttribute("aAt", new THREE.InstancedBufferAttribute(at, 4));
  g.setAttribute("aSize", new THREE.InstancedBufferAttribute(size, 2));
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: mistUniforms, transparent: true, depthWrite: false,
    vertexShader: `uniform float uTime; uniform vec4 uFires[${FIRES.length}]; attribute vec4 aAt; attribute vec2 aSize; varying vec2 vU; varying vec3 vC; varying float vS;
      void main(){ vU = uv; vS = aAt.w; vec3 p = aAt.xyz; p.x = mod(p.x + uTime * (.12 + .16 * aAt.w) + ${HALF}., ${2 * HALF}.) - ${HALF}.;
        vC = ${vec(LOOK.mist.cold)}; for (int i = 0; i < ${FIRES.length}; i++) { float d = distance(p, uFires[i].xyz); vC += ${vec(LOOK.mist.warm)} * uFires[i].w * .55 / (1. + d * d * .55); }
        p.xz += (uv - .5) * aSize.x * vec2(2.4, 1.7); vec4 c = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * c; }`,
    fragmentShader: `uniform float uTime; varying vec2 vU; varying vec3 vC; varying float vS;
      float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){ vec2 q = vU * 2. - 1.; float e = max(0., 1. - dot(q, q)); vec2 p = vU * vec2(3., 2.2) + vS * 40. + vec2(uTime * .05, 0.);
        float d = .55 * n(p) + .3 * n(p * 2.3 + 4.) + .15 * n(p * 5.1); float a = e * e * smoothstep(.3, .8, d) * ${LOOK.mist.dense.toFixed(3)}; gl_FragColor = vec4(vC * 1.6, a);
        #include <tonemapping_fragment>
      }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = 3;
  scene.add(m);
}
