// Who stands where in a generated town: the player at the west end, the exit at the east end, and for each
// zone with a fight its enemies in cover that faces the way the player comes (from the west), a few on patrol,
// some looking elsewhere so the player can creep up. Supplies before each fight, weapon cases where the brief says.
import { seeded } from "../../core/sim.js";
import { coverSpots, makeNav, pushOut, solidsOf } from "../map.js";
import { LANE, ROAD } from "./town.js";

const R = 0.45; // a soldier's radius, as in sim.js
const APART = 3.5; // enemies stand at least this far apart
const r1 = (v) => Math.round(v * 10) / 10;

/** The map part of game.json for a town (what solidsOf and the view read). */
export function mapOf(brief, town) {
  return {
    theme: brief.theme === "port" ? "coast" : brief.theme ?? "city", // a port's ground and sky are the coast's
    size: brief.size,
    cell: 2,
    flat: true,
    roads: {},
    cover: town.cover,
    town: { streets: town.streets, lanes: town.lanes, plazas: town.plazas, yards: town.yards, gardens: town.gardens, empty: town.empty, backdrop: town.backdrop, rounds: town.rounds, props: town.props, lawns: town.lawns, paths: town.paths, water: town.water, bridges: town.bridges, models: town.models, buildings: town.buildings.map(({ walls, ...b }) => b), zones: town.zones.map((z) => [r1(z.x0), r1(z.x1), z.sy, z.type])  },
    ...(town.port ? { port: town.port } : {}),
  };
}

/** Cover spots that hide one from the west (the wall is between the spot and the way the player comes). */
export function facingWest(spots, x0, x1) {
  return spots.filter((s) => s.nx > 0.5 && s.x > x0 && s.x < x1);
}

function spread(spots, n, rnd, taken) {
  const out = [];
  const pool = [...spots].sort(() => rnd() - 0.5);
  for (const s of pool) {
    if (out.length >= n) break;
    if ([...taken, ...out].some((o) => Math.hypot(o.x - s.x, o.y - s.y) < APART)) continue;
    out.push(s);
  }
  return out;
}

/** The enemies of one zone: {unit: count} from the brief, the tank (any vehicle) in the road. */
function enemiesOf(z, ctx) {
  const { rnd, spots, units, taken } = ctx;
  const groups = [];
  const [a, b] = [z.x0 + (z.x1 - z.x0) * 0.35, z.x1 - 2];
  for (const [unit, count] of Object.entries(z.fight)) {
    if (units[unit]?.vehicle) {
      for (let k = 0; k < count; k++) groups.push({ unit, at: [r1(z.x0 + (z.x1 - z.x0) * (0.65 + 0.1 * k)), r1(z.sy + (k % 2 ? 1 : -1) * 1.2)] });
      continue;
    }
    const picked = spread(facingWest(spots, a, b), count, rnd, taken);
    for (const s of picked) taken.push(s);
    // short of cover, stand in the east part of the street, somewhere one can walk to
    for (let k = 0; picked.length < count && k < 40; k++) {
      const [x, y] = ctx.free(z.x1 - 4 - k * 1.5, z.sy + (k % 2 ? 2 : -2));
      if (ctx.walkable(x, y) && [...taken, ...picked].every((o) => Math.hypot(o.x - x, o.y - y) >= APART)) picked.push({ x, y });
    }
    groups.push(...picked.map((s) => ({ unit, at: [r1(s.x), r1(s.y)] })));
  }
  // one walks the street, one looks away (east or along the street): a chance to creep up
  const foot = groups.filter((g) => !units[g.unit]?.vehicle);
  groups.push(...inRooms(z, ctx));
  if (foot.length >= 2) foot[0].patrol = [[r1(Math.max(z.x0 + 3, foot[0].at[0] - 8)), r1(z.sy + (rnd() - 0.5) * ROAD)]];
  if (foot.length >= 3) foot[foot.length - 1].face = [0, 90, 270][Math.floor(rnd() * 3)];
  return groups;
}

