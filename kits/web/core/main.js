// Loads game.json, picks the 2D / 2.5D / 3D view, runs the 60 Hz simulation. Do not edit: change game.json instead.
import { Sim, STEP } from "./sim.js";
import { bot } from "./ai.js";
import { FlatWorld, SideWorld } from "./world.js";
import { Input } from "./input.js";
import { Sound } from "./audio.js";
import { Hud } from "./hud.js";
import { makeLoading } from "./loading.js";
import { startPerf } from "./perf.js";

const query = new URLSearchParams(location.search);
const gf = (window.__gf = { ready: false, frames: 0, errors: [], results: [], events: {} });
addEventListener("error", (e) => gf.errors.push(String(e.message)));
addEventListener("unhandledrejection", (e) => gf.errors.push(String(e.reason?.stack ?? e.reason)));
const loading = makeLoading(document.getElementById("loading"));
startPerf(gf); // stall reports to gf web-serve (perf.log)

const json = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
};

async function main() {
  loading.say("Game rules");
  const game = await json("./assets/game.json");
  if (game.kind === "td") return (await import("../td/main.js")).run(game, gf, loading);
  if (game.kind === "shooter") return (await import("../shooter/main.js")).run(game, gf, loading);
  if (game.kind === "fps") return (await import("../fps/main.js")).run(game, gf, loading);
  if (game.kind === "brawler") return (await import("../brawler/main.js")).run(game, gf, loading);
  loading.say("Scenery and characters");
  const names = [...new Set(Object.values(game.fighters).map((f) => f.char))];
  const chars = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await json(`./assets/chars/${n}.json`)])));
  const env = game.kind === "2d" ? null : await json("./assets/env/env.json");
  if (env) game.level = { ...game.level, boxes: [...env.boxes, ...(game.level.boxes ?? [])], circles: [...env.circles, ...(game.level.circles ?? [])] };
  const world = () => (game.kind === "2d" ? new SideWorld(game.level) : new FlatWorld(game.level));

  const stage = document.getElementById("stage");
  const hudRoot = document.getElementById("hud");
  const hud = new Hud(hudRoot, game);
  const input = new Input(game.kind, stage);
  input.touch(hudRoot);
  const sound = new Sound(game.sounds);
  const { createView } = game.kind === "2d" ? await import("../flat2d/view.js") : await import("../three/view.js");
  let seed = Number(query.get("seed") ?? 1);
  let sim = new Sim(game, chars, world(), seed);
  const view = await createView(stage, game, chars, env, sim);
  const mods = Object.values(import.meta.glob("../../mods.js", { eager: true }))[0]?.default;
  mods?.start?.({ game, view, sound, hud });

  let running = false;
  let owed = 0;
  const handle = (e) => {
    gf.events[e.type] = (gf.events[e.type] ?? 0) + 1;
    view.event(e, sim);
    mods?.event?.(e, sim);
    const at = e.f ? view.toScreen(e.f.x, e.f.y, e.f.z + 1) : null;
    const pan = at ? (at.x / innerWidth) * 2 - 1 : 0;
    if (e.type === "hit") {
      const mine = e.e === sim.player;
      sound.play(mine ? "hurt" : "hit", e.kill ? 1 : 0.8, pan);
      hud.number(view.toScreen(e.e.x, e.e.y, e.e.z + e.e.height * 0.8), e.damage, mine ? "mine" : e.kill ? "big" : "");
      if (mine) hud.hurt();
    }
    if (e.type === "swing") sound.play("swing", 0.28, pan); // the wind-up: soft cloth, the sound of intent
    if (e.type === "telegraph") sound.play("swing", 0.5, pan); // for enemies the wind-up is the warning
    if (e.type === "whoosh") sound.play("swing", 0.65, pan); // the blade cuts air at full speed
    if (e.type === "step") sound.play("step", e.f === sim.player ? 0.22 : 0.1, pan);
    if (e.type === "alert") sound.play("alert", 0.5, pan);
    if (e.type === "death") {
      sound.play("fall", 0.7, pan);
      if (e.f !== sim.player) sound.play("cry", 0.35, pan);
    }
    if (e.type === "dodge") sound.play("dodge", 0.5, pan);
    if (e.type === "wave" && e.n > 0) hud.banner(`Wave ${e.n + 1}`);
    if (e.type === "win" || e.type === "lose") finish(e.type);
  };
  const finish = (result) => {
    gf.results.push({ result, seconds: sim.time, hp: sim.player.hp, kills: sim.stats.kills, hits: sim.stats.hits, hurt: sim.stats.hurt, attackers: sim.stats.enemyAttackers.size });
    setTimeout(async () => {
      document.exitPointerLock?.();
      await hud.end(result);
      hud.clear();
      sim = gf.sim = new Sim(game, chars, world(), ++seed);
      view.reset(sim);
    }, 2200);
  };

  view.onFrame((dt) => {
    gf.frames += 1;
    if (running) {
      owed = Math.min(owed + dt, 0.1);
      const look = input.takeLook();
      const raw = owed >= STEP ? input.read() : { ix: 0, iy: 0 };
      const move = view.moveDir(raw.ix, raw.iy);
      let intent = { ...raw, mx: move[0], my: move[1] };
      while (owed >= STEP) {
        owed -= STEP;
        for (const e of sim.step(query.has("bot") ? bot(sim) : intent)) handle(e);
        intent = { mx: intent.mx, my: intent.my };
      }
      mods?.frame?.(dt, sim);
      view.draw(sim, dt, look);
      hud.update(sim, view.toScreen);
    } else view.draw(sim, dt, [0, 0]);
  });
  Object.assign(gf, { sim, view, ready: true });
  loading.done();
  if (!query.has("bot")) await hud.start();
  else hud.screen.hidden = true;
  sound.unlock().catch((e) => gf.errors.push(`sound: ${e}`));
  running = true;
}

main().catch((e) => {
  gf.errors.push(String(e.stack ?? e));
  loading.fail(String(e.message ?? e));
  throw e;
});
