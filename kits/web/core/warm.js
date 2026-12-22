// The warm-up before play, waited for until the graphics card has really done it. A browser hands its drawing to another
// process and goes on: a page that draws everything once and says "ready" is believed, while on Windows (ANGLE over
// Direct3D) that process still builds shaders one by one for half a minute, and the first frames of the game stand
// still for 5 to 10 seconds at a time behind them. So: draw a few kinds of thing, wait for the card, say how far it is.
import { watchFirstUse } from "./firstuse.js";

const FEW = 5; // shaders new to the card in one go
const PATIENCE = 90000; // ms to wait for one batch before going on without

/** Resolves when the card has done all it was given so far. */
export async function cardDone(gl, patience = PATIENCE) {
  const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) return;
  gl.flush();
  const until = performance.now() + patience;
  for (;;) {
    await new Promise((r) => setTimeout(r, 6));
    const state = gl.clientWaitSync(sync, 0, 0);
    if (state === gl.ALREADY_SIGNALED || state === gl.CONDITION_SATISFIED || state === gl.WAIT_FAILED || gl.isContextLost() || performance.now() > until) break;
  }
  gl.deleteSync(sync);
}

/** Everything in the scene made to draw, hidden, empty and out of view alike; returns what puts it back. */
export function standAll(scene) {
  const undo = [];
  scene.traverse((o) => {
    if (!o.visible) (undo.push(() => (o.visible = false)), (o.visible = true));
    if (o.isInstancedMesh && o.count === 0) (undo.push(() => (o.count = 0)), (o.count = 1));
    if (o.frustumCulled) (undo.push(() => (o.frustumCulled = true)), (o.frustumCulled = false)); // out of the camera's view things are skipped, and so would their shaders be
  });
  return () => undo.forEach((f) => f());
}

/** Things to draw split so that each batch brings at most `few` keys not seen in one before: [[item, ...], ...].
 *  keysOf(item): the shaders it needs. An item whose keys are all known already joins no batch. */
export function batches(items, keysOf, few = FEW) {
  const known = new Set();
  const out = [];
  let now = [];
  let fresh = 0;
  for (const item of items) {
    const keys = keysOf(item).filter((k) => !known.has(k));
    if (!keys.length) continue;
    if (now.length && fresh + keys.length > few) {
      out.push(now);
      [now, fresh] = [[], 0];
    }
    keys.forEach((k) => known.add(k));
    now.push(item);
    fresh += keys.length;
  }
  if (now.length) out.push(now);
  return out;
}

const MAPS = ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "emissiveMap", "alphaMap"];
/**
 * Models that lay their pictures by a second set of coordinates are put on the first. three.js draws every solid
 * thing's shadow with one shared material that keeps the picture of whatever was drawn before: one tree on the second
 * set, and its shadow's shader was built anew in the middle of a fight, or not, by the order things came into view.
 */
export function oneSet(scene) {
  const things = [];
  scene.traverse((o) => o.isMesh && things.push(o));
  const second = new Set(); // materials with a picture on the second set
  for (const o of things) for (const m of [o.material].flat()) if (MAPS.some((k) => m[k]?.channel === 1)) second.add(m);
  const moved = new Set();
  for (const m of second) {
    const mine = things.filter((o) => [o.material].flat().includes(m));
    // only where nothing of it is on the first set, and every shape has the second
    if (MAPS.some((k) => m[k] && m[k].channel !== 1) || mine.some((o) => Array.isArray(o.material) || !o.geometry.attributes.uv1)) continue;
    if (mine.some((o) => things.some((p) => p.geometry === o.geometry && p.material !== m))) continue;
    for (const g of new Set(mine.map((o) => o.geometry))) g.setAttribute("uv", g.attributes.uv1).deleteAttribute("uv1");
    for (const k of MAPS) if (m[k]) moved.add([m, k]);
  }
  for (const [m, k] of moved) {
    m[k] = m[k].clone(); // the picture itself is shared; which set it is laid by is not
    m[k].channel = 0;
    m.needsUpdate = true;
  }
  return second.size;
}

/**
 * @param {{renderer, scene, camera, draw: () => void, stand: () => () => void, canvas?, say?: (words: string) => void}} o
 *   draw: one whole frame, shadows and screen passes too. stand: everything the game may ever show made visible;
 *   returns what puts it back.
 * @returns what it took, for the stall reports: {ms, shaders, textures, slow: [[name, ms], ...]}, and uses: the watch
 *   for ways of drawing that come up only later (firstuse.js)
 */
export async function warmUp({ renderer, scene, camera, draw, stand, canvas = null, say = () => {} }) {
  const gl = renderer.getContext();
  const t0 = performance.now();
  const uses = watchFirstUse(renderer);
  const slow = [];
  const timed = async (name, work) => {
    const t = performance.now();
    work();
    await cardDone(gl);
    slow.push([name, Math.round(performance.now() - t)]);
  };
  oneSet(scene);
  const away = stand();
  say("Building shaders");
  // built for the canvas the game draws on (the screen passes' own, not the screen): for another one it is another
  // shader, and every one of them would be built twice, the second time one by one
  renderer.setRenderTarget(canvas);
  const building = renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  await building;
  await cardDone(gl);
  slow.push(["compile", Math.round(performance.now() - t0)]);
  const things = [];
  const pictures = new Set();
  scene.traverse((o) => {
    if (!o.material || !(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return;
    things.push(o);
    for (const m of [o.material].flat()) for (const t of Object.values(m)) if (t?.isTexture) pictures.add(t);
  });
  let n = 0;
  for (const t of pictures) {
    renderer.initTexture(t);
    if (++n % 8 === 0) {
      say(`Loading pictures ${Math.round((n / pictures.size) * 100)}%`);
      await cardDone(gl);
    }
  }
  // the shader a thing is drawn with, and the one its shadow is, tell instanced, skinned and plain apart by themselves
  const keysOf = (o) => [o.material].flat().map((m) => `${renderer.properties.get(m).currentProgram?.id ?? m.uuid}|${o.castShadow}|${Object.values(o.geometry.attributes).map((a) => `${a.itemSize}${(a.array ?? a.data?.array)?.constructor.name[0]}${a.normalized}`).join()}`);
  const masks = things.map((o) => o.layers.mask);
  const show = (only) => things.forEach((o, i) => (o.layers.mask = !only || only.has(o) ? masks[i] : 0));
  const list = batches(things, keysOf);
  try {
    for (const [i, some] of list.entries()) {
      say(`Warming up ${Math.round((i / (list.length + 1)) * 100)}%`);
      show(new Set(some));
      await timed(some.map((o) => o.name || o.material.name || o.type).slice(0, 3).join(" "), draw);
    }
  } finally {
    show(null);
  }
  await timed("everything", draw);
  await timed("again", draw); // what the first whole frame put off
  away();
  await timed("as it begins", draw); // with only what is there at the start, in its own order
  uses.taken(); // all of that is behind us
  slow.sort((a, b) => b[1] - a[1]);
  return { ms: Math.round(performance.now() - t0), shaders: renderer.info.programs?.length ?? 0, textures: pictures.size, batches: list.length, ways: uses.size, slow: slow.slice(0, 12), uses };
}
