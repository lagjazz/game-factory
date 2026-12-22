// A winding route through a town (level.json with "rows"): the map is cut into bands stacked south to north,
// each band a street of zones like a one-street level. Row 1 runs west to east, row 2 back east to west, row 3
// west to east again. High walls stand between the bands with one gap at the turning end, so the only way to the
// exit is the whole snake, with its small fights one after another. Lanes behind the houses are closed with wire
// at some cross streets: a way round a fight, not a way past the level.
//
// Each row is made by the one-street generator (town.js, fights.js) in its own frame, as if the player came
// from the west, then mirrored when it runs east to west. See docs/guides/20-level-layout.md ("弯曲路线").
import { seeded } from "../../core/sim.js";
import { makeTown, sideWalls } from "./town.js";
import { mapOf, placeFights } from "./fights.js";
import { CROSS, LANE } from "./sizes.js";

export const TURN = 9; // width of the street at a row's end that turns into the next row
export const SEP = 8; // closed houses between two rows: no way through, and fights on either side are far enough apart not to hear each other
const round2 = (v) => Math.round(v * 100) / 100;
const r1 = (v) => Math.round(v * 10) / 10;

/** The bands of a route brief: [{y0, y1, dir, zones}], row 1 at the bottom (south), where the player starts. */
export function bandsOf(brief) {
  const [, Y0, , Y1] = brief.size;
  const n = brief.rows.length;
  const h = (Y1 - Y0 - SEP * (n - 1)) / n;
  return brief.rows.map((zones, k) => ({ k, y0: round2(Y0 + k * (h + SEP)), y1: round2(Y0 + k * (h + SEP) + h), dir: k % 2 ? -1 : 1, zones }));
}

// ---- mirroring a row's town and fights across the map's middle (x -> X0 + X1 - x) ----
const mirrorer = (X0, X1) => {
  const m = (x) => round2(X0 + X1 - x);
  const seg = ([ax, ay, bx, by, ...rest]) => [m(ax), ay, m(bx), by, ...rest];
  const rect = ([x0, y0, x1, y1, ...rest]) => [m(x1), y0, m(x0), y1, ...rest];
  const pt = ([x, y, ...rest]) => [m(x), y, ...rest];
  const side = { w: "e", e: "w" };
  const yaw = (a) => round2(Math.PI - a);
  return { m, seg, rect, pt, side, yaw };
};

function mirrorTown(t, M) {
  return {
    ...t,
    cover: t.cover.map(M.seg),
    rounds: t.rounds.map(M.pt),
    buildings: t.buildings.map((b) => ({ ...b, foot: M.rect(b.foot), walls: b.walls.map(M.seg), doors: b.doors.map(([x, y, s, kind, wide]) => [M.m(x), y, M.side[s] ?? s, kind, wide]) })),
    cars: t.cars.map(([x, y, turn]) => [M.m(x), y, round2(-turn)]),
    plazas: t.plazas.map(M.rect),
    yards: t.yards.map(M.rect),
    gardens: t.gardens.map(M.rect),
    streets: t.streets.map(M.rect),
    lanes: t.lanes.map(M.rect),
    empty: t.empty.map(M.rect),
    pits: t.pits.map(M.pt),
    lawns: t.lawns.map(M.rect),
    paths: t.paths.map(M.rect),
    water: t.water.map(M.rect),
    bridges: t.bridges.map(M.rect),
    models: t.models.map((o) => ({ ...o, at: M.pt(o.at), yaw: M.yaw(o.yaw) })),
    props: t.props.map((p) => ({ ...p, at: M.pt(p.at), ...(p.yaw !== undefined && { yaw: M.yaw(p.yaw) }) })),
    backdrop: t.backdrop.map(M.rect),
    zones: t.zones.map((z) => ({ ...z, x0: M.m(z.x1), x1: M.m(z.x0) })),
  };
}

function mirrorMade(made, M) {
  const group = (g) => ({ ...g, at: M.pt(g.at), ...(g.patrol && { patrol: g.patrol.map(M.pt) }), ...(g.face !== undefined && { face: (540 - g.face) % 360 }) });
  return {
    ...made,
    fights: made.fights.map((f) => ({ ...f, zone: M.rect(f.zone), groups: f.groups.map(group), ...(f.later && { later: f.later.map((l) => ({ ...l, from: M.pt(l.from), groups: l.groups.map(group) })) }) })),
    supplies: made.supplies.map(M.pt),
    pickups: made.pickups.map((p) => ({ ...p, at: M.pt(p.at) })),
    player: { ...made.player, at: M.pt(made.player.at) },
    allies: made.allies.map((a) => ({ ...a, at: M.pt(a.at) })),
    exit: M.pt(made.exit),
  };
}

/** How far one can go from (x, y) straight north (dy 1) or south (dy -1) before a wall: Infinity if none. */
function toWall(walls, x, y, dy) {
  let best = Infinity;
  for (const [ax, ay, bx, by] of walls) {
    if (x < Math.min(ax, bx) - 0.05 || x > Math.max(ax, bx) + 0.05) continue;
    const wy = ax === bx ? (dy > 0 ? Math.min(ay, by) : Math.max(ay, by)) : ay + ((by - ay) * (x - ax)) / (bx - ax);
    const d = (wy - y) * dy;
    if (d > 0.05 && d < best) best = d;
  }
  return best;
}

