import * as THREE from "three";
import { buildAir, buildMist, mistUniforms } from "./air.js";
import { buildFires } from "./fire.js";
import { buildGrass, grassUniforms } from "./grass.js";
import { buildGround, groundUniforms } from "./ground.js";
import { LOOK } from "./look.js";
import { buildMarks } from "./marks.js";
import { buildPeople } from "./people.js";
import { buildPost } from "./post.js";
import { buildSpells } from "./spells.js";
import { buildRuins } from "./stones.js";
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

buildAir(scene, renderer);
await buildGround(scene, renderer);
buildRuins(scene, surface("sandstone_cracks", renderer, { color: new THREE.Color(...LOOK.stone), normalScale: new THREE.Vector2(1.9, -1.9) }));
buildTrees(scene, surface("bark_willow", renderer, { color: new THREE.Color(...LOOK.bark), normalScale: new THREE.Vector2(1.6, -1.6) }));
buildGrass(scene);
await buildScatter(scene);
const fires = buildFires(scene);
buildMist(scene);
const marks = buildMarks(renderer);
const spells = buildSpells(scene, marks);
const people = await buildPeople(scene);
const composer = buildPost(renderer, scene, camera);

function fit() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener("resize", fit);
fit();

const keys = new Set();
addEventListener("keydown", (e) => keys.add(e.key));
addEventListener("keyup", (e) => keys.delete(e.key));
let zoom = 1;
addEventListener("wheel", (e) => { zoom = Math.min(1.6, Math.max(0.35, zoom * Math.exp(e.deltaY * 0.001))); }, { passive: true });
const clock = new THREE.Timer();
function frame(dt, t) {
  const go = 7 * dt;
  look.x = Math.min(9, Math.max(-9, look.x + go * (keys.has("ArrowRight") - keys.has("ArrowLeft"))));
  look.z = Math.min(6, Math.max(-6, look.z + go * (keys.has("ArrowDown") - keys.has("ArrowUp"))));
  camera.position.copy(look).addScaledVector(away, zoom);
  camera.lookAt(look);
  groundUniforms.uTime.value = grassUniforms.uTime.value = mistUniforms.uTime.value = t;
  fires.update(t);
  people.update(dt);
  spells.update(dt, t);
  marks.update(dt);
  groundUniforms.uMarks.value = marks.texture;
  composer.render(dt);
}
renderer.setAnimationLoop(() => {
  clock.update();
  frame(Math.min(0.05, clock.getDelta()), clock.getElapsed());
});
addEventListener("keydown", (e) => { if ("1234".includes(e.key)) spells.cast(+e.key); });
window.yard = { spells, frame, scene, camera, look, renderer, set zoom(v) { zoom = v; } };
document.body.dataset.ready = "1";
