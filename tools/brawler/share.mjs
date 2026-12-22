// What a fight is made of: who deals the damage, with what, how often anyone rushes, how long and how hard each fight is.
//   node tools/brawler/share.mjs PROJECT [GAMES=6] [HERO ...]      (PROJECT: a built folder with game.json)
// Run it before and after any change to moves, foes or rules. A brawl worth playing has normals well in front, a rush
// or two a minute on either side, one foe swinging at a time, and hardly a blow that lands on more than one man.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chooseBoon } from "../../kits/web/brawler/ai.js";
import { isLunge } from "../../kits/web/brawler/grapple.js";
import { heroesOf, withHero } from "../../kits/web/brawler/heroes.js";
import { BrawlSim } from "../../kits/web/brawler/sim.js";

const [project, games = "6", ...only] = process.argv.slice(2);
if (!project) {
  process.stderr.write("usage: node tools/brawler/share.mjs PROJECT [GAMES] [HERO ...]\n");
  process.exit(2);
}
const read = (p) => JSON.parse(readFileSync(join(project, p), "utf-8"));
const [packed, src] = [read("public/assets/game.json"), read("game.json")];
// numbers from the source, so a change to game.json shows without a build
const level = packed.level && { ...packed.level, encounters: src.level.encounters, recover: src.level.recover };
const game = { ...packed, fighters: src.fighters, movesets: src.movesets, ...(level ? { level } : {}) };
const chars = Object.fromEntries([...new Set(Object.values(game.fighters).map((f) => f.char))].map((n) => [n, read(`public/assets/chars/${n}.json`)]));

const LONGEST = 25 * 60 * 60; // frames a game may last
const add = (o, k, v = 1) => (o[k] = (o[k] ?? 0) + v);
const shares = (o) => {
  const all = Object.values(o).reduce((a, b) => a + b, 0) || 1;
  return Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${Math.round((100 * v) / all)}%`).join(", ");
};
function kindOf(e) {
  if (e.bump) return "bump";
  if (e.throw) return "throw";
  const m = e.att.moves[e.key];
  if (!m) return "other";
  if (e.shot || m.projectile) return "ball";
  if (m.kind === "follow") return "super";
  return isLunge(m) ? "rush" : m.kind;
}

function play(hero, seed, sum) {
  const s = new BrawlSim(withHero(game, hero), chars, seed, { autoplay: true, scenes: false, skill: 0.9 });
  s.start();
  const starts = new Map();
  const landed = new Map(); // the hero's moves -> whom each one hit
  for (let i = 0; i < LONGEST && !["won", "lost"].includes(s.state); i++) {
    s.step({});
    if (s.phase !== "explore") sum.minutes += 1 / 3600;
    const swinging = s.fighters.filter((f) => f.team === "enemy" && f.state === "attack").length;
    if (swinging) add(sum, "swings");
    if (swinging > 1) add(sum, "together");
    for (const f of s.fighters) {
      const id = f.state === "attack" ? f.startId : null;
      if (id && starts.get(f.id) !== id && isLunge(f.moves[f.moveKey])) add(sum.rushes, f.team);
      starts.set(f.id, id);
    }
    for (const e of s.drain()) {
      if (e.type === "boons") s.chooseBoon(chooseBoon(s));
      if (e.type === "hit") {
        add(sum.damage[e.att.team], kindOf(e), e.damage);
        if (e.att === s.player && !e.bump) landed.set(s.player.startId, (landed.get(s.player.startId) ?? new Set()).add(e.o.id));
      }
      if (e.type === "hit" && e.throw && e.att === s.player) add(sum, "throws");
      if (e.type === "shot" && e.f === s.player) add(sum, "balls");
      if (e.type === "block" && e.shot && e.o.team === "enemy") add(sum, "guarded");
    }
  }
  for (const who of landed.values()) (add(sum, "blows"), who.size > 1 && add(sum, "wide"));
  if (s.state === "won") add(sum, "wins");
  else add(sum.lost, `fight ${s.wave + 1}`);
  sum.seconds.push(Math.round(s.frame / 60));
}

const out = [];
for (const hero of only.length ? only : heroesOf(game)) {
  const sum = { minutes: 0, swings: 0, together: 0, throws: 0, balls: 0, guarded: 0, blows: 0, wide: 0, wins: 0, lost: {}, seconds: [], rushes: { player: 0, enemy: 0 }, damage: { player: {}, enemy: {} } };
  for (let seed = 1; seed <= Number(games); seed++) play(hero, seed, sum);
  const rate = (n) => (n / sum.minutes).toFixed(1);
  const pct = (a, b) => `${Math.round((100 * a) / (b || 1))}%`;
  out.push(`${hero}: won ${sum.wins}/${games} ${JSON.stringify(sum.lost)}, seconds ${sum.seconds.join(" ")}`,
    `  hero's damage: ${shares(sum.damage.player)}`, `  foes' damage:  ${shares(sum.damage.enemy)}`,
    `  rushes a minute: hero ${rate(sum.rushes.player)}, foes ${rate(sum.rushes.enemy)}; two foes swinging at once ${pct(sum.together, sum.swings)}; blows landing on more than one ${pct(sum.wide, sum.blows)}`,
    `  throws a game ${(sum.throws / Number(games)).toFixed(1)}; balls guarded ${pct(sum.guarded, sum.balls)}`);
}
process.stdout.write(`${out.join("\n")}\n`);
