// Fire bowls on iron tripods: flames, sparks, a warm halo in the damp air, and the light that makes the yard.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { LOOK, vec } from "./look.js";
import { noise, rng } from "./noise.js";
import { FIRES, height } from "./yard.js";

export const FIRE_COLOUR = new THREE.Color(...LOOK.fire.colour);
const BOWL = 1.62;
export const fireUniforms = { uTime: { value: 0 } };

function tripod() {
  const parts = [], rod = (a, b, r) => {
    const d = new THREE.Vector3().subVectors(b, a), g = new THREE.CylinderGeometry(r, r, d.length(), 6);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    return g.translate(...a.clone().add(b).multiplyScalar(0.5).toArray());
  };
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5, at = (r, y) => new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    parts.push(rod(at(0.46, 0), at(0.1, 0.95), 0.021), rod(at(0.1, 0.95), at(0.3, BOWL + 0.04), 0.021));
  }
  parts.push(new THREE.TorusGeometry(0.12, 0.016, 5, 16).rotateX(Math.PI / 2).translate(0, 0.95, 0), new THREE.TorusGeometry(0.37, 0.022, 6, 28).rotateX(Math.PI / 2).translate(0, BOWL + 0.08, 0));
  const bowl = new THREE.LatheGeometry([[0, 0], [0.14, 0.012], [0.27, 0.06], [0.37, 0.15], [0.34, 0.15], [0.24, 0.085], [0, 0.05]].map(([x, y]) => new THREE.Vector2(x, y)), 28).translate(0, BOWL - 0.06, 0);
  return mergeGeometries([...parts, bowl].map((g) => { g.deleteAttribute("uv"); return g.index ? g.toNonIndexed() : g; }));
}

/** The fire's own colour, deeper (k above 1) or nearer to white (below 1): green light has green flames. */
const burn = (k, bright) => LOOK.fire.colour.map((c) => (c / Math.max(...LOOK.fire.colour)) ** k * bright);

const FLAME = {
  uniforms: fireUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: `attribute vec4 aAt; attribute vec3 aSize; varying vec2 vU; varying float vS;
    void main(){ vU = uv; vS = aAt.w; vec4 c = viewMatrix * vec4(aAt.xyz, 1.); vec3 up = normalize((viewMatrix * vec4(0.,1.,0.,0.)).xyz);
      vec3 side = normalize(cross(up, vec3(0.,0.,1.))); c.xyz += side * (uv.x - .5) * aSize.x + up * uv.y * aSize.y + vec3(0.,0.,aSize.z); gl_Position = projectionMatrix * c; }`,
  fragmentShader: `uniform float uTime; varying vec2 vU; varying float vS;
    float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
    void main(){ float t = uTime * 1.9 + vS * 31.; vec2 p = vU; float y = p.y;
      float w = (n(vec2(p.x * 3.2 + vS * 9., y * 2.4 - t)) - .5) * .7 + (n(vec2(p.x * 7. + vS, y * 5. - t * 1.7)) - .5) * .32;
      float x = abs(p.x - .5 + w * y * .75) * 2.; float body = mix(.62, .04, pow(max(y, 0.), .8)) * smoothstep(0., .1, y);
      float lick = n(vec2(p.x * 5. + vS * 7., y * 3.2 - t * 1.35));
      float f = smoothstep(body, body * .25, x) * smoothstep(1.02, .35, y + lick * .62);
      float core = smoothstep(body * .75, 0., x) * smoothstep(.72, .05, y + lick * .3);
      vec3 c = mix(${vec(burn(3, 2.2))}, ${vec(burn(1.6, 4.2))}, f) ; c = mix(c, ${vec(burn(0.7, 6.5))}, core);
      gl_FragColor = vec4(c * f, f); if (f < .004) discard;
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

const HALO = {
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute vec4 aAt; attribute vec3 aSize; varying vec2 vU; varying float vP; void main(){ vU = uv * 2. - 1.; vP = aAt.w; vec4 c = viewMatrix * vec4(aAt.xyz, 1.); c.xy += vU * aSize.xy; gl_Position = projectionMatrix * c; }`,
  fragmentShader: `varying vec2 vU; varying float vP; void main(){ float r = length(vU); float a = pow(max(0., 1. - r), 2.6) * .16 + pow(max(0., 1. - r * 2.6), 3.) * .22; gl_FragColor = vec4(${vec(LOOK.fire.colour)} * a * vP * ${LOOK.fire.halo.toFixed(2)}, a); }`,
};

