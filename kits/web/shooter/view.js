// The shooter seen from above: the tower defence battlefield (ground, ruins, light, smoke) with soldiers,
// cover, lasers, tracers and grenades on it, and a camera that follows the player. Do not edit: change game.json instead.
import * as THREE from "three";
import { boardOf } from "../core/lightboard.js";
import { BloomEffect, BrightnessContrastEffect, EffectComposer, EffectPass, HueSaturationEffect, RenderPass, SMAAEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect } from "postprocessing";
import { N8AOPostPass } from "n8ao";
import { buildScenery } from "../td/scenery.js";
import { makeEffects } from "../td/effects.js";
import { makeMood } from "../td/mood.js";
import { voidBackground } from "../td/slab.js";
import { makeUnits, weathered } from "../td/units.js";
import { dressWith, loadUnits } from "../td/realunits.js";
import { HIGH, LOW, THICK } from "./map.js";
import { feel } from "./feel.js";
import { makeQuality } from "../core/quality.js";
import { standAll, warmUp } from "../core/warm.js";
import { makeAmbience } from "./ambience.js";
import { makeGunFx } from "./gunfx.js";
import { makeWarFx } from "./warfx.js";
import { FUSE, MUZZLE } from "./sim.js";
import { makeSoldiers } from "./soldiers.js";
import { loadTroops, makeTroop } from "./troops.js";
import { loadProps, alongSegment, under } from "./props.js";
import { buildTown, cutaway, cutDepth, occludersOf, setCuts, tagCut } from "./townview.js";
import { CutPlan } from "./cutplan.js";
import { openRiver } from "./placesview.js";
import { skyOver } from "./skies.js";
import { makeGearView } from "./gearview.js";
import { coatTown } from "./coat.js";
import { SightShade } from "./fog.js";
import { Reveal } from "./reveal.js";
import { loadTownKit } from "./townkit.js";
import { aimXray, buildPort, dryLand } from "./portview.js";
import { buildWorksView, lookOf, worksGround } from "./worksview.js";
import { makeWorksThings } from "./worksthings.js";
import { loadMechs, makeMech, makeMechView } from "./mechview.js";

const BLOWS = new Set(["stomp", "burst", "slag", "roots", "blow"]); // arts.js
const FOCUS = new THREE.Vector3(); // what the camera looks at, for the lights (core/lightboard.js)

const PITCH = THREE.MathUtils.degToRad(58);
const FOV = 38;
const ZOOM = [14, 34];
const LEAD = 0.3; // the camera looks this share of the way towards the aim
const LASER = { us: new THREE.Color(0.2, 2.6, 1.4), them: new THREE.Color(3.2, 0.12, 0.08), lock: new THREE.Color(5, 0.2, 0.1), heal: new THREE.Color(0.3, 3, 0.9), rail: new THREE.Color(1.2, 3.4, 7) };
const TRACE = { us: new THREE.Color(5, 3.4, 1.2), them: new THREE.Color(5.5, 1.3, 0.45) }; // tracer rounds, ours yellow, theirs red
const DOT = new THREE.Color(6, 0.35, 0.2); // where our laser lands
const BEAM = 3; // metres of laser out of the muzzle, unless the gun says otherwise (a sniper's runs far)
const BEAM_WIDTH = 0.009; // a thread of light: the bloom makes it look thicker than it is
const TRACER = 0.5; // metres of light per bullet: a short streak, a run of them shows the burst

