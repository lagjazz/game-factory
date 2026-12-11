// How a fighter looks: a lit sprite with eight directions (2.5D) or a skinned model (3D).
import * as THREE from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { gltf } from "./environment.js";

const DIR = "./assets/chars/";

export async function loadSprites(chars, renderer) {
  const loader = new THREE.TextureLoader();
  const sheets = {};
  await Promise.all(Object.values(chars).flatMap((c) => Object.entries(c.clips).map(async ([name, clip]) => {
    const get = async (file, color) => {
      const t = await loader.loadAsync(DIR + file);
      t.magFilter = THREE.NearestFilter;
      t.minFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      if (color) t.colorSpace = THREE.SRGBColorSpace;
      renderer.initTexture(t); // now, not in the middle of a fight
      return t;
    };
    sheets[`${c.name}:${name}`] = { map: await get(clip.sprite.sheet, true), normal: await get(clip.sprite.normals) };
  })));

  // a sprite is as thin as paper, so its real shadow is a line: give it a soft round one as well
  const dot = document.createElement("canvas");
  dot.width = dot.height = 64;
  const pen = dot.getContext("2d");
  const fade = pen.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, "rgba(0,0,0,0.6)");
  fade.addColorStop(1, "rgba(0,0,0,0)");
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 64, 64);
  const blobMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(dot), transparent: true, depthWrite: false });
  const blobGeo = new THREE.PlaneGeometry(1.5, 1.1).rotateX(-Math.PI / 2);

  return (f, scene) => {
    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshStandardMaterial({ alphaTest: 0.5, roughness: 0.75, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 1 });
    mat.emissive = new THREE.Color(0xffffff);
    mat.emissiveIntensity = 0;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    const group = new THREE.Group();
    const blob = new THREE.Mesh(blobGeo, blobMat);
    blob.position.y = 0.09;
    group.add(mesh, blob);
    scene.add(group);
    const uv = geo.attributes.uv;
    const pos = geo.attributes.position;
    const tall = 1 / Math.cos(THREE.MathUtils.degToRad(f.char.sprites.elevation)); // the picture was taken from above; stand it up again
    return {
      group,
      draw(dt, cameraYaw) {
        const clip = f.char.clips[f.clip];
        const sp = clip.sprite;
        const sheet = sheets[`${f.char.name}:${f.clip}`];
        if (mat.map !== sheet.map) {
          const fresh = !mat.map;
          Object.assign(mat, { map: sheet.map, normalMap: sheet.normal, emissiveMap: sheet.map });
          if (fresh) mat.needsUpdate = true;
        }
        const n = f.char.sprites.directions;
        const dir = ((Math.round((f.yaw - cameraYaw) / ((2 * Math.PI) / n)) % n) + n) % n;
        const i = dir * sp.frames + Math.min(sp.frames - 1, Math.floor(Math.min(1, f.t / clip.duration) * (clip.loop ? sp.frames : sp.frames - 0.001)));
        const W = sheet.map.image.width;
        const H = sheet.map.image.height;
        const x0 = ((i % sp.cols) * sp.w) / W;
        const y1 = 1 - (Math.floor(i / sp.cols) * sp.h) / H;
        const x1 = x0 + sp.w / W;
        const y0 = y1 - sp.h / H;
        uv.setXY(0, x0, y1);
        uv.setXY(1, x1, y1);
        uv.setXY(2, x0, y0);
        uv.setXY(3, x1, y0);
        uv.needsUpdate = true;
        const s = f.height / f.char.height / f.char.sprites.px_per_m;
        const left = -sp.origin[0] * s;
        const right = left + sp.w * s;
        const top = sp.origin[1] * s * tall;
        const bottom = top - sp.h * s * tall;
        pos.setXYZ(0, left, top, 0);
        pos.setXYZ(1, right, top, 0);
        pos.setXYZ(2, left, bottom, 0);
        pos.setXYZ(3, right, bottom, 0);
        pos.needsUpdate = true;
        geo.computeBoundingSphere();
        group.rotation.y = cameraYaw;
        mat.emissiveIntensity = f.flash > 0.05 ? 1.8 : 0.3; // a little of their own light, so the hero never drowns in the dark
        mat.color.set(f.def.tint ?? 0xffffff);
        mat.opacity = 1;
      },
      remove() {
        scene.remove(group);
        geo.dispose();
        mat.dispose();
      },
    };
  };
}

export async function loadModels(chars) {
  const files = {};
  await Promise.all(Object.values(chars).map(async (c) => (files[c.name] = await gltf.loadAsync(DIR + c.glb))));
  return (f, scene) => {
    const src = files[f.char.name];
    const model = clone(src.scene);
    const mats = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
      o.material = o.material.clone();
      if (f.def.tint) o.material.color.multiply(new THREE.Color(f.def.tint));
      o.material.envMapIntensity = 1.8;
      o.material.emissive.set(0xffffff);
      o.material.emissiveMap = null;
      o.material.emissiveIntensity = 0;
      mats.push(o.material);
    });
    const group = new THREE.Group();
    group.add(model);
    group.scale.setScalar(f.height / f.char.height);
    scene.add(group);
    const mixer = new THREE.AnimationMixer(model);
    const actions = Object.fromEntries(src.animations.map((a) => [a.name, mixer.clipAction(a)]));
    for (const a of Object.values(actions)) {
      a.play();
      a.setEffectiveWeight(0);
    }
    let last = null;
    let lastT = 0;
    const weight = {};
    return {
      group,
      draw(dt) {
        if (f.clip !== last || f.t < lastT - 0.2) {
          last = f.clip;
        }
        lastT = f.t;
        const blend = 1 - Math.exp(-dt * (f.state === "hurt" ? 40 : 16));
        for (const [name, a] of Object.entries(actions)) {
          const to = name === f.clip ? 1 : 0;
          weight[name] = (weight[name] ?? to) + (to - (weight[name] ?? to)) * blend;
          if (weight[name] < 0.01) weight[name] = 0;
          a.setEffectiveWeight(weight[name]);
          if (name === f.clip) a.time = Math.min(f.t * f.char.clips[name].rate, a.getClip().duration - 1e-3);
        }
        mixer.update(0);
        group.rotation.y = f.yaw + Math.PI / 2;
        for (const m of mats) m.emissiveIntensity = f.flash > 0.05 ? 0.9 : 0;
      },
      remove() {
        scene.remove(group);
      },
    };
  };
}
