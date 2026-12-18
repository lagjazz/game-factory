// Is a shooter map any good to fight in? Numbers and plain problems, for gf level-check (and any hand-made
// map too): can one walk everywhere that matters, does each fight give both sides cover facing the right way,
// is the open ground between them neither a corridor nor a killing field, and is there more than one way in.
import { coverSpots, makeNav, pushOut, segDistance, solidsOf } from "../map.js";

const R = 0.45;
export const RULES = {
  playerCover: 3, // cover spots facing the enemy on the way into a fight
  inCover: 0.6, // share of the enemies on foot standing in cover that faces the player's way
  gap: [4, 25], // metres from the player's nearest cover to the nearest enemy (4: across a room or a street)
  routes: 2, // separate ways from the edge of a fight to its enemies
  apart: 20, // metres between the enemies of two fights
};

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** How many separate ways lead from a to b (up to 3): each found way is blocked along its middle and we look again. */
export function countRoutes(solids, a, b, ways = []) {
  const nav = makeNav(solids, R);
  let blocked = solids;
  let n = 0;
  let current = nav;
  for (; n < 3; n++) {
    const path = current.path(a[0], a[1], b[0], b[1]);
    if (!path.length || dist(path.at(-1), b) > 1) break;
    const pts = [a, ...path];
    ways.push(pts);
    const plugs = [];
    let run = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const len = dist(pts[i], pts[i + 1]);
      for (let t = 0; t < len; t += 2.5, run += 2.5) {
        const p = [pts[i][0] + ((pts[i + 1][0] - pts[i][0]) * t) / len, pts[i][1] + ((pts[i + 1][1] - pts[i][1]) * t) / len];
        if (dist(p, a) > 7 && dist(p, b) > 7) plugs.push({ x: p[0], y: p[1], r: 2.2 });
      }
    }
    if (!plugs.length) {
      n++;
      break; // a straight short way: nothing to block, count it and stop
    }
    blocked = { ...blocked, rounds: [...blocked.rounds, ...plugs] };
    current = makeNav(blocked, R);
  }
  return n;
}

function fightReport(game, f, solids, spots, units) {
  // dir: 1 when the player comes at the fight from the west, -1 from the east (a route's second row)
  const { dir = 1 } = f;
  const [x0, , x1] = f.zone;
  const near = dir > 0 ? x0 : x1; // the end the player comes in by
  const band = (s) => f.band === undefined || (s.y > f.band[0] && s.y < f.band[1]);
  const foot = f.groups.filter((g) => !units[g.unit]?.vehicle).map((g) => g.at);
  const all = f.groups.map((g) => g.at);
  const firstX = dir > 0 ? Math.min(...all.map((p) => p[0])) : Math.max(...all.map((p) => p[0]));
  const inCover = foot.length ? foot.filter((p) => spots.some((s) => s.nx * dir > 0.5 && Math.hypot(s.x - p[0], s.y - p[1]) < 0.8)).length / foot.length : 1;
  const mine = spots.filter((s) => band(s) && s.nx * dir < -0.5 && (s.x - near) * dir > -10 && (firstX - s.x) * dir > 4 && all.some((p) => Math.hypot(s.x - p[0], s.y - p[1]) < 25));
  const gap = mine.length ? Math.min(...mine.map((s) => Math.min(...all.map((p) => Math.hypot(s.x - p[0], s.y - p[1]))))) : Infinity;
  // the ways in are counted from 12 m back up the street: how one can come at the fight, not the last steps
  const [X0, , X1] = game.map.size;
  const entry = pushOut(solids, Math.min(X1 - 1, Math.max(X0 + 1, near - 12 * dir)), f.before ?? f.street ?? game.player.at[1], R + 0.2);
  const mid = all.reduce((s, p) => [s[0] + p[0] / all.length, s[1] + p[1] / all.length], [0, 0]);
  const target = all.reduce((best, p) => (dist(p, mid) < dist(best, mid) ? p : best), all[0]);
  const ways = [];
  const routes = countRoutes(solids, entry, target, ways);
  return { name: f.name, enemies: all.length, inCover: Math.round(inCover * 100) / 100, playerCover: mine.length, gap: Math.round(gap * 10) / 10, routes, ways, entry };
}

