// Top-down 3D view of a Td. Do not edit: change game.json instead.
import * as THREE from "three";
import { BloomEffect, BrightnessContrastEffect, EffectComposer, EffectPass, HueSaturationEffect, RenderPass, SMAAEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect } from "postprocessing";
import { N8AOPostPass } from "n8ao";
import { levelOf } from "./sim.js";
import { buildScenery } from "./scenery.js";
import { makeEffects } from "./effects.js";
import { makeUnits } from "./units.js";

const PITCH = THREE.MathUtils.degToRad(54);
const FOV = 36;
const ZOOM = [18, 70];
const SCALE = [1, 1.1, 1.2];
const burnt = new THREE.Color(0.16, 0.14, 0.13);
const hot = new THREE.Color(2.2, 1.9, 1.7);

export async function createView(stage, game, first, env) {
  const mobile = matchMedia("(pointer: coarse)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false, depth: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  const ground = await buildScenery(scene, renderer, first, env, mobile);
  const { look: light } = ground;
  renderer.toneMappingExposure = light.exposure;
  scene.background = new THREE.Color(light.haze);
  scene.fog = new THREE.Fog(light.haze, light.near, light.far);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 220);
  const sun = new THREE.DirectionalLight(light.sun, light.power);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(mobile ? 1024 : 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  const [x0, y0, x1, y1] = game.map.size;
  const span = Math.max(x1 - x0, y1 - y0) / 2 + 6;
  Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 140 });
  const [az, el] = [THREE.MathUtils.degToRad(light.from), THREE.MathUtils.degToRad(light.up)];
  sun.position.set((x0 + x1) / 2 + Math.cos(az) * Math.cos(el) * 70, Math.sin(el) * 70, -(y0 + y1) / 2 - Math.sin(az) * Math.cos(el) * 70);
  sun.target.position.set((x0 + x1) / 2, 0, -(y0 + y1) / 2);
  scene.add(sun, sun.target);
  const fx = await makeEffects(scene, env, light, ground);
  const units = makeUnits(scene);

  // range ring and the cell under the finger
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false }));
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.13, depthWrite: false }));
  const blind = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff8a5c, transparent: true, opacity: 0.8, depthTest: false }));
  const square = new THREE.Mesh(new THREE.PlaneGeometry(game.map.cell, game.map.cell).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false }));
  ring.renderOrder = blind.renderOrder = 9;
  scene.add(ring, disc, blind, square);

  // health bars: one draw call
  const barGeo = new THREE.InstancedBufferGeometry();
  barGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  barGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const barData = new THREE.InstancedBufferAttribute(new Float32Array(400 * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const barSize = new THREE.InstancedBufferAttribute(new Float32Array(400), 1).setUsage(THREE.DynamicDrawUsage);
  barGeo.setAttribute("aBar", barData);
  barGeo.setAttribute("aSize", barSize);
  const bars = new THREE.Mesh(barGeo, new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
    vertexShader: "attribute vec4 aBar; attribute float aSize; varying vec2 vUv; varying float vLife; void main() { vUv = position.xy * 0.5 + 0.5; vLife = aBar.w; vec4 c = modelViewMatrix * vec4(aBar.xyz, 1.0); c.xy += position.xy * vec2(aSize, 0.11); gl_Position = projectionMatrix * c; }",
    fragmentShader: "varying vec2 vUv; varying float vLife; void main() { vec3 on = mix(vec3(0.8, 0.03, 0.01), vec3(0.08, 0.5, 0.03), smoothstep(0.2, 0.7, vLife)); float edge = step(0.1, vUv.y) * step(vUv.y, 0.9); gl_FragColor = vec4(vUv.x < vLife && edge > 0.5 ? on : vec3(0.02), 0.9); }",
  }));
  bars.frustumCulled = false;
  bars.renderOrder = 10;
  scene.add(bars);

  const shellGeo = new THREE.SphereGeometry(0.16, 8, 6);
  const shells = new THREE.InstancedMesh(shellGeo, new THREE.MeshStandardMaterial({ color: 0x1c1c1a }), 200);
  shells.frustumCulled = false;
  shells.castShadow = true;
  scene.add(shells);

  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  composer.addPass(new RenderPass(scene, camera));
  if (!mobile) {
    const ao = new N8AOPostPass(scene, camera);
    Object.assign(ao.configuration, { aoRadius: 1.6, distanceFalloff: 1, intensity: 2.4, halfRes: true, gammaCorrection: false });
    composer.addPass(ao);
  }
  composer.addPass(new EffectPass(camera, new BloomEffect({ intensity: 0.7, luminanceThreshold: 1.0, luminanceSmoothing: 0.2, mipmapBlur: true }), new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), new HueSaturationEffect({ saturation: -0.08 }), new BrightnessContrastEffect({ contrast: 0.08 }), new VignetteEffect({ darkness: 0.4, offset: 0.3 }), new SMAAEffect()));

  const look = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, far: 40 };
  const goal = { ...look };
  let shake = 0;
  const limit = () => {
    goal.x = Math.max(x0, Math.min(x1, goal.x));
    goal.y = Math.max(y0, Math.min(y1, goal.y));
    goal.far = Math.max(ZOOM[0], Math.min(ZOOM[1], goal.far));
  };
  function aim() {
    camera.position.set(look.x, look.far * Math.sin(PITCH), -look.y + look.far * Math.cos(PITCH));
    camera.lookAt(look.x, 0, -look.y);
    if (shake > 0.003) camera.position.add(new THREE.Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, 0));
    camera.updateMatrixWorld();
  }
  // the whole field, as large as it fits above the toolbar
  function fit() {
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    goal.far = Math.max(((x1 - x0) / 2 + 4) / (tan * camera.aspect), ((y1 - y0) / 2) * Math.sin(PITCH) / tan) * 1.12;
    Object.assign(goal, { x: (x0 + x1) / 2, y: (y0 + y1) / 2 - 1.5 });
    limit();
    Object.assign(look, goal);
    aim();
  }
  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  addEventListener("resize", () => (resize(), fit()));
  resize();
  fit();

  const ray = new THREE.Raycaster();
  const flat = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let wrecks = [];
  const flash = new Map(); // enemy id -> seconds of white
  let hpWas = new Map();
  let trailDue = 0;
  // towns burning somewhere behind the hills
  const far = [0.18, 0.55, 0.86].map((k, i) => ({ x: x0 - 12 + (x1 - x0 + 24) * k, y: y1 + 17 + (i % 2) * 5, due: i * 0.3 }));

  return {
    renderer, camera, fx,
    onFrame(cb) {
      let last = performance.now();
      renderer.setAnimationLoop((now) => {
        cb(Math.min(0.1, Math.max(0, (now - last) / 1000)));
        last = now;
      });
    },
    pick(px, py) {
      ray.setFromCamera(new THREE.Vector2((px / innerWidth) * 2 - 1, 1 - (py / innerHeight) * 2), camera);
      const hit = ray.ray.intersectPlane(flat, new THREE.Vector3());
      return hit ? [hit.x, -hit.z] : null;
    },
    toScreen(x, y, z = 0) {
      const v = new THREE.Vector3(x, z, -y).project(camera);
      return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
    },
    pan(dx, dy) {
      goal.x += dx;
      goal.y += dy;
      limit();
    },
    drag(from, to) {
      const a = this.pick(...from);
      const b = this.pick(...to);
      if (!a || !b) return;
      goal.x += a[0] - b[0];
      goal.y += a[1] - b[1];
      limit();
      Object.assign(look, goal);
      aim();
    },
    // 0 close to the ground, 1 high up
    distance: () => Math.max(0, Math.min(1, (look.far - ZOOM[0]) / (ZOOM[1] - ZOOM[0]))),
    fires: () => wrecks.filter((w) => !w.man).length,
    zoom(k) {
      goal.far *= k;
      limit();
    },
    event(e) {
      if (e.type === "shot") {
        const from = e.weapon === "flak" ? [e.from[0], e.from[1], 2] : e.weapon === "bullet" ? [e.from[0], e.from[1], 1] : e.from;
        fx.muzzle(from, e.tower.yaw, e.weapon);
        if (e.weapon === "flak" || (e.weapon === "bullet" && Math.random() < 0.6)) fx.tracer(from, e.to, e.weapon);
      }
      if (e.type === "boom") {
        fx.boom(e.at, e.weapon === "flak" ? 0.7 : e.r);
        if (e.r > 2) shake = Math.max(shake, e.weapon === "strike" ? 0.9 : 0.16);
      }
      if (e.type === "kill") {
        const { x, y, z, yaw, def } = e.e;
        const man = def.size !== undefined && def.size < 0.5;
        if (!man) fx.boom([x, y, z], def.size > 1 ? 2.2 : 1.5);
        wrecks.push({ model: def.model, x, y, z, yaw, t: 0, man, air: !!def.air, spin: e.e.phase });
        if (wrecks.length > 60) wrecks.shift();
      }
      if (e.type === "leak") shake = Math.max(shake, 0.5);
      if (e.type === "build") ground.clearCell(e.tower.x, e.tower.y);
      if (e.type === "sell") ground.growCell(e.tower.x, e.tower.y);
      if (e.type === "build" || e.type === "sell") for (let i = 0; i < 10; i++) fx.dust(e.tower.x + Math.random() * 2 - 1, e.tower.y + Math.random() * 2 - 1);
    },
    reset() {
      wrecks = [];
      hpWas = new Map();
      flash.clear();
      fx.clear();
      ground.growAll();
    },
    // ui: {placing, hover: [x, y], selected, striking}; dt is game time, real is wall time
    draw(sim, dt, real, ui) {
      const ease = 1 - Math.exp(-real * 12);
      for (const k of ["x", "y", "far"]) look[k] += (goal[k] - look[k]) * ease;
      shake *= Math.exp(-7 * real);
      aim();

      units.begin();
      let nBars = 0;
      const t = sim.time;
      const dusty = dt > 0 && Math.random() < 0.5;
      for (const e of sim.enemies) {
        const was = hpWas.get(e.id) ?? e.max;
        if (e.hp < was - e.max * 0.04) flash.set(e.id, 0.07);
        hpWas.set(e.id, e.hp);
        const lit = flash.get(e.id) ?? 0;
        if (lit > 0) flash.set(e.id, lit - dt);
        const air = e.def.air;
        units.add(e.def.model, { x: e.x, y: e.y, z: e.z + (air ? Math.sin(t * 1.6 + e.phase * 6) * 0.2 : 0), yaw: e.yaw, scale: air ? 0.72 : 1, spin: t, stride: t * 9 + e.phase * 6, roll: air ? Math.sin(t + e.phase * 6) * 0.06 + 1e-4 : 0, nose: air ? -0.13 : 0, color: lit > 0 ? hot : undefined });
        if (dusty && !air && e.def.size >= 0.5 && Math.random() < 0.25) fx.dust(e.x - Math.cos(e.yaw) * 1.3, e.y - Math.sin(e.yaw) * 1.3);
        if (e.hp < e.max && nBars < 400) {
          barData.setXYZW(nBars, e.x, e.z + (air ? 1.9 : e.def.size < 0.5 ? 2 : 2.2), -e.y, e.hp / e.max);
          barSize.setX(nBars++, e.def.size < 0.5 ? 0.45 : 0.9);
        }
      }
      for (const w of wrecks) {
        w.t += dt;
        if (w.air && w.z > 0.2) {
          w.z = Math.max(0.2, w.z - dt * (2 + w.t * 7));
          w.x += Math.cos(w.yaw) * dt * 2;
          w.y += Math.sin(w.yaw) * dt * 2;
          w.yaw += dt * 5;
          if (w.z <= 0.2) fx.boom([w.x, w.y, 0], 2);
        }
        if (dt > 0 && !w.man && w.t < 8 && Math.random() < 0.2) fx.burn(w.x, w.y, Math.max(0, w.z), Math.max(0.15, 1 - w.t / 7));
        const sink = Math.max(0, w.t - (w.man ? 1.5 : 8)) * 0.4;
        const fall = w.man ? -Math.min(1.5, w.t * 6) : 0;
        units.add(w.model, { x: w.x, y: w.y, z: w.z - sink, yaw: w.yaw, aim: w.yaw + 0.5, scale: w.air ? 0.72 : 1, spin: w.air && w.z > 0.2 ? t * 0.3 : 0, roll: w.air ? 0.3 : 1e-4, nose: w.man ? -fall : 0, color: w.man ? undefined : burnt });
      }
      wrecks = wrecks.filter((w) => w.t < (w.man ? 3.5 : 12));
      for (const w of sim.towers) units.add(w.def.model, { x: w.x, y: w.y, yaw: 0, aim: w.yaw, recoil: w.recoil, scale: SCALE[w.level] ?? 1.25 });

      // what the player is about to do
      ring.visible = disc.visible = square.visible = blind.visible = false;
      const show = (x, y, r, color, min = 0) => {
        for (const o of [ring, disc]) {
          o.visible = true;
          o.position.set(x, 0.06, -y);
          o.scale.setScalar(r);
          o.material.color.set(color);
        }
        blind.visible = min > 0;
        blind.position.set(x, 0.06, -y);
        blind.scale.setScalar(min || 1);
      };
      ground.grid(sim, !!ui.placing);
      if (ui.placing && ui.hover) {
        const [x, y] = sim.cellAt(...ui.hover);
        const bad = sim.whyNot(x, y);
        const s = levelOf(game.towers[ui.placing], 0);
        show(x, y, s.range, bad ? 0xff5040 : 0xbfe6ff, s.minRange);
        square.visible = true;
        square.position.set(x, 0.07, -y);
        square.material.color.set(bad ? 0xff3322 : 0x66ff88);
        if (!bad) units.add(game.towers[ui.placing].model, { x, y, yaw: 0, aim: sim.yawToRoad(x, y) });
      } else if (ui.striking && ui.hover) show(...ui.hover, game.strike.radius, 0xff5533);
      else if (ui.selected) {
        const s = levelOf(ui.selected.def, ui.selected.level);
        show(ui.selected.x, ui.selected.y, s.range, 0xbfe6ff, s.minRange);
      }
      for (const s of sim.strikes) if (!ring.visible) show(s.x, s.y, game.strike.radius * (1 - 0.15 * Math.sin(t * 20)), 0xff3322);
      units.end();

      const m = new THREE.Matrix4();
      let n = 0;
      trailDue -= dt;
      const smoke = trailDue <= 0 && dt > 0;
      if (smoke) trailDue = 0.022;
      for (const s of sim.shots) {
        if (n >= 200) break;
        shells.setMatrixAt(n++, m.makeTranslation(s.x, s.z, -s.y));
        if (smoke) fx.trail(s.x, s.y, s.z, s.weapon === "missile");
      }
      shells.count = n;
      shells.instanceMatrix.needsUpdate = true;
      barGeo.instanceCount = nBars;
      barData.needsUpdate = barSize.needsUpdate = true;

      for (const f of far) {
        f.due -= dt;
        if (dt > 0 && f.due <= 0) {
          f.due = 0.55;
          fx.plume(f.x, f.y, ground.height(f.x, f.y));
        }
      }
      ground.update(dt);
      fx.update(dt);
      renderer.info.reset();
      composer.render(real);
    },
  };
}
