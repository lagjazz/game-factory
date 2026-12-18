// The war map: strongholds linked by roads. Taking one opens its neighbours and pays its reward (a new gun for the
// armory, parts); the enemy now and then strikes back at ground already taken. Pure: every change is a new state.
import { seeded } from "../../core/sim.js";
import { CARDS } from "./cards.js";
import { SPOILS, XP } from "./grade.js";
import { afterSortie, fitOnes, newSquad, recruit } from "./squad.js";

export const VERSION = 1;
export const COUNTER = { after: 2, chance: 0.4, hold: 2 }; // from the 2nd node on, 40% a strike back; retake it within 2 sorties or lose it

export function newWar(op, seed = 1) {
  return { version: VERSION, seed, sorties: 0, taken: [], contested: {}, parts: 0, armory: [...(op.armory ?? ["rifle"])], squad: newSquad(seeded(seed)), best: {}, log: [], done: false };
}

const nodeOf = (op, id) => {
  const n = op.nodes.find((x) => x.id === id);
  if (!n) throw new Error(`no node ${id}`);
  return n;
};

/** The nodes one may attack now: next to ground taken (or a start), not taken, the final one only with enough around it. */
export function openNodes(op, war) {
  if (war.done) return [];
  return op.nodes
    .filter((n) => !war.taken.includes(n.id) || war.contested[n.id] !== undefined)
    .filter((n) => war.contested[n.id] !== undefined || (n.start && !war.taken.length) || n.links.some((l) => war.taken.includes(l)))
    .filter((n) => !n.final || n.links.filter((l) => war.taken.includes(l)).length >= (n.needs ?? 1))
    .map((n) => n.id);
}

/** The enemy's soldiers at a node's threat: from threat 2 they aim and react better. Not more health. */
export function withThreat(game, threat = 1) {
  const t = Math.max(0, threat - 1);
  if (!t) return game;
  const units = Object.fromEntries(
    Object.entries(game.units).map(([n, u]) => [n, n === "player" || n === "ally" ? u : { ...u, skill: Math.min(0.95, (u.skill ?? 0.4) + 0.05 * t), react: Math.max(0.15, (u.react ?? 0.6) - 0.05 * t) }]),
  );
  return { ...game, units };
}

/** The war after a sortie: who earned what, who was hurt, what was taken or lost. */
export function settle(op, war, { node, won, grade, card, leader, second, hurt = 0, allyAlive = true, alone = false }) {
  const n = nodeOf(op, node);
  const rnd = seeded(war.seed * 7919 + war.sorties * 31 + 1);
  const xp = XP[grade.letter] ?? 1;
  const hp = 100;
  let squad = war.squad.map((s) => {
    if (s.id === leader) return afterSortie(s, { xp, wounded: !won ? 2 : hurt > hp * 1.4 ? 1 : 0 });
    if (!alone && s.id === second) return afterSortie(s, { xp, wounded: allyAlive ? 0 : 2 });
    return afterSortie(s, { rested: true });
  });
  // never fewer than two fit to send: a recruit joins (the wounded stay on the roll)
  while (fitOnes(squad).length < 2) squad = [...squad, recruit(rnd, squad.map((s) => s.name))];
  let { taken, armory, parts, contested, best } = war;
  contested = Object.fromEntries(Object.entries(contested).map(([k, v]) => [k, v - 1]));
  const log = [...war.log];
  if (won) {
    const pay = Math.round((SPOILS[grade.letter] ?? 0) * (CARDS[card]?.reward ?? 1) * (n.threat ?? 1) + (n.reward?.parts ?? 0));
    parts += pay;
    if (!taken.includes(node)) {
      taken = [...taken, node];
      if (n.reward?.weapon && !armory.includes(n.reward.weapon)) armory = [...armory, n.reward.weapon];
    }
    delete contested[node];
    if (!best[node] || grade.score > best[node].score) best = { ...best, [node]: { letter: grade.letter, score: grade.score } };
    log.push(`${n.name} taken: ${grade.letter} (+${pay} parts)`);
  } else log.push(`${n.name}: the squad fell back`);
  // ground held too long under attack falls
  for (const [k, left] of Object.entries(contested)) {
    if (left > 0) continue;
    taken = taken.filter((t) => t !== k);
    delete contested[k];
    log.push(`${nodeOf(op, k).name} was lost to the counter-attack`);
  }
  // the enemy strikes back at taken ground (never the start, never the final)
  const targets = taken.filter((t) => t !== node && contested[t] === undefined && !nodeOf(op, t).start && !nodeOf(op, t).final);
  if (won && taken.length >= COUNTER.after && targets.length && rnd() < COUNTER.chance) {
    const t = targets[Math.floor(rnd() * targets.length)];
    contested = { ...contested, [t]: COUNTER.hold };
    log.push(`Counter-attack on ${nodeOf(op, t).name}: retake it within ${COUNTER.hold} sorties`);
  }
  const done = won && Boolean(n.final);
  return { ...war, squad, taken, armory, parts, contested, best, log: log.slice(-12), sorties: war.sorties + 1, done };
}

/** Spend parts to patch a wounded soldier up at once. */
export const HEAL_COST = 3;
export function heal(war, id) {
  const s = war.squad.find((x) => x.id === id);
  if (!s?.wounded || war.parts < HEAL_COST) return war;
  return { ...war, parts: war.parts - HEAL_COST, squad: war.squad.map((x) => (x.id === id ? { ...x, wounded: 0 } : x)) };
}