/** The report: {ok, problems, fights, buildings, sealed}. `ways` (the routes found) are for the plan picture. */
export function scoreMap(game) {
  const solids = solidsOf(game.map);
  const spots = coverSpots(solids, R);
  const nav = makeNav(solids, R);
  const units = game.units ?? {};
  const problems = [];
  const start = game.player.at;
  const walkable = nav.region(start[0], start[1]);
  const reach = (p, what) => {
    if (!walkable(p[0], p[1])) problems.push(`${what} at [${p.map((v) => Math.round(v * 10) / 10)}] cannot be reached from the player's start`);
  };
  reach(game.exit, "the exit");
  for (const [i, s] of (game.supplies ?? []).entries()) reach(s, `supplies[${i}]`);
  for (const [i, a] of (game.pickups ?? []).entries()) reach(a.at, `pickups[${i}] (${a.weapon})`);
  const fights = game.fights.map((f, i) => {
    const zones = game.map.town?.zones ?? [];
    // a zone is [x0, x1, street y, type] and, in a route, [..., dir, band y0, band y1]
    const cy = (f.zone[1] + f.zone[3]) / 2;
    const at = zones.findIndex(([a, b, , , , y0, y1]) => f.zone[0] >= a - 0.5 && f.zone[0] < b && (y0 === undefined || (cy > y0 && cy < y1)));
    const z = zones[at] ?? [];
    const prev = zones[at - 1];
    const before = prev && prev[5] === z[5] ? prev[2] : undefined; // the zone before it in the same row
    const r = fightReport(game, { ...f, street: z[2], before, dir: z[4] ?? 1, band: z[5] === undefined ? undefined : [z[5], z[6]] }, solids, spots, units);
    const where = `fights[${i}] "${f.name}"`;
    for (const g of f.groups) if (!units[g.unit]?.vehicle) reach(g.at, `${where}: ${g.unit}`);
    if (r.playerCover < RULES.playerCover) problems.push(`${where}: only ${r.playerCover} cover spots facing the enemy on the way in (want ${RULES.playerCover}+): add low cover or a house west of the enemy`);
    if (r.inCover < RULES.inCover) problems.push(`${where}: only ${Math.round(r.inCover * 100)}% of the enemies stand in cover facing the player (want ${RULES.inCover * 100}%+)`);
    if (r.gap < RULES.gap[0]) problems.push(`${where}: the player's cover is only ${r.gap} m from an enemy (want ${RULES.gap[0]}+)`);
    if (r.gap > RULES.gap[1]) problems.push(`${where}: ${r.gap} m of open ground from the player's last cover to the enemy (want at most ${RULES.gap[1]})`);
    if (r.routes < RULES.routes) problems.push(`${where}: only ${r.routes} way to the enemy (want ${RULES.routes}+: a back lane, an alley or a house to go through)`);
    return r;
  });
  for (let i = 0; i < game.fights.length; i++)
    for (let j = i + 1; j < game.fights.length; j++) {
      const d = Math.min(...game.fights[i].groups.flatMap((a) => game.fights[j].groups.map((b) => dist(a.at, b.at))));
      if (d < RULES.apart) problems.push(`fights[${i}] and fights[${j}]: enemies only ${Math.round(d)} m apart (want ${RULES.apart}+, or one fight wakes the other)`);
    }
  // every room of every house can be walked into
  const houses = game.map.town?.buildings ?? [];
  let sealed = 0;
  for (const [i, b] of houses.entries()) {
    const [x0, y0, x1, y1] = b.foot;
    const rooms = y1 - y0 >= 8 ? [[y0, (y0 + y1) / 2], [(y0 + y1) / 2, y1]] : [[y0, y1]];
    for (const [ry0, ry1] of rooms) {
      // a room is reached when any spot in it one can stand on is reached (rubble may wall off a corner)
      const cells = [];
      for (let y = ry0 + 0.75; y < ry1 - 0.5; y += 0.5) for (let x = x0 + 0.75; x < x1 - 0.5; x += 0.5) if (nav.isOpen(x, y)) cells.push([x, y]);
      if (!cells.length || cells.some(([x, y]) => walkable(x, y))) continue;
      sealed++;
      problems.push(`map.town.buildings[${i}]: a room at [${Math.round((x0 + x1) / 2)},${Math.round((ry0 + ry1) / 2)}] has no way in`);
    }
  }
  // nothing stands in a doorway (houses' own walls are its jambs)
  for (const [i, b] of houses.entries())
    for (const [x, y, side] of b.doors ?? [])
      for (const [ax, ay, bx, by, kind = "low"] of game.map.cover) {
        if (kind === "wall" || kind === "sill" || kind === "ruin") continue;
        if (segDistance(ax, ay, bx, by, x, y).d < 1.1) problems.push(`map.town.buildings[${i}]: a ${kind} blocks its doorway on the ${side} side at [${Math.round(x)}, ${Math.round(y)}]`);
      }
  return { ok: problems.length === 0, problems, fights, buildings: houses.length, sealed, cover: game.map.cover.length, spots: spots.length };
}
