import * as THREE from "three";
import { buildAir, buildMist, mistUniforms } from "./air.js";
import { buildFires } from "./fire.js";
import { buildGrass, grassUniforms } from "./grass.js";
import { buildGround, groundUniforms } from "./ground.js";
import { LOOK } from "./look.js";
import { buildMarks } from "./marks.js";
import { SHOW } from "./pick.js";
import { buildPost } from "./post.js";
import { buildSpells } from "./spells.js";
import { buildRuins } from "./stones.js";
import { buildGrowth, growthUniforms } from "./growth.js";
import { buildWeather } from "./weather.js";
import { buildScatter } from "./scatter.js";
import { surface } from "./textures.js";
import { buildTrees } from "./tree.js";

import { SCENE } from "./scene.js";

document.title = SCENE.name ?? document.title;
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById("view"), powerPreference: "high-performance", antialias: false });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(LOOK.camera.fov, 1, 1, 120);
const look = new THREE.Vector3(LOOK.camera.look[0], 0, LOOK.camera.look[1]), away = new THREE.Vector3(...LOOK.camera.away);

const moon = buildAir(scene, renderer);
await buildGround(scene, renderer);
buildRuins(scene, surface(SCENE.block ?? "sandstone_cracks", renderer, { color: new THREE.Color(...LOOK.stone), normalScale: new THREE.Vector2(1.9, -1.9) }));
buildTrees(scene, surface("bark_willow", renderer, { color: new THREE.Color(...LOOK.bark), normalScale: new THREE.Vector2(1.6, -1.6) }));
buildGrass(scene);
await buildScatter(scene);
buildGrowth(scene);
const weather = buildWeather(scene, moon);
const fires = buildFires(scene);
buildMist(scene);
const marks = buildMarks(renderer);
const spells = buildSpells(scene, marks);
const composer = buildPost(renderer, scene, camera);

let step = { scale: 1 };
function fit() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * step.scale);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener("resize", fit);
fit();

/** Everything that moves by itself, then the picture. */
function tick(dt, t) {
  groundUniforms.uTime.value = grassUniforms.uTime.value = mistUniforms.uTime.value = growthUniforms.uTime.value = t;
  weather.update(dt, t, look);
  fires.update(t);
  spells.update(dt, t);
  marks.update(dt);
  groundUniforms.uMarks.value = marks.texture;
  composer.render(dt);
}
const clock = new THREE.Timer();
const say = document.getElementById("loading"), loading = (words) => { say.hidden = words === null; say.textContent = words ? `正在准备：${words}` : ""; };

if (SHOW) {                                                   // a scene to look at: pictures, films, tuning
  const people = await (await import("./people.js")).buildPeople(scene), keys = new Set();
  let zoom = 1;
  const frame = (dt, t) => {
    const go = 7 * dt;
    look.x = Math.min(9, Math.max(-9, look.x + go * (keys.has("ArrowRight") - keys.has("ArrowLeft"))));
    look.z = Math.min(6, Math.max(-6, look.z + go * (keys.has("ArrowDown") - keys.has("ArrowUp"))));
    camera.position.copy(look).addScaledVector(away, zoom);
    camera.lookAt(look);
    people.update(dt);
    tick(dt, t);
  };
  addEventListener("keydown", (e) => { keys.add(e.key); if ("1234".includes(e.key)) spells.cast(+e.key); });
  addEventListener("keyup", (e) => keys.delete(e.key));
  addEventListener("wheel", (e) => { zoom = Math.min(1.6, Math.max(0.35, zoom * Math.exp(e.deltaY * 0.001))); }, { passive: true });
  renderer.setAnimationLoop(() => { clock.update(); frame(Math.min(0.05, clock.getDelta()), clock.getElapsed()); });
  window.yard = { spells, frame, scene, camera, look, renderer, set zoom(v) { zoom = v; } };
  loading(null);
} else {
  const { play } = await import("./play/play.js");
  const frame = await play({ weather, composer, renderer, scene, camera, spells, fires, marks, tick, away, compose: composer, loading, resize: (q) => { step = q; fit(); } });
  clock.update();
  renderer.setAnimationLoop(() => { clock.update(); frame(clock.getDelta(), clock.getElapsed()); window.game.frames++; });
  Object.assign(window.game, { frame, renderer, scene, camera });
}
document.body.dataset.ready = "1";
