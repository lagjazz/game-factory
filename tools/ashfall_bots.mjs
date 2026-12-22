// The computer plays every level of a shooter: who wins, how long, who hurt the player, which kinds really came.
//   node tools/ashfall_bots.mjs PROJECT [GAMES=6] [LEVEL ...]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { playerBot } from "../kits/web/shooter/ai.js";
import { longest } from "../kits/web/shooter/botgame.mjs";
import { Shooter } from "../kits/web/shooter/sim.js";
import { levelCount, levelOf } from "../kits/web/td/levels.js";

const SKILL = 0.6; // the gate's good player (kits/web/shooter/check.mjs)
function play(game, seed) {
  const s = new Shooter(game, seed);
  const kinds = {};
  const by = {};
  const gear = {};
  for (const u of s.units) if (u.side === "them") kinds[u.name] = (kinds[u.name] ?? 0) + 1;
  while (!s.result && s.time < longest(game)) {
    for (const e of s.step(playerBot(s, { skill: SKILL }))) {
      if (e.type === "hit" && e.u === s.player) {
        const k = e.weapon?.name === "drum" ? "drum" : e.by?.name ?? "bomb";
        by[k] = (by[k] ?? 0) + e.damage;
      }
      if (e.type === "gear") gear[e.kind] = (gear[e.kind] ?? 0) + 1;
    }
  }
  const at = s.fights.findIndex((f) => f.state !== "clear");
  return { result: s.result ?? "stuck", seconds: Math.round(s.time), fight: at, kinds, by, gear, boss: s.units.some((u) => u.def.boss && u.alive) };
}

if (!isMainThread) {
  const { file, level, seed } = workerData;
  parentPort.postMessage(play(levelOf(JSON.parse(readFileSync(file, "utf8")), level), seed));
} else {
  const [project, games = "6", ...only] = process.argv.slice(2);
  const file = join(project, "game.json");
  const whole = JSON.parse(readFileSync(file, "utf8"));
  const levels = only.length ? only.map(Number) : Array.from({ length: levelCount(whole) }, (_, i) => i + 1);
  const jobs = levels.flatMap((level) => Array.from({ length: Number(games) }, (_, i) => ({ file, level, seed: i + 1 })));
  const done = [];
  const next = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const r = await new Promise((ok, bad) => new Worker(new URL(import.meta.url), { workerData: job }).once("message", ok).once("error", bad));
      done.push({ ...job, ...r });
    }
  };
  await Promise.all(Array.from({ length: 8 }, next));
  const add = (list) => list.reduce((s, o) => (Object.entries(o).forEach(([k, v]) => (s[k] = (s[k] ?? 0) + v)), s), {});
  const top = (o, n = 7) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${Math.round(v)}`).join(", ");
  for (const level of levels) {
    const mine = done.filter((d) => d.level === level);
    const lost = mine.filter((d) => d.result !== "win").map((d) => `${d.result} at fight ${d.fight + 1}`);
    process.stdout.write(`${level} ${levelOf(whole, level).title}: won ${mine.length - lost.length}/${mine.length} (${lost.join("; ")}) seconds ${mine.map((d) => d.seconds).join(" ")}\n   hurt by: ${top(add(mine.map((d) => d.by)))}\n   came: ${top(add(mine.map((d) => d.kinds)), 14)}\n   took: ${top(add(mine.map((d) => d.gear)))}\n`);
  }
}
