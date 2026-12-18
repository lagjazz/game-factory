// Players made of code, to find out whether a level is fair before anyone looks at it.
//   smart: plans for the coming waves       novice: builds anything near the road       one: smart, but only one kind of tower
import { seeded } from "../core/sim.js";
import { canHit, damageTo, levelOf } from "./sim.js";

const LOOK_AHEAD = [1, 0.8, 0.5];
const THINK_S = 0.5;

function sitesOf(sim, reach) {
  const { size: [x0, y0, x1, y1], cell } = sim.game.map;
  const out = [];
  for (let x = x0 + cell / 2; x < x1; x += cell)
    for (let y = y0 + cell / 2; y < y1; y += cell) {
      const [cx, cy] = sim.cellAt(x, y);
      if (!sim.whyNot(cx, cy) && sim.roads.some((r) => r.distance(cx, cy) < reach)) out.push([cx, cy]);
    }
  return out;
}

// metres of a route that a tower at (x, y) can shoot at
function coverage(memo, name, route, x, y, s) {
  const key = `${name} ${x} ${y} ${s.range} ${s.minRange}`;
  if (!memo.has(key)) {
    let n = 0;
    for (let d = 0; d < route.length; d += 0.5) {
      const p = route.at(d);
      const far = Math.hypot(p.x - x, p.y - y);
      if (far <= s.range && far >= s.minRange) n += 0.5;
    }
    memo.set(key, n);
  }
  return memo.get(key);
}

function threats(sim) {
  const out = [];
  const main = Object.keys(sim.game.map.roads)[0];
  for (const [i, weight] of LOOK_AHEAD.entries())
    for (const g of sim.game.waves[sim.wave + (sim.wave < 0 || sim.rest !== null ? 1 : 0) + i]?.groups ?? []) {
      const def = sim.game.enemies[g.enemy];
      const hp = def.hp * (g.hp ?? 1);
      out.push({ g, def, hp, need: hp * g.count * 1.4, weight: weight * g.count * (def.leak ?? 1), route: (g.road ?? main) + (def.air ? "/air" : "") });
    }
  return out;
}

// how much damage one tower can do to a whole group as it passes
function power(sim, memo, s, x, y, th) {
  if (!canHit(s, th.def)) return 0;
  const metres = coverage(memo, th.route, sim.routes[th.route], x, y, s);
  if (!metres) return 0;
  const seconds = metres / th.def.speed + (th.g.count - 1) * th.g.every;
  const crowd = s.splash ? Math.min(3, 1 + (s.splash * 1.2) / Math.max(0.5, th.def.speed * th.g.every)) : 1;
  return Math.min(th.hp, damageTo(th.def, s.damage, s.pierce)) * s.rate * crowd * seconds;
}

function bestMove(sim, memo, types, random) {
  const list = threats(sim);
  const have = list.map((th) => sim.towers.reduce((n, t) => n + power(sim, memo, levelOf(t.def, t.level), t.x, t.y, th), 0));
  const worth = (i, extra) => list[i].weight * (Math.exp(-have[i] / list[i].need) - Math.exp(-(have[i] + extra) / list[i].need));
  let best = null;
  const offer = (cost, gain, act) => {
    const score = (gain / cost) * (0.85 + random() * 0.3);
    if (gain > 1e-4 && (!best || score > best.score)) best = { score, cost, act };
  };
  for (const t of sim.towers) {
    const up = t.def.upgrades?.[t.level];
    if (!up) continue;
    const [now, then] = [levelOf(t.def, t.level), levelOf(t.def, t.level + 1)];
    offer(up.cost, list.reduce((n, th, i) => n + worth(i, power(sim, memo, then, t.x, t.y, th) - power(sim, memo, now, t.x, t.y, th)), 0), () => sim.upgrade(t.id));
  }
  for (const type of types) {
    const def = sim.game.towers[type];
    for (const [x, y] of sitesOf(sim, 7)) offer(def.cost, list.reduce((n, th, i) => n + worth(i, power(sim, memo, levelOf(def, 0), x, y, th)), 0), () => sim.build(type, x, y));
  }
  return best;
}

function bombard(sim) {
  const { radius } = sim.game.strike ?? {};
  if (!radius || sim.strikeReady > 0) return;
  const ground = sim.enemies.filter((e) => !e.def.air);
  let best = [0, null];
  for (const c of ground) {
    const p = c.route.at(c.d + c.def.speed * sim.game.strike.delay);
    const sum = ground.reduce((n, e) => n + (Math.hypot(e.x - c.x, e.y - c.y) < radius ? Math.min(e.hp, sim.game.strike.damage) : 0), 0);
    if (sum > best[0]) best = [sum, p];
  }
  if (best[0] > sim.game.strike.damage * 1.5) sim.callStrike(best[1].x, best[1].y);
}

export function makeBot(name, seed = 1, only = null) {
  const random = seeded(seed * 77);
  const memo = new Map();
  let next = 0;
  return (sim) => {
    if (sim.time < next || sim.result) return;
    next = sim.time + THINK_S;
    const types = only ? [only] : Object.keys(sim.game.towers);
    let move;
    if (name === "novice") {
      const type = types[Math.floor(random() * types.length)];
      const sites = sitesOf(sim, 6);
      const weak = sim.towers.filter((t) => t.def.upgrades?.[t.level]);
      const site = sites[Math.floor(random() * sites.length)];
      if (weak.length && random() < 0.35) {
        const t = weak[Math.floor(random() * weak.length)];
        move = { cost: t.def.upgrades[t.level].cost, act: () => sim.upgrade(t.id) };
      } else if (site) move = { cost: sim.game.towers[type].cost, act: () => sim.build(type, ...site) };
    } else {
      move = bestMove(sim, memo, types, random);
      bombard(sim);
    }
    if (move && move.cost <= sim.money) {
      move.act();
      next = sim.time; // spend the rest at once
    } else if (sim.wave < 0) sim.callWave();
  };
}
