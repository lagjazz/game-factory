// Sky, sun, ground, buildings, plants. Everything comes from assets/env/env.json.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const DIR = "./assets/env/";
export const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

// sun colour, strength, sky light, fog colour, fog density, exposure, direction the sunlight comes from (degrees, from +x toward +y)
const LOOK = {
  noon: { sun: 0xfff2e0, power: 4.2, sky: 0.8, fog: 0xb9c9d8, dense: 0.006, exposure: 0.95, from: 215, up: 52 },
  golden: { sun: 0xffc98a, power: 5.2, sky: 0.75, fog: 0xd9b58a, dense: 0.011, exposure: 1.0, from: 218, up: 24 },
  overcast: { sun: 0xdfe6f0, power: 1.4, sky: 1.15, fog: 0x9aa4ae, dense: 0.014, exposure: 1.0, from: 200, up: 50 },
  moonlit: { sun: 0x9db8ff, power: 2.4, sky: 1.0, fog: 0x1a2436, dense: 0.022, exposure: 1.3, from: 205, up: 40 },
};

const place = (m, [x, y, z, yaw, scale]) => m.compose(new THREE.Vector3(x, z, -y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(scale, scale, scale));

async function sky(scene, env, look, renderer) {
  const hdr = await new HDRLoader().loadAsync(DIR + env.sky.hdr);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  // find the sun in the picture, then turn the sky so that it sits where the light comes from
  const { data, width, height } = hdr.image;
  let best = -1;
  let at = 0;
  for (let i = 0; i < width * height; i++) {
    const v = THREE.DataUtils.fromHalfFloat(data[i * 4 + 1]);
    if (v > best) ((best = v), (at = i));
  }
  const u = (at % width) / width;
  const azimuth = (u - 0.5) * 2 * Math.PI; // three: angle in the xz plane
  const wanted = -THREE.MathUtils.degToRad(look.from); // our +y is three's -z
  const turn = azimuth - wanted;
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromEquirectangular(hdr).texture;
  scene.environmentIntensity = look.sky;
  scene.environmentRotation.y = turn;
  const bg = await new THREE.TextureLoader().loadAsync(DIR + env.sky.background);
  bg.mapping = THREE.EquirectangularReflectionMapping;
  bg.colorSpace = THREE.SRGBColorSpace;
  scene.background = bg;
  scene.backgroundRotation.y = turn;
  scene.backgroundIntensity = env.lighting === "moonlit" ? 0.5 : 1;
  hdr.dispose();
}

function surfaceMaker(env, renderer) {
  const loader = new THREE.TextureLoader();
  const cache = {};
  const load = (file, size, color) => {
    const t = loader.load(DIR + file);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.setScalar(1 / size);
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return (name) => {
    const s = env.surfaces[name];
    cache[name] ??= (() => {
      const arm = load(s.arm, s.size_m);
      return new THREE.MeshStandardMaterial({
        map: load(s.diff, s.size_m, true), normalMap: load(s.nor, s.size_m), normalScale: new THREE.Vector2(1, -1), // DirectX normals
        roughnessMap: arm, metalnessMap: arm, metalness: 0, roughness: 1, aoMap: arm, aoMapIntensity: 0.8,
      });
    })();
    return cache[name];
  };
}

export const clock = { value: 0 };
const feet = { value: new THREE.Vector3() };
// Cards lit by their own flat normals look like black paper: light grass like the ground, and a tree crown like a ball.
export function softLeaves(geometry, material, isGrass) {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const middle = new THREE.Vector3((min.x + max.x) / 2, min.y + (max.y - min.y) * 0.35, (min.z + max.z) / 2);
  const p = geometry.attributes.position;
  const out = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(0, 1, 0);
    if (!isGrass) v.fromBufferAttribute(p, i).sub(middle).normalize();
    v.toArray(out, i * 3);
  }
  geometry.setAttribute("normal", new THREE.BufferAttribute(out, 3));
  Object.assign(material, { normalMap: null, aoMap: null, roughness: 1, roughnessMap: null, metalnessMap: null, metalness: 0 });
  material.color.setScalar(isGrass ? 1.9 : 1.25);
  material.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(vNormal);");
    if (!isGrass) return;
    s.uniforms.uTime = clock;
    s.uniforms.uFeet = feet;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime; uniform vec3 uFeet;").replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 root = instanceMatrix[3].xyz;
        float k = max(position.y, 0.0);
        float sway = sin(uTime * 1.7 + root.x * 0.6 + root.z * 0.4) + 0.4 * sin(uTime * 4.1 + root.x * 2.0);
        vec3 bend = vec3(sway * 0.10, 0.0, sway * 0.05);
        vec3 off = root - uFeet;
        float near = 1.0 - smoothstep(0.2, 0.9, length(off.xz));
        bend.xz += normalize(off.xz + 1e-4) * near * 0.9;
        transformed += (inverse(mat3(instanceMatrix)) * bend) * k;
      #endif`,
    );
  };
}