/** rooms: N in the brief: N more soldiers, each in a different house of the zone, behind its wall or window on
 *  the street side if there is a spot (else anywhere inside), so the houses have to be cleared too. */
function inRooms(z, ctx) {
  const { rnd, spots, taken, buildings } = ctx;
  const n = z.rooms ?? 0;
  if (!n) return [];
  const within = ([x0, y0, x1, y1], s, pad = 0.2) => s.x > x0 + pad && s.x < x1 - pad && s.y > y0 + pad && s.y < y1 - pad;
  // in the houses where the rest of the fight stands (past the first third): the way in keeps its cover
  const from = z.x0 + (z.x1 - z.x0) * 0.35;
  const houses = buildings.filter(({ foot: [x0, , x1] }) => x0 > from - 1 && (x0 + x1) / 2 < z.x1 - 1).sort(() => rnd() - 0.5);
  const out = [];
  for (const b of houses) {
    if (out.length >= n) break;
    const inside = spots.filter((s) => within(b.foot, s) && taken.every((o) => Math.hypot(o.x - s.x, o.y - s.y) >= APART));
    // facing the street (towards the street's line) and the way the player comes, if any such spot
    const toStreet = (s) => Math.sign(z.sy - s.y) === Math.sign(s.ny) || Math.abs(s.ny) < 0.5;
    const pick = inside.filter((s) => s.nx > 0.5).sort(() => rnd() - 0.5)[0] ?? inside.filter(toStreet).sort(() => rnd() - 0.5)[0] ?? inside[0];
    if (!pick) continue;
    taken.push(pick);
    out.push({ unit: z.roomUnit ?? "trooper", at: [r1(pick.x), r1(pick.y)], room: true });
  }
  return out;
}

/** fights, player, allies, exit, supplies and pickups for a town. */
export function placeFights(brief, town, units) {
  const rnd = seeded((brief.seed ?? 1) * 31 + 7);
  const map = mapOf(brief, town);
  const solids = solidsOf(map);
  const nav = makeNav(solids, R);
  const [X0, Y0, X1, Y1] = brief.size;
  const first = town.zones[0];
  const walkable = nav.region(X0 + 3, first.sy);
  const spots = coverSpots(solids, R).filter((s) => walkable(s.x, s.y)); // not in a gap between two houses
  const last = town.zones.at(-1);
  const free = (x, y) => pushOut(solids, x, y, R + 0.3);
  const taken = [];
  const fights = [];
  const supplies = [];
  const pickups = [];
  for (const z of town.zones) {
    if (z.pickup) pickups.push({ at: free(z.x0 + 4, z.sy + ROAD - 0.8).map(r1), weapon: z.pickup });
    if (!z.fight) continue;
    const groups = enemiesOf(z, { rnd, spots, units, taken, free, walkable, buildings: town.buildings });
    const fight = { name: z.name ?? z.type[0].toUpperCase() + z.type.slice(1), zone: [r1(z.x0), Y0, r1(z.x1), Y1], groups };
    if (z.later) fight.later = [{ after: z.later.after ?? 18, from: [r1(z.x1 - 2), r1(Y1 - LANE / 2)], groups: [{ unit: z.later.unit ?? "trooper", count: z.later.count ?? 2, at: [r1(z.x1 - 3), r1(Y1 - LANE / 2)] }] }];
    fights.push(fight);
    supplies.push(free(Math.max(X0 + 3, z.x0 - 5), z.sy - ROAD + 0.8).map(r1));
    if (z.supply) supplies.push(free(z.x0 + (z.x1 - z.x0) * 0.4, z.sy - ROAD + 0.8).map(r1)); // a second one in the thick of it
  }
  return {
    map,
    player: { unit: brief.player ?? "player", at: free(X0 + 3, first.sy).map(r1) },
    allies: (brief.allies ?? ["ally"]).map((unit, i) => ({ unit, at: free(X0 + 2, first.sy - 1.5 - i * 1.2).map(r1) })),
    exit: [r1(X1 - 4), last.sy, 3],
    fights,
    supplies,
    pickups,
    nav,
  };
}
