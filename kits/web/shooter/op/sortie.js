// One sortie: the node's brief, the card, the squad and the gun carried -> a game.json for the sim, on a map made
// now from a fresh seed. Only maps that pass the level check are played (the same check as gf level-check), so every
// sortie is new and every one is fair.
import { levelOf } from "../../td/levels.js";
import { makeNav, pushOut, solidsOf } from "../map.js";
import { buildLevel } from "../level/build.js";
import { scoreMap } from "../level/score.js";
import { R } from "../sim.js";
import { applyCard } from "./cards.js";
import { withSquad } from "./squad.js";
import { withThreat } from "./war.js";

export const TRIES = 12; // seeds tried in a row before giving up (20 of 20 briefs pass within 2 in practice)
export const PAR = { fight: 100, walk: 90 }; // seconds a good squad needs: per fight, and to walk the route

/** The sortie as chosen on the briefing screen, before its map is made. */
export function sortieGame(whole, war, { node: id, card, leader, second, sidearm, seed = 1 }) {
  const op = whole.operation;
  const node = op.nodes.find((n) => n.id === id);
  if (!node) throw new Error(`no node ${id}`);
  const brief = op.briefs[node.brief];
  if (!brief) throw new Error(`node ${id}: no brief ${node.brief}`);
  const { levels, operation, ...base } = levelOf(whole, node.level ?? 1);
  const c = applyCard(card, { game: withThreat(base, node.threat ?? 1), brief });
  const lead = war.squad.find((s) => s.id === leader);
  const two = c.alone ? null : war.squad.find((s) => s.id === second);
  if (!lead) throw new Error(`no soldier ${leader}`);
  let game = withSquad(c.game, lead, two);
  const first = game.units.player.weapons?.[0] ?? game.units.player.weapon;
  const guns = [first];
  if (sidearm && sidearm !== first && war.armory.includes(sidearm) && game.weapons[sidearm]) guns.push(sidearm);
  if (c.carry && !guns.includes(c.carry.weapon)) {
    const name = `${c.carry.weapon}_drop`;
    const w = game.weapons[c.carry.weapon];
    game = { ...game, weapons: { ...game.weapons, [name]: { ...w, ammo: Math.max(0, c.carry.rounds - (w.mag ?? 0)) } } };
    guns.push(name);
  }
  game = { ...game, units: { ...game.units, player: { ...game.units.player, weapons: guns } } };
  const lighting = c.lighting ?? node.lighting ?? base.lighting;
  return { game: { ...game, title: node.name, lighting, intro: node.intro ?? base.intro }, brief: c.brief, seed, alone: Boolean(c.alone || !two) };
}

/** The first seed from `seed` on whose map passes the check: {game (with map, fights, intel), seed, par}. */
export function playable({ game, brief, seed, alone }, tries = TRIES) {
  const problems = [];
  for (let s = seed; s < seed + tries; s++) {
    const { made } = buildLevel({ ...brief, seed: s }, game.units);
    const g = { ...game, ...made, allies: alone ? [] : made.allies };
    const report = scoreMap(g);
    if (!report.ok) {
      problems.push(`seed ${s}: ${report.problems[0]}`);
      continue;
    }
    const intel = intelSpot(g);
    const par = PAR.fight * g.fights.length + PAR.walk;
    return { game: { ...g, intel: intel?.at ?? null }, seed: s, par };
  }
  throw new Error(`no fair map in ${tries} seeds from ${seed}: ${problems.slice(0, 3).join("; ")}`);
}

/** Where the intel case lies: in the middle fight's ground, at its far corner from the way in, where one can walk. */
export function intelSpot(game) {
  if (!game.fights?.length) return null;
  const fight = Math.floor(game.fights.length / 2);
  const [x0, y0, x1, y1] = game.fights[fight].zone;
  const solids = solidsOf(game.map);
  const reach = makeNav(solids, R).region(...game.player.at);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  let best = null;
  for (let x = x0 + 1; x <= x1 - 1; x += 1.5) {
    for (let y = y0 + 1; y <= y1 - 1; y += 1.5) {
      const [px, py] = pushOut(solids, x, y, R + 0.3);
      if (Math.hypot(px - x, py - y) > 0.01 || !reach(x, y)) continue;
      const d = Math.hypot(x - cx, y - cy) - 0.4 * Math.hypot(x - game.player.at[0], y - game.player.at[1]) / 10;
      if (!best || d > best.d) best = { at: [+x.toFixed(2), +y.toFixed(2)], d };
    }
  }
  return best ? { at: best.at, fight } : null;
}
