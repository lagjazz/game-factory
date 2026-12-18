// The operation (?op): war map -> briefing -> a sortie on a map drawn now -> debrief -> the war map again.
// The war is kept in the browser (store.js). ?op&bot lets the computer choose and play (the gate); &fresh starts a
// new war, &seed=N fixes its dice. See docs/ASHFALL_REPLAY_DESIGN.md for why each piece is there.
import { seeded } from "../../core/sim.js";
import { levelCount } from "../../td/levels.js";
import { CARDS, deal } from "./cards.js";
import { grade } from "./grade.js";
import { briefing, debrief, victory, warMap } from "./screens.js";
import { playable, sortieGame } from "./sortie.js";
import { choose, fitOnes, pairFor } from "./squad.js";
import { forget, load, save } from "./store.js";
import { heal, newWar, openNodes, settle } from "./war.js";

const query = new URLSearchParams(location.search);
const store = (() => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // a sandboxed page: the war lasts this visit
  }
})();

/** What the computer does on the war map: promotions first, then the first open stronghold. */
export function botMapAction(op, war) {
  const promoted = war.squad.find((s) => pairFor(s));
  if (promoted) return { type: "skill", id: promoted.id, skill: pairFor(promoted)[0] };
  const open = openNodes(op, war);
  return open.length ? { type: "node", id: open[0] } : null;
}

/** The computer's briefing: the first card that is not "alone", the two fittest, the newest gun. */
export function botPick(war, cards) {
  const fit = fitOnes(war.squad).sort((a, b) => b.xp - a.xp);
  return { card: cards.find((c) => c !== "alone") ?? cards[0], leader: fit[0].id, second: fit[1]?.id ?? null, sidearm: war.armory.at(-1) };
}

/** The env (ground, sky, light) baked for a level whose lighting matches; the first level's otherwise. */
async function envForLight(whole, lighting, envOf) {
  for (let i = 0; i < levelCount(whole); i++) {
    const env = await envOf(i);
    if (env.lighting === lighting) return env;
  }
  return envOf(0);
}

export async function runOperation(whole, gf, loading, playLevel, envOf) {
  const op = whole.operation;
  const bot = query.has("bot");
  const newSeed = () => Number(query.get("seed") ?? Math.floor(Math.random() * 1e6));
  if (query.has("fresh")) forget(whole, store);
  let war = load(whole, store) ?? newWar(op, newSeed());
  gf.op = { screen: "map" };
  let pick = null;
  let node = null;
  // the war map and the briefing, until a sortie is chosen
  while (!pick) {
    save(whole, war, store);
    gf.war = war;
    if (war.done) {
      gf.op.screen = "victory";
      if (bot) return;
      await victory(whole, war);
      war = newWar(op, newSeed());
      continue;
    }
    gf.op.screen = "map";
    const act = bot ? botMapAction(op, war) : await warMap(whole, war);
    if (!act) return;
    if (act.type === "heal") war = heal(war, act.id);
    if (act.type === "skill") war = { ...war, squad: war.squad.map((s) => (s.id === act.id ? choose(s, act.skill) : s)) };
    if (act.type === "reset") war = newWar(op, newSeed());
    if (act.type !== "node") continue;
    const cards = deal(seeded(war.seed * 131 + war.sorties * 17 + 3));
    gf.op = { screen: "briefing", cards };
    node = op.nodes.find((n) => n.id === act.id);
    pick = bot ? botPick(war, cards) : await briefing(whole, war, act.id, cards);
  }

  // the sortie: a new map from a new seed, the first one that passes the level check
  loading.say(`Drawing the map of ${node.name}`);
  await new Promise((r) => setTimeout(r, 30)); // let the words show before the work
  const spec = sortieGame(whole, war, { node: node.id, ...pick, seed: war.seed * 1000 + war.sorties * 7 + 1 });
  const { game, seed, par } = playable(spec);
  gf.op = { screen: "sortie", node: node.id, seed, par, card: pick.card };
  const env = await envForLight(whole, game.lighting, envOf);
  const lead = war.squad.find((s) => s.id === pick.leader);
  const second = spec.alone ? null : war.squad.find((s) => s.id === pick.second);
  const card = CARDS[pick.card];
  const intro = [
    `${card.name}: ${card.text}`,
    `You are ${lead.name}${second ? `; ${second.name} covers you` : ", alone"}. Par: ${Math.round(par / 60)} minutes.`,
    "A violet beacon marks an intel case deep in enemy ground: take it for more parts. Clear every fight, then reach the extraction point.",
  ].join("\n");
  await playLevel(game, env, gf, loading, {
    heading: `Sortie ${war.sorties + 1}: ${node.name}`,
    intro,
    after: async (result, sim) => {
      const ally = sim.units.find((u) => u.side === "us" && u !== sim.player && !u.def.vehicle);
      const g = grade({ won: result === "win", seconds: sim.time, par, shots: sim.stats.shots, hits: sim.stats.hits, hurt: sim.stats.hurt, hp: game.units.player.hp, allyAlive: Boolean(second && ally?.alive), intel: sim.stats.intel });
      const before = war.squad;
      const next = settle(op, war, { node: node.id, won: result === "win", grade: g, card: pick.card, leader: pick.leader, second: pick.second, hurt: sim.stats.hurt, allyAlive: Boolean(ally?.alive), alone: spec.alone });
      save(whole, next, store);
      gf.war = next;
      gf.op = { ...gf.op, screen: "debrief", grade: g, result };
      await debrief({ node, won: result === "win", grade: g, pay: next.parts - war.parts, war: next, before, intel: sim.stats.intel });
      if (!bot) location.search = "?op"; // the gate stays on the debrief to take its picture
      return "leave";
    },
  });
}