export async function buildEnvironment(scene, renderer, env) {
  const look = LOOK[env.lighting];
  renderer.toneMappingExposure = look.exposure;
  await sky(scene, env, look, renderer);
  scene.fog = new THREE.FogExp2(look.fog, look.dense);
  const sun = new THREE.DirectionalLight(look.sun, look.power);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 120 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const a = THREE.MathUtils.degToRad(look.from);
  const e = THREE.MathUtils.degToRad(look.up);
  const toSun = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), -Math.sin(a) * Math.cos(e));

  const surface = surfaceMaker(env, renderer);
  const ground = (await gltf.loadAsync(DIR + env.ground.glb)).scene;
  ground.traverse((o) => o.isMesh && ((o.material = surface(env.ground.surface)), (o.receiveShadow = true)));
  scene.add(ground);

  const blockers = [];
  const instanced = (root, rows, setup) => {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mesh = new THREE.InstancedMesh(o.geometry, setup(o), rows.length);
      const m = new THREE.Matrix4();
      rows.forEach((row, i) => mesh.setMatrixAt(i, place(m, row).multiply(o.matrixWorld)));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      blockers.push(mesh);
    });
  };
  await Promise.all(env.buildings.map(async (b) => {
    const { scene: root } = await gltf.loadAsync(DIR + b.glb);
    instanced(root, b.at, (o) => {
      const slot = Object.keys(b.slots).find((k) => o.material.name.toLowerCase().startsWith(k));
      return surface(b.slots[slot] ?? b.slots.wall);
    });
  }));
  const walls = blockers.splice(0);
  await Promise.all(env.models.map(async (b) => {
    const { scene: root } = await gltf.loadAsync(DIR + b.glb);
    const before = scene.children.length;
    instanced(root, b.at, (o) => {
      const mat = o.material;
      if (mat.alphaTest > 0 || mat.transparent) Object.assign(mat, { alphaTest: 0.4, transparent: false, depthWrite: true, side: THREE.DoubleSide });
      if (mat.alphaTest > 0) softLeaves(o.geometry, mat, b.wind);
      return mat;
    });
    if (b.wind) for (const m of scene.children.slice(before)) m.castShadow = false;
  }));
  for (const l of env.lights) {
    const c = new THREE.Color().setHSL(0.07, 0.9, 0.6);
    const p = new THREE.PointLight(c, l.candela * 0.12, 9, 2);
    p.position.set(l.at[0], l.at[2], -l.at[1]);
    p.userData.base = p.intensity;
    scene.add(p);
  }
  const lamps = scene.children.filter((o) => o.isPointLight);
  return {
    walls, look,
    update(dt, focus) {
      clock.value += dt;
      feet.value.copy(focus);
      // snap to shadow texels, or the edges crawl as the camera moves
      const step = 48 / 2048;
      sun.target.position.set(Math.round(focus.x / step) * step, 0, Math.round(focus.z / step) * step);
      sun.position.copy(sun.target.position).addScaledVector(toSun, 55);
      for (const [i, p] of lamps.entries()) p.intensity = p.userData.base * (0.85 + 0.15 * Math.sin(clock.value * 11 + i * 3) * Math.sin(clock.value * 7.3 + i));
    },
  };
}
