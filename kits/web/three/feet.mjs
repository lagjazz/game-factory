// Node only, for check.mjs: the bot plays the game while every fighter's body is drawn as in the browser
// (fighters.js, with core/anim at work); how fast the feet the run clip has standing slide over the ground, per
// kind of fighter. Centimetres a second: near 0 is right, tens of centimetres is skating.
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { loadBare } from "../core/anim/bare.mjs";
import { boneOf } from "../core/anim/gait.js";

const SECONDS = 60;

/** {fighter kind: {slide, steps}} for a built 3D game. fightersJs: path of the fighters.js to draw with. */
export async function footSlide(project, fightersJs = join(project, "src/three/fighters.js")) {
  const load = (p) => import(pathToFileURL(p).href);
  const { Sim, STEP } = await load(join(project, "src/core/sim.js"));
  const { bot } = await load(join(project, "src/core/ai.js"));
  const { FlatWorld } = await load(join(project, "src/core/world.js"));
  const { makeBody } = await load(fightersJs);
  const read = (p) => JSON.parse(readFileSync(join(project, p), "utf8"));
  const game = read("public/assets/game.json");
  const chars = {};
  const files = {};
  for (const f of Object.values(game.fighters)) {
    chars[f.char] ??= read(`public/assets/chars/${f.char}.json`);
    files[f.char] ??= await loadBare(join(project, "public/assets/chars", chars[f.char].glb ?? `${f.char}.glb`));
  }
  const env = read("public/assets/env/env.json");
  game.level = { ...game.level, boxes: [...env.boxes, ...(game.level.boxes ?? [])], circles: [...env.circles, ...(game.level.circles ?? [])] };
  const sim = new Sim(game, chars, new FlatWorld(game.level), 1);
  const scene = new THREE.Scene();
  const bodies = new Map();
  const seen = {}; // kind -> [sum, n]
  const prev = new Map();
  const P = new THREE.Vector3();
  while (!sim.result && sim.time < SECONDS) {
    sim.step(bot(sim));
    for (const f of sim.fighters) {
      if (f.gone) continue;
      let b = bodies.get(f.id);
      if (!b) {
        b = makeBody(files[f.char.name], f, scene);
        b.feet = ["LeftFoot", "RightFoot"].map((n) => boneOf(b.group, n));
        bodies.set(f.id, b);
      }
      b.group.position.set(f.x, f.z, -f.y);
      b.draw(STEP, 0);
      b.group.updateMatrixWorld(true);
      b.feet.forEach((foot, k) => {
        if (!foot) return;
        foot.getWorldPosition(P);
        const key = `${f.id}:${k}`;
        const was = prev.get(key);
        // a foot the run clip has standing, on this frame and the last: it should not have moved
        const down = (f.state === "run" && b.planted?.[k]) ?? false;
        if (f.state === "run") seen[f.type] ??= [0, 0, 0, 0];
        if (f.state === "run" && b.steps?.[k]) seen[f.type][2] += 1;
        if (f.state === "run") seen[f.type][3] += 1;
        if (down && was?.down) {
          seen[f.type][0] += Math.hypot(P.x - was.x, P.z - was.z) / STEP;
          seen[f.type][1] += 1;
        }
        prev.set(key, { x: P.x, z: P.z, down });
      });
    }
  }
  // slide: cm/s, null when the fighter ran but its run clip never stood a foot down (no legs, no run clip);
  // steps: share of running frames a foot spent stepping back under a body that had left it behind
  return Object.fromEntries(
    Object.entries(seen).map(([k, [s, n, st, all]]) => [k, { slide: n ? Math.round((s / n) * 100) : null, steps: Math.round((100 * st) / all) / 100 }]),
  );
}
