// One computer-played game of a shooter level, for the gate (check.mjs). The gate plays 16 games a level; each is
// independent and seeded, so they run in worker threads side by side and give the very same results as one by one.
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { Shooter } from "./sim.js";
import { playerBot } from "./ai.js";

/** Seconds a computer game may last: a long route has many fights. */
export const longest = (g) => Math.max(900, 320 * g.fights.length);

/** Play one game of this level with the computer player at this skill: what happened, in plain numbers. */
export function playGame(game, skill, seed) {
  const s = new Shooter(game, seed);
  const cleared = {};
  let low = s.player.hp;
  const ownBlast = new Set(); // foes hurt by a grenade of their own side: one who half kills himself is no fight
  while (!s.result && s.time < longest(game)) {
    for (const e of s.step(playerBot(s, { skill }))) {
      if (e.type === "fight" && !e.on) cleared[e.fight.name] = Math.round(s.time);
      if (e.type === "hit" && e.u.side === "them" && e.weapon?.name === "grenade" && e.by?.side === "them") ownBlast.add(e.u);
    }
    low = Math.min(low, s.player.hp);
  }
  const where = s.fights.find((f) => f.state !== "clear");
  return { result: s.result ?? "never ended", seconds: Math.round(s.time), kills: s.stats.kills, lowest_hp: Math.round(low),
    accuracy: Math.round((s.stats.hits / Math.max(1, s.stats.shots)) * 100), grenades: s.stats.grenades,
    foes: s.units.filter((u) => u.side === "them" && !u.def.vehicle).length, own_blast: ownBlast.size, cleared,
    stopped_at: s.result === "win" ? null : where?.name ?? "the exit", at: [Math.round(s.player.x), Math.round(s.player.y)] };
}

/** Every [skill, seed] game of this level, at most `width` at once in worker threads; results in the order asked. */
export function playGames(game, jobs, width = Math.max(1, availableParallelism() - 2)) {
  const file = fileURLToPath(import.meta.url);
  const out = new Array(jobs.length);
  let next = 0;
  const lane = () => new Promise((done, fail) => {
    const take = () => {
      if (next >= jobs.length) return done();
      const i = next++;
      const w = new Worker(file, { workerData: { game, skill: jobs[i][0], seed: jobs[i][1] } });
      w.once("message", (r) => { out[i] = r; });
      w.once("error", fail);
      w.once("exit", (code) => (code === 0 && out[i] ? take() : fail(new Error(`bot game ${i} stopped (exit ${code})`))));
    };
    take();
  });
  return Promise.all(Array.from({ length: Math.min(width, jobs.length) }, lane)).then(() => out);
}

if (!isMainThread && workerData?.game) parentPort.postMessage(playGame(workerData.game, workerData.skill, workerData.seed));