function quads(list, spec) {
  const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  g.instanceCount = list.length;
  g.setAttribute("aAt", new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((q) => q.at)), 4));
  g.setAttribute("aSize", new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((q) => q.size)), 3));
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial(spec));
  m.frustumCulled = false;
  return m;
}

export function buildFires(scene) {
  const chance = rng(5), iron = new THREE.MeshStandardMaterial({ color: 0x2a2420, metalness: 0.75, roughness: 0.55 });
  const stand = tripod(), flames = [], halos = [], lights = [];
  for (const f of FIRES) {
    const [x, z] = f.at, y = height(x, z), bowl = f.look !== "none";
    const m = new THREE.Mesh(stand, iron);
    m.position.set(x, y, z); m.rotation.y = chance() * 6; m.receiveShadow = true;      // casts none: its own bowl would lay a hard black disc under every fire
    if (bowl) scene.add(m);
    const coals = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 6, 0, 7, 0, 1.2).scale(1, 0.32, 1), new THREE.MeshStandardMaterial({ color: 0x140a06, emissive: new THREE.Color(...burn(3, 1)), emissiveIntensity: 1.1 }));
    coals.position.set(x, y + BOWL + 0.02, z);
    if (bowl) scene.add(coals);
    if (bowl) for (let i = 0; i < 6; i++) flames.push({ at: [x + (chance() - 0.5) * 0.34, y + BOWL + 0.03, z + (chance() - 0.5) * 0.3, chance()], size: [0.42 + 0.2 * chance(), 0.8 + 0.5 * chance(), 0.05 * i] });
    halos.push({ at: [x, y + BOWL + 0.3, z, f.power], size: bowl ? [6.5, 6.5, 1] : [0, 0, 1] });
    const l = new THREE.PointLight(f.colour ? new THREE.Color(...f.colour) : FIRE_COLOUR, 1, 0, LOOK.fire.decay);
    l.position.set(x, y + BOWL + 0.62, z);
    l.userData = { power: LOOK.fire.power * f.power, seed: chance() * 50, calm: !bowl };
    if (f.power === 1) {
      l.castShadow = true;
      l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.004; l.shadow.normalBias = 0.05; l.shadow.radius = 5; l.shadow.camera.near = 0.45; l.shadow.camera.far = 24;
    }
    scene.add(l);
    lights.push(l);
  }
  if (!flames.length) flames.push({ at: [0, -90, 0, 0], size: [0, 0, 0] });
  const halo = quads(halos, HALO), flame = quads(flames, FLAME);
  halo.renderOrder = 4; flame.renderOrder = 5;
  scene.add(halo, flame, sparks(chance));
  return {
    lights,
    update(t) {
      fireUniforms.uTime.value = t;
      for (const l of lights) l.intensity = l.userData.calm ? l.userData.power * (0.9 + 0.1 * Math.sin(t * 1.1 + l.userData.seed)) : l.userData.power * (0.86 + 0.3 * (noise(t * 5 + l.userData.seed, 1) - 0.5) + 0.22 * noise(t * 1.3 + l.userData.seed, 7));
    },
  };
}

function sparks(chance) {
  const each = 46, n = FIRES.length * each, at = new Float32Array(n * 3), s = new Float32Array(n * 4);
  FIRES.forEach((f, k) => {
    for (let i = 0; i < each; i++) {
      if (f.look === "none") { at.set([0, -90, 0], (k * each + i) * 3); continue; }
      at.set([f.at[0], height(...f.at) + BOWL + 0.15, f.at[1]], (k * each + i) * 3);
      s.set([chance(), chance(), chance(), chance()], (k * each + i) * 4);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(at, 3));
  g.setAttribute("aS", new THREE.BufferAttribute(s, 4));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: fireUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uTime; attribute vec4 aS; varying float vA; void main(){ float k = fract(uTime * (.16 + .22 * aS.y) + aS.x); float t = k * 3.4; float a = aS.z * 6.283 + t * (aS.w - .5) * 3.;
      vec3 p = position + vec3(cos(a) * (.1 + .32 * t * aS.w), t * (.45 + .5 * aS.y), sin(a) * (.1 + .32 * t * aS.w)) + vec3(.22 * t, 0., 0.); vA = (1. - k) * (1. - k) * step(.04, k) * (.55 + .45 * sin(uTime * 23. + aS.x * 90.));
      vec4 v = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = (1.4 + 2.6 * aS.w) * 34. / -v.z; }`,
    fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - .5); if (d > .5) discard; gl_FragColor = vec4(${vec(burn(2, 5))} * vA * smoothstep(.5, .1, d), vA); }`,
  }));
  p.frustumCulled = false;
  p.renderOrder = 6;
  return p;
}
