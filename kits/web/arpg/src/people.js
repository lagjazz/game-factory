// A few figures so that sizes, shadows and light can be judged. The fight comes later.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { PEOPLE, height } from "./yard.js";

const done = new WeakSet();
/** Dark armour on dark ground cannot be read: less mirror, a little light of its own, a cool rim against the ground. */
export function readable(m, lift = 1.9) {
  if (done.has(m)) return;
  done.add(m);
  m.metalness *= 0.35;
  m.roughness = Math.max(0.45, m.roughness * 0.9);
  m.color.multiplyScalar(lift);
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      { float rim = pow(1. - clamp(dot(normalize(normal), normalize(vViewPosition)), 0., 1.), 2.6);
        totalEmissiveRadiance += diffuseColor.rgb * .05 + (vec3(.16, .21, .34) + diffuseColor.rgb * .5) * rim * .5 * smoothstep(-.4, .8, normal.y); }`);
  };
}

export async function buildPeople(scene) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), files = {}, mixers = [];
  await Promise.all([...new Set(PEOPLE.map((c) => c.who))].map(async (f) => { files[f] = await loader.loadAsync(`./assets/chars/${f}.glb`); }));
  PEOPLE.forEach((c, i) => {
    const src = files[c.who], root = clone(src.scene), mixer = new THREE.AnimationMixer(root), clip = src.animations.find((a) => /idle/i.test(a.name)) ?? src.animations[0];
    root.position.set(c.at[0], height(...c.at), c.at[1]);
    root.rotation.y = c.turn;
    root.traverse((o) => { if (o.isMesh) { readable(o.material); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
    mixer.clipAction(clip).play();
    mixer.setTime(i * 0.7);
    mixers.push(mixer);
    scene.add(root);
  });
  return { update: (dt) => mixers.forEach((m) => m.update(dt)) };
}