/** Wire across a back lane just past a cross street: from the row's edge to the first wall, so it closes the whole lane. */
function closeLanes(band, t) {
  const walls = [...t.cover.filter((c) => c[4] !== "wire"), ...t.buildings.flatMap((b) => b.walls)];
  const out = [];
  t.zones.slice(1).forEach((z, i) => {
    const x = round2(band.dir > 0 ? z.x0 + CROSS + 1.2 : z.x1 - CROSS - 1.2); // the cross street lies at the zone's near end
    const south = (i + band.k) % 2 === 0;
    const [edge, dy] = south ? [band.y0, 1] : [band.y1, -1];
    const reach = Math.min(toWall(walls, x, edge, dy), LANE + 3); // a lane is LANE wide, a little more beside a garden
    out.push([x, round2(edge + 0.3 * dy), x, round2(edge + (reach + 0.1) * dy), "wire"].map((v) => (typeof v === "number" ? round2(v) : v)));
  });
  return out;
}

/** The whole route: the town and the fights, as makeTown and placeFights give them for one street. */
export function makeRoute(brief, units) {
  const [X0, , X1] = brief.size;
  const bands = bandsOf(brief);
  const n = bands.length;
  const rnd = seeded((brief.seed ?? 1) * 53 + 11);
  const M = mirrorer(X0, X1);
  const town = { cover: [], rounds: [], buildings: [], cars: [], plazas: [], yards: [], gardens: [], streets: [], lanes: [], empty: [], pits: [], props: [], lawns: [], paths: [], water: [], bridges: [], models: [], backdrop: [], zones: [] };
  const made = { fights: [], supplies: [], pickups: [] };
  for (const band of bands) {
    // in the row's own frame the player comes from the west; the turn streets are left out at the ends
    const [a, b] = [band.k > 0 ? TURN : 0, band.k < n - 1 ? TURN : 0];
    const local = { ...brief, seed: (brief.seed ?? 1) * 101 + band.k, size: [X0 + a, band.y0, X1 - b, band.y1], zones: band.zones };
    delete local.rows;
    let t = makeTown(local);
    let f = placeFights(local, t, units);
    delete f.nav;
    // everyone looks towards where this row's player comes in (left alone, they would look at the start of the level)
    const [sx, sy] = f.player.at;
    const look = (g) => (g.face !== undefined ? g : { ...g, face: Math.round((Math.atan2(sy - g.at[1], sx - g.at[0]) * 180) / Math.PI + 360) % 360 });
    f.fights = f.fights.map((fight) => ({ ...fight, groups: fight.groups.map(look) }));
    if (band.dir < 0) {
      t = mirrorTown(t, M);
      f = mirrorMade(f, M);
    }
    for (const key of Object.keys(town)) if (key !== "zones" && key !== "backdrop") town[key].push(...t[key]);
    // the backdrop only where it is outside the whole map, not in the next row
    town.backdrop.push(...t.backdrop.filter(([x0, y0, x1]) => y0 >= brief.size[3] - 0.1 || x1 <= X0 || x0 >= X1));
    town.zones.push(...t.zones.map((z) => ({ ...z, dir: band.dir, y0: band.y0, y1: band.y1 })));
    town.cover.push(...closeLanes(band, t));
    made.fights.push(...f.fights);
    made.supplies.push(...f.supplies);
    made.pickups.push(...f.pickups);
    if (band.k === 0) Object.assign(made, { player: f.player, allies: f.allies });
    if (band.k === n - 1) made.exit = f.exit;
  }
  // the turns: an open street at the row's far end running into the next row; between the rows elsewhere, a strip
  // of closed one-storey houses with a wall on each side (no way in: they only fill the block)
  for (const band of bands.slice(0, -1)) {
    const next = bands[band.k + 1];
    const east = band.dir > 0;
    const [tx0, tx1] = east ? [X1 - TURN, X1] : [X0, X0 + TURN];
    town.streets.push([tx0, band.y0, tx1, next.y1].map(round2));
    const [w0, w1] = east ? [X0 + 0.4, tx0 - 0.4] : [tx1 + 0.4, X1 - 0.4];
    town.cover.push(...sideWalls(w0, band.y1, w1, band.y1, [], "high"), ...sideWalls(w0, next.y0, w1, next.y0, [], "high"));
    const end = east ? w1 : w0; // closed at the turning end too: the strip is no corridor
    town.cover.push(...sideWalls(end, band.y1, end, next.y0, [], "high"));
    for (let x = w0; x < w1 - 3; ) {
      const w = Math.min(w1 - x, 6 + rnd() * 5);
      if (w >= 3) town.backdrop.push([x + 0.3, band.y1 + 0.3, x + w - 0.3, next.y0 - 0.3, 3].map(round2));
      x += w;
    }
  }
  const map = mapOf({ ...brief, size: brief.size }, town);
  map.town.zones = town.zones.map((z) => [r1(z.x0), r1(z.x1), z.sy, z.type, z.dir, z.y0, z.y1]);
  map.town.rows = bands.map((b) => [b.y0, b.y1, b.dir]);
  return { town, made: { map, ...made } };
}
