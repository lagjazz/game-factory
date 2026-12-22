// Top-down 3D view of a Td. Do not edit: change game.json instead.
import { makeQuality } from "../core/quality.js";
import { standAll, warmUp } from "../core/warm.js";
import * as THREE from "three";
import { boardOf } from "../core/lightboard.js";
import { BloomEffect, BrightnessContrastEffect, EffectComposer, EffectPass, HueSaturationEffect, KernelSize, RenderPass, SMAAEffect, TiltShiftEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect } from "postprocessing";
import { N8AOPostPass } from "n8ao";
import { levelOf } from "./sim.js";
import { buildScenery } from "./scenery.js";
import { makeEffects } from "./effects.js";
import { makeMood } from "./mood.js";
import { voidBackground } from "./slab.js";
import { AIRS } from "./airs.js";
import { makeWildlife } from "./wildlife.js";
import { makeWarFx } from "../shooter/warfx.js";
import { makeUnits, weathered } from "./units.js";
import { GAIT, dressWith, loadUnits } from "./realunits.js";

const FOCUS = new THREE.Vector3(); // what the camera looks at, for the lights (core/lightboard.js)

const PITCH = THREE.MathUtils.degToRad(43);
const YAW = THREE.MathUtils.degToRad(-32); // looking in from the south-west corner, so two cut sides of the slab show
const TILT = [THREE.MathUtils.degToRad(22), THREE.MathUtils.degToRad(80)]; // how low and how high the player may tilt
const FOV = 36;
const ZOOM = [14, 70]; // the far end is set by fit()
const BARS = 1000; // health bars drawn at once
const SIZE = 0.72; // every tower and enemy is drawn this much smaller than its model: more room, a longer column
const SCALE = [1, 1.1, 1.2].map((k) => k * SIZE);
const burnt = new THREE.Color(0.16, 0.14, 0.13);
const hot = new THREE.Color(2.2, 1.9, 1.7);
const OURS = new THREE.Color(0.8, 0.98, 1.35); // cool grey-blue paint

// each enemy keeps its own lane across the road, so a column reads as separate vehicles (looks only)
export function inLane(e) {
  const lane = e.def.air ? 0 : (((e.id * 0.618034) % 1) - 0.5) * (e.def.size < 0.5 ? 2.6 : 1.3);
  return [e.x - Math.sin(e.yaw) * lane, e.y + Math.cos(e.yaw) * lane];
}