export async function createView(stage, game, sim, env, say = () => {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false, depth: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // not PCFSoft: three.js turns that into this at the first shadow, and every shader built before is built again
  renderer.info.autoReset = false;
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  say("Ground, sky and buildings");
  // the battlefield is drawn as the tower defence draws it; it only needs the map
  const stand = { game: { map: game.map }, ends: [], roads: [], cellAt: (x, y) => [Math.round(x / 2) * 2, Math.round(y / 2) * 2] };
  const inWorks = Boolean(game.map.works); // rooms and decks from a plan: their own ground, light and air (looks.js)
  const ground = inWorks ? await worksGround(scene, renderer, game.map, env) : await buildScenery(scene, renderer, stand, env, false, { props: false });
  const sky = inWorks ? { wet: 0, sky: 0x101418, air: lookOf(game.map).air } : skyOver(env.lighting, game.map.theme);
  const light = { ...ground.look, ...sky?.light };
  const lift = (x, y) => ground.groundAt(x, y);
  openRiver(scene, renderer, game.map.town?.water ?? []); // before anything but the ground is there
  renderer.toneMappingExposure = light.exposure;
  const backdrop = voidBackground();
  scene.background = backdrop.texture;
  scene.fog = new THREE.Fog(light.haze, light.near * 0.6, light.far);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 300);
  const sun = new THREE.DirectionalLight(light.sun, light.power);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 160 });
  const [az, el] = [THREE.MathUtils.degToRad(light.from), THREE.MathUtils.degToRad(light.up)];
  const sunFrom = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), -Math.sin(az) * Math.cos(el)).multiplyScalar(70);
  scene.add(sun, sun.target);
  say("Smoke and fire");
  const fx = await makeEffects(scene, env, light, ground);
  const hooks = {}; // onTink(kind, at): a case rings on the ground
  const gunfx = makeGunFx(scene, fx, (x, y) => ground.groundAt(x, y), hooks);
  const [x0, y0, x1, y1] = ground.slab;
  const mood = makeMood({ scene, renderer, sun, lighting: env.lighting, game: { waves: [0] }, ground, backdrop, air: sky?.air, centre: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } });
  const war = makeWarFx(scene, { map: game.map, lift, fx, mood });
  const ambience = inWorks ? { update() {} } : makeAmbience(scene, { map: game.map, lift, war, mood, sky: sky });
  say("Vehicles and soldiers");
  const units = makeUnits(scene, await loadUnits("./assets/units/", dressWith(weathered)));
  const troops = await loadTroops(game);
  const mechKits = await loadMechs(game);
  const mechs = makeMechView(scene, mechKits, { lift, fx });
  const soldiers = makeSoldiers(scene, troops);

  const wild = new Set();
  scene.traverse((o) => o.isMesh && wild.add(o)); // the theme's own ground and plants carry their snow or sand already
  // ---- cover: concrete barriers (low) and walls (high), one box each ----
  const concrete = weathered(new THREE.MeshStandardMaterial({ color: 0xa9a39a, roughness: 0.92 }), { camo: false });
  const brick = cutaway(weathered(new THREE.MeshStandardMaterial({ color: 0x8a7462, roughness: 0.95 }), { camo: false }));
  const kit = game.map.town ? await loadTownKit("./assets/town/") : null;
  const models = await loadProps("./assets/props/"); // detailed models where there are some (shooter_props.json)
  if (!inWorks) buildTown(scene, game.map, lift, (m) => weathered(m, { camo: false }), kit, models, sky);
  if (game.map.port) buildPort(scene, game.map, lift, models); // containers, the sea, the ship, the cranes
  // what can hide the player: whole buildings and lone high walls, cut open by cutplan.js
  const occluders = occludersOf(game.map);
  const xrayAt = new THREE.Vector3();
  const cuts = new CutPlan(occluders.list);
  if (window.__gf) window.__gf.cuts = cuts; // for the browser checks: how far each building is cut, frame by frame
  for (const w of sim.solids.walls) {
    if (w.kind !== "low" && w.kind !== "high") continue; // a town's walls, sills, cars: townview.js
    const len = Math.hypot(w.bx - w.ax, w.by - w.ay);
    const [mx, my] = [(w.ax + w.bx) / 2, (w.ay + w.by) / 2];
    const base = Math.min(lift(w.ax, w.ay), lift(w.bx, w.by), lift(mx, my)) - 0.05;
    if (w.low && models?.has("barrier")) {
      const m = models.pick("barrier", mx * 3 + my);
      models.put(m, alongSegment("barrier", w.ax, w.ay, w.bx, w.by, m.size, LOW, THICK), (x, y) => Math.min(lift(x, y), base + 0.05) - 0.05);
      continue;
    }
    const mesh = new THREE.Mesh(w.low ? barrier(len) : tagCut(new THREE.BoxGeometry(len, HIGH, THICK), occluders.at(mx, my), base), w.low ? concrete : brick);
    if (!w.low) mesh.customDepthMaterial = cutDepth("squash");
    mesh.position.set(mx, base + (w.low ? 0 : HIGH / 2), -my);
    mesh.rotation.y = Math.atan2(w.by - w.ay, w.bx - w.ax);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  }
  const works = inWorks ? buildWorksView(scene, game.map, () => sim, { models, lift }) : null;
  models?.build(scene);
  if (!inWorks) coatTown(scene, game.map.theme, wild);
  const things = makeWorksThings(scene, game.map, { lift, fx, guns: troops.guns });
  const gear = makeGearView(scene, { lift, fx, models });
  const rails = []; // the streak a rail gun leaves in the air: {a, b, t}
  // supply crates and the way out
  const crates = sim.supplies.map((c) => {
    const box = models?.has("supply") ? models.copy("supply", 1.0) : new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.6, 0.6).translate(0, 0.3, 0), weathered(new THREE.MeshStandardMaterial({ color: 0x4f5a3a, roughness: 0.8 })));
    box.position.set(c.x, lift(c.x, c.y), -c.y);
    box.rotation.y = c.x * 1.7 + c.y;
    box.castShadow = true;
    const tag = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.9, 32).rotateX(-Math.PI / 2), glow(new THREE.Color(0.3, 2.2, 0.8)));
    tag.position.set(c.x, lift(c.x, c.y) + 0.05, -c.y);
    scene.add(box, tag);
    return { c, box, tag };
  });
  // guns lying on the way: a long case with a yellow ring
  const cases = sim.arms.map((a) => {
    const box = models?.has("case") ? models.copy("case", 1.3) : new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.35, 0.45).translate(0, 0.18, 0), weathered(new THREE.MeshStandardMaterial({ color: 0x3b3f36, roughness: 0.7, metalness: 0.2 })));
    box.position.set(a.x, lift(a.x, a.y), -a.y);
    box.rotation.y = a.x * 1.3 + a.y;
    box.castShadow = true;
    const tag = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.0, 32).rotateX(-Math.PI / 2), glow(new THREE.Color(2.6, 1.9, 0.3)));
    tag.position.set(a.x, lift(a.x, a.y) + 0.05, -a.y);
    scene.add(box, tag);
    return { a, box, tag };
  });
  // the intel case (operation mode): a small briefcase with a violet ring and a beacon, deep in enemy ground
  const intel = sim.intel ? (() => {
    const { x, y } = sim.intel;
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 0.16).translate(0, 0.21, 0), weathered(new THREE.MeshStandardMaterial({ color: 0x2a2320, roughness: 0.45, metalness: 0.3 })));
    box.position.set(x, lift(x, y), -y);
    box.rotation.y = x * 0.7;
    box.castShadow = true;
    const tag = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.85, 32).rotateX(-Math.PI / 2), glow(new THREE.Color(1.6, 0.5, 2.6)));
    tag.position.set(x, lift(x, y) + 0.05, -y);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 7, 8, 1, true).translate(0, 3.5, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 0.4, 2.2), transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false }));
    beam.position.copy(box.position);
    scene.add(box, tag, beam);
    return { box, tag, beam };
  })() : null;
  const exit = game.exit ? new THREE.Mesh(new THREE.CylinderGeometry(game.exit[2] ?? 3, game.exit[2] ?? 3, 6, 48, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.6, 0.9), transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })) : null;
  if (exit) {
    exit.position.set(game.exit[0], lift(game.exit[0], game.exit[1]) + 3, -game.exit[1]);
    exit.visible = false;
    scene.add(exit);
  }

  // ---- lasers and tracers: thin glowing boxes, one draw call each ----
  const beam = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0, 0);
  const lasers = new THREE.InstancedMesh(beam, glow(new THREE.Color(1, 1, 1), 0.85), 64);
  const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), glow(new THREE.Color(1, 1, 1)), 64);
  const traces = new THREE.InstancedMesh(beam, glow(new THREE.Color(1, 1, 1)), 400);
  for (const m of [lasers, dots, traces]) {
    m.frustumCulled = false;
    m.count = 0;
    scene.add(m);
  }
  // under each foe in reach: red if a shot from our gun would reach him, grey if a wall stands between
  const marks = new THREE.InstancedMesh(new THREE.RingGeometry(0.42, 0.56, 40).rotateX(-Math.PI / 2), glow(new THREE.Color(1, 1, 1), 0.9), 48);
  const MARK = { open: new THREE.Color(3.2, 0.25, 0.12), shut: new THREE.Color(0.9, 0.95, 1.05) };
  marks.frustumCulled = false;
  marks.count = 0;
  scene.add(marks);
  // a shout: a red ring spreading from the one who found us
  const calls = [];
  const shouts = new THREE.InstancedMesh(new THREE.RingGeometry(0.985, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 16);
  const SHOUT = new THREE.Color(1.3, 0.2, 0.08);
  for (const m of [shouts]) {
    m.frustumCulled = false;
    m.count = 0;
    scene.add(m);
  }
  const nades = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshStandardMaterial({ color: 0x22251c, roughness: 0.6 }), 32);
  const blinks = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 6, 4), glow(new THREE.Color(4, 0.3, 0.2)), 32);
  // where a grenade will land: an arc and a ring the size of its blast
  const arc = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 6, 4), glow(new THREE.Color(2.5, 1.6, 0.6)), 40);
  const blast = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 64).rotateX(-Math.PI / 2), glow(new THREE.Color(2.6, 0.6, 0.2), 0.8));
  const danger = new THREE.InstancedMesh(new THREE.RingGeometry(0.94, 1, 48).rotateX(-Math.PI / 2), glow(new THREE.Color(3, 0.3, 0.15), 0.7), 16);
  for (const m of [nades, blinks, arc, blast, danger]) {
    m.frustumCulled = false;
    scene.add(m);
  }

  const sight = new SightShade(); // what the player cannot see or shoot lies darker (fog.js)
  const reveal = new Reveal(); // foes out of his sight are not drawn (reveal.js)
  const shown = (u) => (filmed ? !(filmed.without && u.def.mech && filmed.without.has(u.def.mech)) : reveal.shown(u));
  let filmed = null; // the camera of a scene (film.js), while one plays
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  composer.addPass(new RenderPass(scene, camera));
  const ao = new N8AOPostPass(scene, camera);
  Object.assign(ao.configuration, { aoRadius: 1.2, distanceFalloff: 1, intensity: 2.2, halfRes: true, gammaCorrection: false });
  ao.autoDetectTransparency = ao.configuration.transparencyAware = false; // or it draws every leaf, spark and puff of the scene twice more
  composer.addPass(ao);
  composer.addPass(new EffectPass(camera, sight, new BloomEffect({ intensity: 0.9, luminanceThreshold: 1.0, luminanceSmoothing: 0.2, mipmapBlur: true }), new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), mood.grade, new HueSaturationEffect({ saturation: -0.06 }), new BrightnessContrastEffect({ contrast: 0.1 }), new VignetteEffect({ darkness: 0.55, offset: 0.26 }), new SMAAEffect()));

  // ---- camera: above and behind the player, a little towards where he aims ----
  const look = { x: sim.player.x, y: sim.player.y, far: 26 };
  let far = look.far;
  let shake = 0;
  const kick = new THREE.Vector3();
  const punch = { x: 0, y: 0 }; // the camera knocked back along the aim by our own shots
  function aim() {
    if (filmed) {
      const { eye, at } = filmed;
      camera.position.set(eye[0], eye[2], -eye[1]);
      camera.lookAt(at[0], at[2], -at[1]);
      camera.updateMatrixWorld();
      sun.position.set(at[0] + sunFrom.x, sunFrom.y, -at[1] + sunFrom.z);
      sun.target.position.set(at[0], 0, -at[1]);
      under.value.set(0, -99, 0);
      return;
    }
    const across = look.far * Math.cos(PITCH);
    const h = lift(look.x, look.y);
    camera.position.set(look.x + punch.x, h + look.far * Math.sin(PITCH), -look.y + across - punch.y);
    camera.lookAt(look.x + punch.x * 0.6, h, -look.y - punch.y * 0.6);
    if (shake > 0.002) camera.position.add(kick.set((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake));
    camera.updateMatrixWorld();
    sun.position.set(look.x + sunFrom.x, sunFrom.y, -look.y + sunFrom.z);
    sun.target.position.set(look.x, 0, -look.y);
    under.value.set(sim.player.x, lift(sim.player.x, sim.player.y) + 0.9, -sim.player.y);
  }
  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  addEventListener("resize", resize);
  resize();
  aim();

  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hitPoint = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  const c3 = new THREE.Color();
  const at3 = ([x, y, z]) => new THREE.Vector3(x, lift(x, y) + z, -y);
  // a thin box from a to b (three.js points)
  const line = (mesh, i, a, b, width, colour) => {
    v.subVectors(b, a);
    const len = v.length();
    q.setFromUnitVectors(X, v.divideScalar(len || 1));
    mesh.setMatrixAt(i, m4.compose(a, q, v2.set(len, width, width)));
    mesh.setColorAt(i, colour);
  };
  const callbacks = [];
  let last = performance.now();
  let warming = false;
  let odd = false;
  const sharp = renderer.getPixelRatio();
  const quality = navigator.webdriver ? null : makeQuality(); // the gates look at the full picture
  renderer.setAnimationLoop(() => {
    if (warming) return void (last = performance.now());
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    const less = quality?.frame((now - last) / 1000);
    if (less) {
      renderer.setPixelRatio(sharp * less.scale);
      ao.enabled = less.ao;
      if (less.shadow) {
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
        sun.shadow.mapSize.setScalar(less.shadow);
        renderer.shadowMap.autoUpdate = false; // a slow card: shadows every second frame
      }
      resize();
    }
    last = now;
    if (!renderer.shadowMap.autoUpdate) renderer.shadowMap.needsUpdate = (odd = !odd);
    for (const f of callbacks) f(dt);
  });

  /** Before play: every shader built and every texture on the card, so the first grenade, blast or kind of soldier
   * does not freeze the game while the browser makes them. Everything hidden is shown for one frame, under the
   * loading screen, one soldier of each kind and each gun included. */
  async function warm() {
    // their colours exist from the start: the first shout, mark or tracer is drawn as it was warmed up
    for (const m of [lasers, dots, traces, marks, shouts]) if (!m.instanceColor) m.setColorAt(0, DOT);
    const extra = Object.values(troops.kits).map((kit) => makeTroop(scene, kit, troops.guns, {}));
    // each vehicle the level has: its meshes are made the first time one is drawn
    units.begin();
    for (const d of Object.values(game.units)) if (d.vehicle && (d.model || !(d.mech || d.role || d.fixed))) units.add(d.model ?? "tank", { x: 0, y: 0, yaw: 0 });
    units.end();
    const undoMechs = mechs.rehearse(game);
    const guns = Object.values(troops.guns).filter((g) => !g.parent);
    for (const g of guns) scene.add(g);
    // show it all; the game loop stands still meanwhile (warming), or it would hide things again
    warming = true;
    const took = await warmUp({ renderer, scene, camera, stand: () => standAll(scene), say, canvas: composer.inputBuffer, draw: () => composer.render(0.016) });
    warming = false;
    for (const g of guns) scene.remove(g);
    for (const t of extra) t.remove();
    undoMechs();
    return took;
  }

  if (game.map.port) dryLand(scene, renderer, game.map.port.quay); // past the quay only the sea, the ship and the cranes
  return {
    renderer, camera, scene, warm,
    get bodies() {
      return soldiers.bodies;
    },
    onFrame: (f) => callbacks.push(f),
    toScreen(x, y, z = 0) {
      const p = new THREE.Vector3(x, lift(x, y) + z, -y).project(camera);
      return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
    },
    /** The game point under the mouse, on a plane at chest height over the player's ground. */
    toGround(px, py, height = 1.0) {
      ray.setFromCamera(new THREE.Vector2((px / innerWidth) * 2 - 1, -(py / innerHeight) * 2 + 1), camera);
      // the mouse on something that flies means that thing, not the ground behind it
      for (const u of sim.units) {
        if (!u.def.fly || !u.alive || !shown(u)) continue;
        const s = this.toScreen(u.x, u.y, u.def.fly);
        if (Math.hypot(s.x - px, s.y - py) < (u.def.boss ? 90 : 38)) return [u.x, u.y];
      }
      plane.constant = -(lift(look.x, look.y) + height);
      return ray.ray.intersectPlane(plane, hitPoint) ? [hitPoint.x, -hitPoint.z] : null;
    },
    zoom(d) {
      far = Math.max(ZOOM[0], Math.min(ZOOM[1], far * (1 + d)));
    },
    event(e) {
      const p = sim.player;
      const close = (at) => Math.max(0, 1 - Math.hypot(at[0] - p.x, at[1] - p.y) / 25);
      if (e.type === "shot" && shown(e.u)) {
        const gun = sim.game.weapons[e.weapon] ?? {};
        const heavy = Boolean(gun.splash) && !gun.arc;
        if (gun.through) rails.push({ a: at3(e.at), b: at3([e.at[0] + Math.cos(e.yaw) * gun.range, e.at[1] + Math.sin(e.yaw) * gun.range, e.at[2]]), t: 0 });
        if (gun.burn) return; // the flame is drawn along its way
        const handle = feel(sim.game.weapons[e.weapon] ?? {});
        fx.muzzle(e.at, e.yaw, heavy ? "shell" : "bullet");
        gunfx.shot(e.at, e.yaw, handle, Boolean(e.u.def.vehicle));
        mood.flash(at3(e.at).toArray(), heavy ? 1.6 : 0.3 + handle.flash * 0.25, 0xffc070);
        if (e.u === p) {
          // our own shot shoves the view back along the aim: a pistol-light nudge for the rifle, a shove for the sniper
          punch.x -= Math.cos(e.yaw) * handle.kick;
          punch.y -= Math.sin(e.yaw) * handle.kick;
          shake = Math.max(shake, heavy ? 0.35 : handle.kick * 0.25);
        }
      }
      if (e.type === "impact" && !e.weapon.splash) {
        if (e.weapon.burn) return void (Math.random() < 0.25 && fx.burn(e.at[0], e.at[1], e.at[2] - 0.4, 0.4));
        gunfx.impact(e.at, e.what === "shield" || e.what === "drum" ? "vehicle" : e.what, e.yaw);
        war.strike(e.at, e.what, e.yaw, (e.weapon.damage ?? 0) > 40);
      }
      if (e.type === "alert" && e.call) calls.push({ x: e.u.x, y: e.u.y, t: 0 });
      if (e.type === "hit" && e.by === p && !e.u.def.vehicle && shown(e.u)) {
        // our hit lands: a burst at the body, a second one when it kills
        const at = [e.u.x, e.u.y, sim.chest(e.u)];
        fx.hit(at, "body");
        if (e.kill) {
          fx.hit(at, "body");
          fx.dust?.(e.u.x, e.u.y);
          shake = Math.max(shake, 0.1);
        }
      }
      if (e.type === "strike") gear.strike(e);
      things.event(e);
      if (e.type === "wind" && close([e.u.x, e.u.y]) > 0.3) shake = Math.max(shake, 0.12);
      if (e.type === "pad" || (e.type === "blink" && e.u === p)) [look.x, look.y] = [p.x, p.y]; // the view jumps with him
      if (e.type === "boom") {
        const k = BLOWS.has(e.what) ? 0.5 : 1; // a boss's blows come thick: less smoke, or nobody sees the next one
        fx.boom(e.at, e.r * 0.72 * k);
        war.boom(e.at, e.r * k);
        mood.flash([e.at[0], lift(e.at[0], e.at[1]) + 1, -e.at[1]], e.r * 0.6);
        shake = Math.max(shake, 0.9 * close(e.at));
      }
      if (e.type === "hit" && e.u === p) shake = Math.max(shake, 0.18);
      if (e.type === "supply") for (const c of crates) if (c.c.taken) c.box.visible = c.tag.visible = false;
    },
    draw(dt, ui = {}) {
      const p = sim.player;
      // the camera trails the player and leans towards the aim
      const [ax, ay] = p.aimAt ?? [p.x, p.y];
      let [lx, ly] = [(ax - p.x) * LEAD, (ay - p.y) * LEAD];
      // a long gun lets the view lean further towards the aim
      const reach = Math.max(6, Math.min(14, (p.guns[p.gun]?.w.range ?? 30) * 0.22));
      const lean = Math.hypot(lx, ly);
      if (lean > reach) [lx, ly] = [(lx / lean) * reach, (ly / lean) * reach];
      const k = 1 - Math.exp(-dt * 6);
      look.x += (p.x + lx - look.x) * k;
      look.y += (p.y + ly - look.y) * k;
      look.far += (far - look.far) * k;
      shake *= Math.exp(-dt * 9);
      const back = Math.exp(-dt * 12);
      [punch.x, punch.y] = [punch.x * back, punch.y * back];
      aim();
      // buildings that hide the player, or a foe near him, or that he stands in: cut open whole (cutplan.js)
      const foes = sim.foesOf(p);
      const groundY = lift(p.x, p.y);
      cuts.step(dt, { camera: { x: camera.position.x, y: -camera.position.z, z: camera.position.y - groundY }, player: p, foes });
      setCuts(cuts.levels);
      xrayAt.set(p.x, groundY, -p.y);
      if (filmed) xrayAt.y = -999; // a scene sees everything as it is
      aimXray(xrayAt, camera.position, filmed ? 0 : 16); // stacks and cranes open a hole where they would hide the player
      sight.follow(sim, camera, dt);
      if (filmed) sight.uniforms.get("on").value = 0;
      let nm = 0;
      const range = (sim.weaponOf(p)?.range ?? 30) + 4;
      for (const o of foes) {
        if (filmed || !p.alive || nm >= 48 || !shown(o) || Math.hypot(o.x - p.x, o.y - p.y) > range) continue;
        const r = o.def.vehicle ? (o.def.radius ?? 2) + 0.4 : 1;
        marks.setMatrixAt(nm, m4.compose(v.set(o.x, lift(o.x, o.y) + 0.22, -o.y), q.identity(), v2.set(r, 1, r)));
        marks.setColorAt(nm++, sim.canHit(p, o) ? MARK.open : MARK.shut);
      }
      marks.count = nm;

      reveal.step(sim, dt);
      const about = filmed ? { x: filmed.at[0], y: filmed.at[1] } : p; // what lies far from here stands still
      soldiers.draw(sim, dt, lift, shown, about);
      mechs.draw(sim, dt, shown, about);
      works?.update(dt, about, sun);
      units.begin();
      for (const u of sim.units) if (u.def.vehicle && u.def.model && shown(u)) units.add(u.def.model, { x: u.x, y: u.y, z: lift(u.x, u.y) + (u.def.fly ?? 0) * (u.alive ? 1 : Math.max(0, 1 - ((sim.time - u.diedAt) * 0.9) ** 2)), spin: u.alive ? sim.time : sim.time * 0.2, stride: u.stride * 0.35, scale: u.def.scale ?? 1, nose: u.def.fly && u.moving ? -0.12 : 0, roll: u.alive ? 0 : 0.2, yaw: u.yaw, aim: u.aimYaw, recoil: Math.max(0, 1 - (sim.time - u.firedAt) * 4), color: u.alive ? undefined : new THREE.Color(0.2, 0.18, 0.17) });
      units.end();
      for (const u of sim.units) if (u.def.vehicle && u.def.model && !u.alive && shown(u) && Math.random() < 0.4) fx.burn(u.x, u.y, 1.2, 1);

      // our laser: a short beam out of the muzzle and a red dot where it lands
      let n = 0;
      let nd = 0;
      const pw = sim.weaponOf(p);
      if (p.alive && pw?.laser && !p.sprinting) { // sprinting the gun is down and cannot fire: no laser
        const l = sim.laser(p);
        const b = at3(l.to);
        const a = soldiers.muzzle(p, new THREE.Vector3()) ?? at3(l.from); // out of the gun in its hands
        const reach = typeof pw.laser === "number" ? pw.laser : BEAM;
        const end = a.distanceTo(b) > reach ? v.subVectors(b, a).setLength(reach).add(a).clone() : b;
        line(lasers, n++, a, end, BEAM_WIDTH, LASER.us);
        dots.setMatrixAt(nd, m4.compose(b, q.identity(), v2.setScalar(0.085)));
        dots.setColorAt(nd++, DOT);
      }
      // a tank's gun locked on someone: a red dot pulsing on its chest
      for (const u of sim.units) {
        if (!u.alive || !u.def.vehicle || u.brain.lockedAt == null || !u.brain.target?.alive) continue;
        const t = u.brain.target;
        dots.setMatrixAt(nd, m4.compose(at3([t.x, t.y, sim.chest(t)]), q.identity(), v2.setScalar(0.12 + 0.06 * Math.sin(sim.time * 25))));
        dots.setColorAt(nd++, LASER.lock);
      }
      const ray2 = (from, to, width, colour) => {
        if (n < 60) line(lasers, n++, at3(from), at3(to), width, colour);
      };
      gear.draw(sim, dt, shown, ray2, LASER);
      things.draw(sim, dt, shown, ray2);
      for (const r of rails) {
        r.t += dt;
        const k = 1 - r.t / 0.35;
        if (k > 0 && n < 62) line(lasers, n++, r.a, r.b, 0.09 * k, LASER.rail);
      }
      rails.splice(0, rails.length, ...rails.filter((r) => r.t < 0.35));
      lasers.count = n;
      dots.count = nd;
      // shouts spreading out
      n = 0;
      for (const c of calls) {
        c.t += dt;
        const r = 0.8 + Math.sqrt(c.t) * 6;
        shouts.setMatrixAt(n, m4.compose(v.set(c.x, lift(c.x, c.y) + 0.08, -c.y), q.identity(), v2.set(r, 1, r)));
        shouts.setColorAt(n++, c3.copy(SHOUT).multiplyScalar(1 - c.t));
      }
      calls.splice(0, calls.length, ...calls.filter((c) => c.t < 1));
      shouts.count = n;
      // tracers: a streak behind each bullet
      n = 0;
      for (const b of sim.bullets) {
        if (n >= 400) break;
        if (b.w.burn) {
          fx.flame?.([b.x, b.y, b.z], [b.vx, b.vy], Math.hypot(b.x - b.from[0], b.y - b.from[1]));
          continue;
        }
        const tail = Math.min(b.w.splash ? 0.8 : b.w.glow ? 0.85 : TRACER, Math.hypot(b.x - b.from[0], b.y - b.from[1]));
        const sp = Math.hypot(b.vx, b.vy) || 1;
        const end = at3([b.x, b.y, b.z]);
        line(traces, n++, at3([b.x - (b.vx / sp) * tail, b.y - (b.vy / sp) * tail, b.z - (b.vz / sp) * tail]), end, b.w.splash ? 0.12 : b.w.glow ? 0.1 : (b.w.damage ?? 0) > 40 ? 0.07 : 0.05, b.w.glow ? c3.setRGB(...b.w.glow) : TRACE[b.side]);
        if (b.w.splash) fx.trail(b.x, b.y, b.z, true);
      }
      traces.count = n;
      // grenades in flight, their blinking fuse, and a warning ring where ours and theirs will burst
      n = 0;
      for (const g of sim.grenades.slice(0, 16)) {
        nades.setMatrixAt(n, m4.makeTranslation(g.x, lift(g.x, g.y) + g.z, -g.y));
        blinks.setMatrixAt(n, m4.makeTranslation(g.x, lift(g.x, g.y) + g.z + 0.1, -g.y).scale(v2.setScalar(Math.sin((FUSE - g.fuse) * (8 + (FUSE - g.fuse) * 10)) > 0 ? 1 : 0.01)));
        const r = g.pop ? g.w.splash : (game.grenade?.radius ?? 5);
        const [gx, gy] = g.pop ? g.lands : [g.x, g.y]; // a launcher's round: where it will strike
        if (g.pop) fx.trail(g.x, g.y, g.z, false);
        danger.setMatrixAt(n, m4.compose(v.set(gx, lift(gx, gy) + 0.06, -gy), q.identity(), v2.set(r, 1, r)));
        n++;
      }
      nades.count = blinks.count = danger.count = n;
      // our grenade's arc while it is being aimed
      arc.count = 0;
      blast.visible = Boolean(ui.throwAt);
      if (ui.throwAt) {
        const [tx, ty] = ui.throwAt;
        const d = Math.min(17, Math.hypot(tx - p.x, ty - p.y));
        const a = Math.atan2(ty - p.y, tx - p.x);
        const [ex, ey] = [p.x + Math.cos(a) * d, p.y + Math.sin(a) * d];
        for (let i = 0; i < 40; i++) {
          const t = (i + 1) / 41;
          const [x, y] = [p.x + (ex - p.x) * t, p.y + (ey - p.y) * t];
          arc.setMatrixAt(arc.count++, m4.makeTranslation(x, lift(x, y) + 1.6 * (1 - t) + Math.sin(t * Math.PI) * d * 0.28, -y));
        }
        const r = game.grenade?.radius ?? 5;
        blast.position.set(ex, lift(ex, ey) + 0.07, -ey);
        blast.scale.set(r, 1, r);
      }
      for (const m of [lasers, dots, traces, nades, blinks, arc, danger, shouts, marks]) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
      for (const c of crates) c.tag.material.opacity = 0.5 + 0.4 * Math.sin(sim.time * 4);
      for (const c of cases) c.box.visible = c.tag.visible = !c.a.taken;
      if (intel) {
        intel.box.visible = intel.tag.visible = intel.beam.visible = !sim.intel?.taken;
        intel.tag.material.opacity = 0.55 + 0.4 * Math.sin(sim.time * 5);
      }
      if (exit) exit.visible = sim.fights.every((f) => f.state === "clear");
      fx.update(dt);
      gunfx.update(dt);
      war.update(dt);
      ambience.update(dt, p.x, p.y);
      ground.update(dt);
      mood.update(dt, { wave: 0, rest: null }, []);
      boardOf(scene).settle(FOCUS.set(look.x, 0, -look.y));
      renderer.info.reset();
      composer.render(dt);
    },
    reset(next) {
      sim = next;
      fx.clear();
      war.clear();
      mood.reset();
      soldiers.clear();
      mechs.clear();
      works?.reset();
      calls.length = 0;
      for (const c of crates) c.box.visible = c.tag.visible = true;
      for (const [i, c] of crates.entries()) c.c = sim.supplies[i];
      for (const [i, c] of cases.entries()) c.a = sim.arms[i];
    },
    muzzleHeight: (u) => MUZZLE[sim.stance(u)],
    shown,
    hooks,
    lift, sun, fx, works,
    /** A machine for a scene (scenes.js): makeMech of a loaded kit, or null. */
    machine: (name, more) => (mechKits[name] ? makeMech(mechKits[name], more) : null),
    /** The camera taken from the player for a scene: ({x, y, z}, {x, y, z}) in game metres; null gives it back. */
    film(shot) {
      filmed = shot;
    },
    lowTop: LOW,
  };
}

/** A concrete road barrier: wide foot, narrow top. */
function barrier(len) {
  const s = new THREE.Shape([new THREE.Vector2(-THICK / 2, 0), new THREE.Vector2(THICK / 2, 0), new THREE.Vector2(THICK / 2 - 0.08, 0.3), new THREE.Vector2(0.1, LOW), new THREE.Vector2(-0.1, LOW), new THREE.Vector2(-THICK / 2 + 0.08, 0.3)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false });
  g.translate(0, 0, -len / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

function glow(colour, opacity = 1) {
  return new THREE.MeshBasicMaterial({ color: colour, transparent: opacity < 1, opacity, toneMapped: false, depthWrite: opacity >= 1 });
}
