// How a fighter looks: a lit sprite with eight directions (2.5D) or a skinned model (3D).
import * as THREE from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { gltf } from "./environment.js";
import { FootLock, legsOf, twoBoneIK } from "../core/anim/footlock.js";
import { gaitsOf, plantedAt } from "../core/anim/gait.js";
import { Inertia } from "../core/anim/inertia.js";
import { BIGGER, exaggerate, SWING } from "../core/anim/exaggerate.js";
import { damper } from "../core/anim/spring.js";
import { legWarp, warpLegs } from "../core/anim/warp.js";

// seconds for half the difference between two clips to fade: a blow takes over fast, a body coming back to its guard
// flows, one that is struck snaps
const HALF = { blow: 0.06, flow: 0.035, struck: 0.045, rest: 0.13 };
const STRUCK = new Set(["hitstun", "launched", "knockdown", "ko"]);
const MOST = 1.2; // radians the legs may turn from where the fighter faces (about 70°)
const FOOT = new THREE.Vector3();
const TARGET = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const HOLD_Q = new THREE.Quaternion();
const BACK_Q = new THREE.Quaternion();
const GAITS = new Map(); // a character's name -> its measured step clips, once per character
const gaitsFor = (name, src) => {
  if (!GAITS.has(name)) GAITS.set(name, gaitsOf(src));
  return GAITS.get(name);
};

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
  return (f, scene) => makeBody(files[f.char.name], f, scene);
}

