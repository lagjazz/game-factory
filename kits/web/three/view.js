// 2.5D and 3D views. Same world, different fighters and camera. Do not edit: change game.json instead.
import * as THREE from "three";
import { BloomEffect, EffectComposer, EffectPass, HueSaturationEffect, RenderPass, SMAAEffect, TiltShiftEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect } from "postprocessing";
import { N8AOPostPass } from "n8ao";
import { buildEnvironment } from "./environment.js";
import { camSettings, clampPitch } from "./camera.js";
import { loadModels, loadSprites } from "./fighters.js";
import { makeEffects } from "./effects.js";

export async function createView(stage, game, chars, env, first) {
  const iso = game.kind === "2.5d";
  const mobile = matchMedia("(pointer: coarse)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false, depth: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.25 : 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // not PCFSoft: three.js turns that into this at the first shadow, and every shader built before is built again
  renderer.info.autoReset = false;
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  const set = camSettings(game.kind, game.camera);
  const camera = new THREE.PerspectiveCamera(set.fov, 1, 0.1, 400);
  const place = await buildEnvironment(scene, renderer, env);
  const make = iso ? await loadSprites(chars, renderer) : await loadModels(chars);
  const effects = makeEffects(scene);

  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  composer.addPass(new RenderPass(scene, camera));
  if (!mobile) {
    const ao = new N8AOPostPass(scene, camera);
    Object.assign(ao.configuration, { aoRadius: 1.2, distanceFalloff: 1, intensity: 2.2, halfRes: true, gammaCorrection: false });
    composer.addPass(ao);
  }
  const finish = [new BloomEffect({ intensity: 0.55, luminanceThreshold: 1.0, luminanceSmoothing: 0.2, mipmapBlur: true })];
  if (iso && !mobile) composer.addPass(new EffectPass(camera, new TiltShiftEffect({ offset: -0.04, focusArea: 0.66, feather: 0.3, kernelSize: 2 })));
  finish.push(new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), new HueSaturationEffect({ saturation: iso ? 0.12 : 0.06 }), new VignetteEffect({ darkness: 0.42, offset: 0.3 }), new SMAAEffect());
  composer.addPass(new EffectPass(camera, ...finish));

  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = innerWidth < innerHeight ? set.fov * 1.5 : set.fov;
    camera.updateProjectionMatrix();
  }
  addEventListener("resize", resize);
  resize();

  let bodies = new Map();
  let yaw = THREE.MathUtils.degToRad(game.level.start[2] ?? 90); // the way the camera looks, in our plane
  let pitch = clampPitch(THREE.MathUtils.degToRad(set.pitch));
  if (iso) yaw = Math.PI / 2;
  first.player.yaw = yaw;
  let shake = 0;
  let reach = set.distance;
  const focus = new THREE.Vector3(first.player.x, set.height, -first.player.y);
  const ray = new THREE.Raycaster();
  let idle = 0;

  const view = {
    renderer,
    onFrame(cb) {
      let last = performance.now();
      renderer.setAnimationLoop((now) => {
        cb(Math.min(0.1, Math.max(0, (now - last) / 1000)));
        last = now;
      });
    },
    moveDir(ix, iy) {
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      return [c * iy + s * ix, s * iy - c * ix];
    },
    toScreen(x, y, z) {
      const v = new THREE.Vector3(x, z, -y).project(camera);
      return v.z > 1 || Math.abs(v.x) > 1.05 ? null : { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
    },
    event(e, sim) {
      if (e.type === "hit") {
        effects.hit(e.point, e.angle, e.kill);
        shake = Math.max(shake, (e.kill ? 0.22 : 0.09) * (e.e === sim.player ? 1.8 : 1));
      }
      if (e.type === "telegraph") effects.warn(e.f);
    },
    reset() {
      for (const b of bodies.values()) b.remove();
      bodies = new Map();
      effects.reset();
    },
    draw(sim, dt, look) {
      const p = sim.player;
      if (!iso) {
        yaw -= look[0] * 0.0025;
        pitch = clampPitch(pitch + look[1] * 0.002);
        idle = look[0] || look[1] ? 0 : idle + dt;
        // after a moment without the mouse, drift behind the hero, or toward the fight
        if (idle > 1.5) {
          const foe = sim.alive("enemy").map((f) => [Math.hypot(f.x - p.x, f.y - p.y), f]).sort((a, b) => a[0] - b[0])[0];
          const want = foe && foe[0] < 9 ? Math.atan2(foe[1].y - p.y, foe[1].x - p.x) : p.state === "run" ? p.yaw : yaw;
          const d = Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw));
          if (Math.abs(d) < 2.6) yaw += d * Math.min(1, dt * 1.4);
        }
      }
      for (const f of sim.fighters) {
        let b = bodies.get(f.id);
        if (f.gone) {
          if (b) b.remove();
          bodies.delete(f.id);
          continue;
        }
        if (!b) bodies.set(f.id, (b = make(f, scene)));
        const jitter = f.stop > 0 && f.state === "hurt" ? (Math.random() - 0.5) * 0.06 : 0;
        const sink = f.state === "dead" && f.team === "enemy" ? Math.max(0, f.t - f.char.clips[f.clip].duration - 0.8) * 0.5 : 0;
        b.group.position.set(f.x + jitter, f.z - sink, -f.y);
        b.draw(dt, iso ? 0 : yaw);
      }
      const ease = 1 - Math.exp(-dt * (iso ? 5 : 11));
      focus.lerp(new THREE.Vector3(p.x, p.z + set.height, -p.y), ease);
      const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.sin(yaw) * Math.cos(pitch));
      let want = set.distance;
      if (!iso) {
        ray.set(focus, dir.clone().negate());
        ray.far = set.distance + 0.3;
        const block = ray.intersectObjects(place.walls, false)[0];
        if (block) want = Math.max(1.2, block.distance - 0.3);
      }
      reach = want < reach ? want : reach + (want - reach) * Math.min(1, dt * 4);
      camera.position.copy(focus).addScaledVector(dir, -reach);
      camera.position.y = Math.max(0.35, camera.position.y);
      shake *= Math.exp(-9 * dt);
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      camera.lookAt(focus.x, focus.y + (iso ? 0.9 : 0.15), focus.z);
      if (shake > 0.002) {
        // punch in with the impact and settle back out
        camera.fov = set.fov * (1 + shake * 0.6);
        camera.updateProjectionMatrix();
      } else if (camera.fov !== set.fov) {
        camera.fov = set.fov;
        camera.updateProjectionMatrix();
      }
      effects.update(dt, sim);
      place.update(dt, new THREE.Vector3(p.x, 0, -p.y));
      renderer.info.reset();
      composer.render(dt);
    },
  };
  return view;
}