export async function createView(stage, game, first, env, say = () => {}) {
  const mobile = matchMedia("(pointer: coarse)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false, depth: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // not PCFSoft: three.js turns that into this at the first shadow, and every shader built before is built again
  renderer.info.autoReset = false;
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  say("Ground, sky and buildings");
  const ground = await buildScenery(scene, renderer, first, env, mobile, { open: true });
  const { look: light } = ground;
  const lift = (x, y) => ground.groundAt(x, y);
  renderer.toneMappingExposure = light.exposure;
  const backdrop = voidBackground(true);
  scene.background = backdrop.texture;
  scene.fog = new THREE.Fog(light.haze, light.near, light.far);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 400);
  const sun = new THREE.DirectionalLight(light.sun, light.power);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(mobile ? 1024 : 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  const [x0, y0, x1, y1] = ground.slab;
  const span = Math.hypot(x1 - x0, y1 - y0) / 2 + 2;
  Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 140 });
  const [az, el] = [THREE.MathUtils.degToRad(light.from), THREE.MathUtils.degToRad(light.up)];
  sun.position.set((x0 + x1) / 2 + Math.cos(az) * Math.cos(el) * 70, Math.sin(el) * 70, -(y0 + y1) / 2 - Math.sin(az) * Math.cos(el) * 70);
  sun.target.position.set((x0 + x1) / 2, 0, -(y0 + y1) / 2);
  scene.add(sun, sun.target);
  say("Smoke and fire");
  const fx = await makeEffects(scene, env, light, ground);
  const mood = makeMood({ scene, renderer, sun, lighting: env.lighting, game, ground, backdrop, air: (env.paint ?? {}).mood, times: AIRS, centre: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } });
  // earth and stones thrown out, the ring of dust, scorched ground and small fires left: the shooter's, at this scale
  const war = makeWarFx(scene, { map: { cover: [] }, lift, fx, mood, scale: 0.6 });
  const life = makeWildlife(scene, { ...ground, road: ground.roadOff });
  say("Vehicles and soldiers");
  const units = makeUnits(scene, await loadUnits("./assets/units/", dressWith(weathered)));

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
  const barData = new THREE.InstancedBufferAttribute(new Float32Array(BARS * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const barSize = new THREE.InstancedBufferAttribute(new Float32Array(BARS), 1).setUsage(THREE.DynamicDrawUsage);
  barGeo.setAttribute("aBar", barData);
  barGeo.setAttribute("aSize", barSize);
  const bars = new THREE.Mesh(barGeo, new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
    vertexShader: "attribute vec4 aBar; attribute float aSize; varying vec2 vUv; varying float vLife; void main() { vUv = position.xy * 0.5 + 0.5; vLife = aBar.w; vec4 c = modelViewMatrix * vec4(aBar.xyz, 1.0); c.xy += position.xy * vec2(aSize, 0.09); gl_Position = projectionMatrix * c; }",
    fragmentShader: "varying vec2 vUv; varying float vLife; void main() { vec3 on = mix(vec3(0.8, 0.03, 0.01), vec3(0.08, 0.5, 0.03), smoothstep(0.2, 0.7, vLife)); float edge = step(0.1, vUv.y) * step(vUv.y, 0.9); gl_FragColor = vec4(vUv.x < vLife && edge > 0.5 ? on : vec3(0.02), 0.9); }",
  }));
  bars.frustumCulled = false;
  bars.renderOrder = 10;
  scene.add(bars);

  // our guns stand on pale concrete pads and are painted cool grey, so they never melt into the ground
  const pads = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.92, 1.0, 0.18, 8), weathered(new THREE.MeshStandardMaterial({ color: 0xc4beb0, roughness: 0.85 }), { camo: false }), 80);
  pads.castShadow = pads.receiveShadow = true;
  pads.count = 0;
  pads.frustumCulled = false;
  scene.add(pads);
  const padAt = new THREE.Matrix4();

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
  composer.addPass(new EffectPass(camera, new BloomEffect({ intensity: 0.7, luminanceThreshold: 1.0, luminanceSmoothing: 0.2, mipmapBlur: true }), new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), mood.grade, new HueSaturationEffect({ saturation: 0.08 }), new BrightnessContrastEffect({ contrast: 0.08 }), new VignetteEffect({ darkness: 0.34, offset: 0.3 }), new SMAAEffect()));
  if (!mobile) composer.addPass(new EffectPass(camera, new TiltShiftEffect({ offset: 0, focusArea: 0.9, feather: 0.12, kernelSize: KernelSize.VERY_SMALL })));

  const look = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, far: 40 };
  const goal = { ...look };
  // which way the camera looks: the player may turn it all the way round and tilt it within TILT
  const angle = { yaw: YAW, pitch: PITCH };
  let shake = 0;
  const limit = () => {
    goal.x = Math.max(x0, Math.min(x1, goal.x));
    goal.y = Math.max(y0, Math.min(y1, goal.y));
    goal.far = Math.max(ZOOM[0], Math.min(ZOOM[1], goal.far));
  };
  function aim() {
    const across = look.far * Math.cos(angle.pitch);
    camera.position.set(look.x + Math.sin(angle.yaw) * across, look.far * Math.sin(angle.pitch), -look.y + Math.cos(angle.yaw) * across);
    camera.position.y = Math.max(camera.position.y, ground.height(camera.position.x, -camera.position.z) + 2.5); // over the hills round about, not in them
    camera.lookAt(look.x, 0, -look.y);
    if (shake > 0.003) camera.position.add(new THREE.Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, 0));
    camera.updateMatrixWorld();
  }
  // the field fills the screen between the top bar and the toolbar; zooming out shows the whole slab
  const [f0, g0, f1, g1] = game.map.size;
  const fitsAll = (pts, y0s) => pts.every(([x, y, z]) => {
    const v = new THREE.Vector3(x, z, -y).project(camera);
    return Math.abs(v.x) < 0.98 && v.y < 0.9 && v.y > y0s;
  });
  const distanceFor = (pts, y0s) => {
    let [near, far] = [8, 400];
    for (let i = 0; i < 30; i++) {
      look.far = (near + far) / 2;
      aim();
      if (fitsAll(pts, y0s)) far = look.far;
      else near = look.far;
    }
    return far;
  };
  const field = [f0, f1].flatMap((x) => [g0, g1].map((y) => [x, y, 0]));
  const slabCorners = [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [[x, y, 6], [x, y, -7]]));
  function fit() {
    Object.assign(look, { x: (f0 + f1) / 2, y: (g0 + g1) / 2 });
    ZOOM[1] = distanceFor(slabCorners, -0.95) * 1.05;
    Object.assign(look, { x: (f0 + f1) / 2, y: (g0 + g1) / 2 });
    look.far = distanceFor(field, -0.72) * 0.97;
    Object.assign(goal, look);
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
  // fires burning up on the ridge at the back
  const far = [0.2, 0.62].map((k, i) => ({ x: x0 + (x1 - x0) * k, y: y1 + 24 + i * 14, due: i * 0.3 }));

  let warming = false;
  const sharp = renderer.getPixelRatio();
  const quality = navigator.webdriver ? null : makeQuality(); // a slow card gets fewer pixels; the gates look at the full picture
  return {
    renderer, camera, fx, ground, scene,
    /** Before play: one of every vehicle and gun there may be, drawn once under the loading screen (core/warm.js). */
    async warm() {
      warming = true;
      units.begin();
      for (const d of [...Object.values(game.enemies), ...Object.values(game.towers)]) for (const m of [d.model].flat()) units.add(m, { x: 0, y: 0, yaw: 0, color: OURS });
      units.end();
      const took = await warmUp({ renderer, scene, camera, stand: () => standAll(scene), say, canvas: composer.inputBuffer, draw: () => composer.render(0.016) });
      warming = false;
      return took;
    },
    onFrame(cb) {
      let last = performance.now();
      renderer.setAnimationLoop((now) => {
        if (warming) return void (last = now);
        const less = quality?.frame((now - last) / 1000);
        if (less) {
          renderer.setPixelRatio(sharp * less.scale);
          resize();
        }
        cb(Math.min(0.1, Math.max(0, (now - last) / 1000)));
        last = now;
      });
    },
    pick(px, py) {
      ray.setFromCamera(new THREE.Vector2((px / innerWidth) * 2 - 1, 1 - (py / innerHeight) * 2), camera);
      const [hit] = ray.intersectObject(ground.floor, false);
      const p = hit?.point ?? ray.ray.intersectPlane(flat, new THREE.Vector3());
      return p ? [p.x, -p.z] : null;
    },
    toScreen(x, y, z = 0) {
      const v = new THREE.Vector3(x, z, -y).project(camera);
      return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
    },
    pan(dx, dy) {
      // right and forward on the screen, on the ground
      goal.x += Math.cos(angle.yaw) * dx - Math.sin(angle.yaw) * dy;
      goal.y += Math.sin(angle.yaw) * dx + Math.cos(angle.yaw) * dy;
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
    /** Turn the view round the point it looks at (yaw, radians) and tilt it (pitch, radians, kept within TILT). */
    turn(yaw, pitch = 0) {
      angle.yaw -= yaw;
      angle.pitch = Math.max(TILT[0], Math.min(TILT[1], angle.pitch + pitch));
      aim();
    },
    /** Back to the view the level starts with. */
    straighten() {
      Object.assign(angle, { yaw: YAW, pitch: PITCH });
      aim();
    },
    /** A perfect win: gold fireworks over (x, y) for some seconds, with the camera turned to them. */
    celebrate(x, y, bursts = 9) {
      this.aim(x, y, 34);
      for (let i = 0; i < bursts; i++) setTimeout(() => fx.firework(x + (Math.random() - 0.5) * 12, y + (Math.random() - 0.5) * 8, 9 + Math.random() * 6), i * 550 + Math.random() * 250);
    },
    // look at a point on the ground from far metres away (gf web-shot)
    aim(x, y, far = goal.far) {
      Object.assign(goal, { x, y, far });
      limit();
      Object.assign(look, goal);
    },
    event(e) {
      if (e.type === "shot") {
        const from = e.weapon === "flak" ? [e.from[0], e.from[1], 2 * SIZE] : e.weapon === "bullet" ? [e.from[0], e.from[1], SIZE] : e.from;
        fx.muzzle(from, e.tower.yaw, e.weapon);
        if (e.weapon !== "bullet" || Math.random() < 0.15) mood.flash(from, e.weapon === "bullet" ? 0.3 : 0.6, 0xffc070);
        if (e.weapon === "flak" || (e.weapon === "bullet" && Math.random() < 0.6)) fx.tracer(from, e.to, e.weapon);
      }
      if (e.type === "boom") {
        fx.boom(e.at, e.weapon === "flak" ? 0.7 : e.r);
        if (e.weapon !== "flak" && e.at[2] < 2) war.boom(e.at, e.r, e.weapon === "strike" ? 14 : 4);
        mood.flash(e.at, e.weapon === "flak" ? 0.8 : e.r);
        if (e.r > 2) shake = Math.max(shake, e.weapon === "strike" ? 0.9 : 0.16);
      }
      if (e.type === "kill") {
        const { z, yaw, def } = e.e;
        const [x, y] = inLane(e.e);
        const man = def.size !== undefined && def.size < 0.5;
        if (!man && !def.air) war.boom([x, y, z], def.size > 1 ? 2.2 : 1.5, 8);
        if (!man) (fx.boom([x, y, z], def.size > 1 ? 2.2 : 1.5), mood.flash([x, y, z], 2));
        wrecks.push({ model: e.e.model, x, y, z, yaw, t: 0, man, air: !!def.air, spin: e.e.phase, big: def.scale ?? 1 });
        if (e.e.boss) (shake = Math.max(shake, 1), fx.boom([x, y, z + 1], 3.2), mood.flash([x, y, z + 1], 3));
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
      war.clear();
      mood.reset();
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
        const [ex, ey] = inLane(e);
        const float = e.model === "hover" ? 0.35 + Math.sin(t * 2.3 + e.phase * 6) * 0.08 : e.model === "walker" ? Math.abs(Math.sin((t * 9 + e.phase * 6) * GAIT)) * 0.07 : 0; // rides on its thrusters; the spider bobs with each set of legs that steps
        units.add(e.model, { x: ex, y: ey, z: lift(ex, ey) + e.z + float + (air ? Math.sin(t * 1.6 + e.phase * 6) * 0.2 : 0), yaw: e.yaw, scale: (air ? 0.72 : 1) * (e.def.scale ?? 1) * SIZE, spin: t, stride: t * 9 + e.phase * 6, roll: air ? Math.sin(t + e.phase * 6) * 0.06 + 1e-4 : 0, nose: air ? -0.13 : 0, color: lit > 0 ? hot : undefined });
        if (dusty && !air && e.def.size >= 0.5 && Math.random() < 0.25) fx.dust(ex - Math.cos(e.yaw) * 1.3, ey - Math.sin(e.yaw) * 1.3);
        if (e.hp < e.max && nBars < BARS) {
          barData.setXYZW(nBars, ex, lift(ex, ey) + e.z + (air ? 1.9 : (e.def.size < 0.5 ? 2 : 2.2) * SIZE * (e.def.scale ?? 1)), -ey, e.hp / e.max);
          barSize.setX(nBars++, (e.def.size < 0.5 ? 0.45 : 0.9) * 0.8);
        }
      }
      ground.fires.forEach((f, i) => {
        if (i < 3) mood.fire(f, f.x, f.y, f.z, 0.7 + 0.2 * Math.sin(t * 7 + i * 2)); // only a few lights: the pool is shared with the battle
        if (dt > 0 && Math.random() < 0.3) fx.burn(f.x, f.y, f.z, 0.9);
      });
      for (const w of wrecks) {
        w.t += dt;
        if (w.air && w.z > 0.2) {
          w.z = Math.max(0.2, w.z - dt * (2 + w.t * 7));
          w.x += Math.cos(w.yaw) * dt * 2;
          w.y += Math.sin(w.yaw) * dt * 2;
          w.yaw += dt * 5;
          if (w.z <= 0.2) fx.boom([w.x, w.y, 0], 2);
        }
        if (!w.man && w.t < 8) mood.fire(w, w.x, w.y, Math.max(0, w.z), Math.max(0.15, 1 - w.t / 7));
        if (dt > 0 && !w.man && w.t < 8 && Math.random() < 0.2) fx.burn(w.x, w.y, Math.max(0, w.z), Math.max(0.15, 1 - w.t / 7));
        const sink = Math.max(0, w.t - (w.man ? 1.5 : 8)) * 0.4;
        const fall = w.man ? -Math.min(1.5, w.t * 6) : 0;
        units.add(w.model, { x: w.x, y: w.y, z: lift(w.x, w.y) + w.z - sink, yaw: w.yaw, aim: w.yaw + 0.5, scale: (w.air ? 0.72 : 1) * (w.big ?? 1) * SIZE, spin: w.air && w.z > 0.2 ? t * 0.3 : 0, roll: w.air ? 0.3 : 1e-4, nose: w.man ? -fall : 0, color: w.man ? undefined : burnt });
      }
      wrecks = wrecks.filter((w) => w.t < (w.man ? 3.5 : 12));
      pads.count = 0;
      for (const w of sim.towers) {
        units.add(w.def.model, { x: w.x, y: w.y, z: lift(w.x, w.y) + 0.16, yaw: 0, aim: w.yaw, recoil: w.recoil, scale: SCALE[w.level] ?? 1.25 * SIZE, color: OURS });
        if (pads.count < pads.instanceMatrix.count) pads.setMatrixAt(pads.count++, padAt.makeTranslation(w.x, lift(w.x, w.y) + 0.08, -w.y));
      }
      pads.instanceMatrix.needsUpdate = true;

      // what the player is about to do
      ring.visible = disc.visible = square.visible = blind.visible = false;
      const show = (x, y, r, color, min = 0) => {
        for (const o of [ring, disc]) {
          o.visible = true;
          o.position.set(x, lift(x, y) + 0.06, -y);
          o.scale.setScalar(r);
          o.material.color.set(color);
        }
        blind.visible = min > 0;
        blind.position.set(x, lift(x, y) + 0.06, -y);
        blind.scale.setScalar(min || 1);
      };
      ground.grid(sim, !!ui.placing);
      if (ui.placing && ui.hover) {
        const [x, y] = sim.cellAt(...ui.hover);
        const bad = sim.whyNot(x, y);
        const s = levelOf(game.towers[ui.placing], 0);
        show(x, y, s.range, bad ? 0xff5040 : 0xbfe6ff, s.minRange);
        square.visible = true;
        square.position.set(x, lift(x, y) + 0.07, -y);
        square.material.color.set(bad ? 0xff3322 : 0x66ff88);
        if (!bad) units.add(game.towers[ui.placing].model, { x, y, z: lift(x, y), yaw: 0, aim: sim.yawToRoad(x, y) });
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
        shells.setMatrixAt(n++, m.makeTranslation(s.x, s.z + lift(s.x, s.y), -s.y));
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
          fx.plume(f.x, f.y, 0);
        }
      }
      mood.update(dt, sim, sim.towers);
      ground.update(dt);
      fx.update(dt);
      war.update(dt);
      life.update(dt, mood.lamps);
      boardOf(scene).settle(FOCUS.set(look.x, 0, -look.y));
      renderer.info.reset();
      composer.render(real);
    },
  };
}