/** One fighter's skinned body from its loaded character (a glTF): {group, draw(dt), remove()}. */
export function makeBody(src, f, scene) {
  {
    const model = clone(src.scene);
    const mats = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
      o.material = o.material.clone();
      if (f.def.tint) o.material.color.multiply(new THREE.Color(f.def.tint));
      o.material.envMapIntensity = f.team === "player" ? 2.7 : 1.8; // the hero reads first, in shade too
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
    // feet that do not skate (core/anim, after Daniel Holden's Motion-Matching demo): step clips play as far as
    // the fighter really goes, clips change at once with the jump faded out, planted feet stay where they land
    const gaits = gaitsFor(f.char.name, src);
    const bones = [];
    model.traverse((o) => o.isBone && bones.push(o));
    const hips = bones.find((b) => /Hips$/.test(b.name));
    const inertia = new Inertia(bones, { moved: hips ? [hips] : [] });
    // the standing pose, which blows are made bigger from (exaggerate.js)
    const swing = bones.filter((b) => SWING.test(b.name));
    const stance = (() => {
      const idle = actions.idle ?? Object.values(actions)[0];
      for (const a of Object.values(actions)) a.setEffectiveWeight(a === idle ? 1 : 0);
      idle.time = 0;
      mixer.update(0);
      return swing.map((b) => b.quaternion.toArray());
    })();
    const legs = legsOf(model);
    const locks = legs ? legs.map(() => new FootLock()) : [];
    let shown = null;
    let spun = 0; // the last turn of the body taken over from a clip (sim: f.spun)
    let stride = 0; // seconds into the step clip, moved on by ground covered
    let was = null; // where the body stood last frame
    let way = { back: false, angle: 0 }; // how the run clip is played for the way the body goes
    let turned = 0; // radians the legs are turned now, easing to way.angle
    const spines = [/Spine$/, /Spine1$/].map((re) => bones.find((b) => re.test(b.name))); // turned back by the legs' turn
    let planted = null; // which feet the clip has standing this frame
    return {
      group,
      /** Which feet stand on the ground this frame, as the clip has it: [left, right], or null when not stepping. */
      /** Which feet are stepping back under a body that left them behind: [left, right]. */
      get steps() {
        return locks.map((l) => l.stepping);
      },
      get planted() {
        return planted && planted.map((on, k) => on && !locks[k]?.stepping); // a foot stepping back is off the ground
      },
      /** For the gate: the step clip shown, how far into it, and what it measured. */
      get gait() {
        const g = gaits[shown];
        return g ? { clip: shown, stride, speed: g.speed, duration: g.duration, planted: g.contacts.map((c) => c.filter(Boolean).length / c.length) } : { clip: shown };
      },
      /** at: how far into its clip and which way it is drawn, when the caller blends between steps (brawler/tween.js). */
      draw(dt, at = null) {
        const [time, yaw] = [at?.t ?? f.t, at?.yaw ?? f.yaw];
        const name = actions[f.clip] ? f.clip : "idle";
        if (f.spun && f.spun.n !== spun) {
          // the clip before turned the body round by itself; now the fighter faces that way: what was on screen, kept still
          spun = f.spun.n;
          if (hips) {
            hips.parent.getWorldQuaternion(HOLD_Q).premultiply(group.getWorldQuaternion(BACK_Q).invert());
            BACK_Q.setFromAxisAngle(UP, -f.spun.by);
            inertia.turn(hips, HOLD_Q.clone().invert().multiply(BACK_Q).multiply(HOLD_Q));
          }
        }
        if (name !== shown) {
          if (shown) inertia.jump(HALF[f.state === "attack" ? (f.move?.flow ? "flow" : "blow") : STRUCK.has(f.state) ? "struck" : "rest"]);
          if (gaits[name]) stride = gaits[name].start; // set off on a footfall
          shown = name;
        }
        for (const [k, a] of Object.entries(actions)) a.setEffectiveWeight(k === name ? 1 : 0);
        const a = actions[name];
        const gait = gaits[name];
        const stepping = gait && f.onGround;
        if (stepping) {
          const covers = gait.speed * group.scale.x; // metres the clip walks in one of its seconds, at this size
          // by the ground really covered since the last frame (walls and crowds stop a fighter its speed does not)
          const dx = was ? group.position.x - was.x : 0;
          const dz = was ? group.position.z - was.z : 0;
          const moved = Math.min(Math.hypot(dx, dz), 0.5);
          // one forward run clip: moving sideways turns the legs that way, moving away from the facing plays the
          // clip backwards (orientation warping, core/anim/warp.js)
          if (moved > 1e-3) way = legWarp(Math.atan2(-dz, dx) - yaw, MOST);
          stride = (((stride + ((way.back ? -1 : 1) * moved) / covers) % gait.duration) + gait.duration) % gait.duration;
          a.time = stride;
        } else if (a) a.time = Math.min(time * f.char.clips[name].rate, a.getClip().duration - 1e-3);
        was = { x: group.position.x, z: group.position.z };
        inertia.mix(mixer, 0);
        // blows play as their clips were captured: turning the back and limbs further than the clip (exaggerate.js)
        // twisted the upper body away from the hips and bent elbows wrong; a bigger blow needs a bigger clip
        const big = f.state === "attack" && f.char.exaggerate ? BIGGER[f.move?.tier] : 0;
        if (big) swing.forEach((b, i) => b.quaternion.fromArray(exaggerate(stance[i], b.quaternion.toArray(), big)));
        inertia.apply(dt);
        group.rotation.y = yaw + Math.PI / 2;
        turned = damper(turned, stepping ? way.angle : 0, 0.06, dt);
        warpLegs(group, hips, spines, turned);
        planted = stepping ? plantedAt(gait, stride) : null;
        if (stepping && legs) {
          group.updateMatrixWorld(true);
          legs.forEach((leg, k) => {
            const want = locks[k].step(planted[k], leg.foot.getWorldPosition(FOOT).toArray(), dt);
            twoBoneIK(leg.hip, leg.knee, leg.foot, TARGET.fromArray(want));
          });
        } else locks.forEach((l) => l.reset());
        // the struck body lights up for its first frames and fades: a tint, under the bloom. Flat white at 0.9 made a
        // glowing white cut-out of the body that hid the blow and its spark
        const lit = Math.min(0.4, Math.max(0, f.flash) * 4);
        for (const m of mats) m.emissiveIntensity = lit;
      },
      remove() {
        scene.remove(group);
      },
    };
  }
}
