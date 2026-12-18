// gf map-dress: an older hand-made map (low cover with no kind, ruins, a road) made to look like the generated
// towns, without changing how it plays. Plain low cover becomes a mix of barriers, sandbags, wrecked cars, crate
// stacks and rubble: every low kind is the same height and thickness to the sim (map.js topOf), so the fights are
// the same. Solid scenery goes on open ground away from the road, the cover and every place one walks to: trees,
// oil drums in twos and threes, storage tanks. A road that runs off the map gets a barricade across it (edges.js),
// unless the exit is there. See docs/guides/18-shooter.md ("老地图换装").
import { seeded } from "../../core/sim.js";
import { makeNav, segDistance, solidsOf } from "../map.js";
import { closeEdges } from "./edges.js";

export const SCENERY = ["tree", "barrel", "tank"];
const R = { tree: 0.45, barrel: 0.35, tank: 1.6 }; // solid radius: the trunk, the drum, the tank
const WANT = { tree: 6, barrel: 4, tank: 2 }; // trees, clusters of drums, tanks
const SHARE = [["rubble", 0.15], ["car", 0.2], ["crate", 0.15], ["sandbag", 0.25]]; // the rest stay barriers
const r2 = (v) => Math.round(v * 100) / 100;

/** Which kind each plain low segment becomes: rubble by the ruins, cars on the long ones, crates on the short. */
function kindsFor(map, rnd) {
  const plain = map.cover.map((c, i) => ({ i, c, len: Math.hypot(c[2] - c[0], c[3] - c[1]), key: rnd() })).filter(({ c }) => !c[4] || c[4] === "low");
  const n = plain.length;
  const ruinNear = ({ c }) => Math.min(Infinity, ...(map.ruins ?? []).map(([x, y, r]) => segDistance(c[0], c[1], c[2], c[3], x, y).d - r));
  const pick = (list, count, by) => list.sort(by).slice(0, count);
  const out = new Map();
  let left = [...plain];
  const take = (kind, list) => {
    for (const p of list) out.set(p.i, kind);
    left = left.filter((p) => !out.has(p.i));
  };
  for (const [kind, share] of SHARE) {
    const count = Math.round(n * share);
    if (kind === "rubble") take(kind, pick([...left], count, (a, b) => ruinNear(a) - ruinNear(b) || a.key - b.key));
    else if (kind === "car") take(kind, pick(left.filter((p) => p.len >= 2.5), count, (a, b) => a.key - b.key));
    else if (kind === "crate") take(kind, pick([...left], count, (a, b) => a.len - b.len || a.key - b.key));
    else take(kind, pick([...left], count, (a, b) => a.key - b.key));
  }
  return out;
}

/** Points one must be able to walk to, and must not find a tree standing on. */
function keepPoints(game) {
  return [game.player.at, game.exit, ...(game.allies ?? []).map((a) => a.at), ...(game.supplies ?? []), ...(game.pickups ?? []).map((p) => p.at), ...game.fights.flatMap((f) => [...f.groups.map((g) => g.at), ...(f.later ?? []).flatMap((l) => [l.from, ...l.groups.map((g) => g.at)].filter(Boolean))])];
}

/** Room for a thing of radius r at (x, y): off the road, clear of cover, ruins, other scenery and the keep points. */
function roomAt(game, placed, keep, x, y, r) {
  const [x0, y0, x1, y1] = game.map.size;
  if (x < x0 + 1 + r || x > x1 - 1 - r || y < y0 + 1 + r || y > y1 - 1 - r) return false;
  for (const [ax, ay, bx, by] of game.map.cover) if (segDistance(ax, ay, bx, by, x, y).d < r + 2.2) return false;
  for (const road of Object.values(game.map.roads ?? {})) for (let i = 1; i < road.length; i++) if (segDistance(...road[i - 1], ...road[i], x, y).d < r + 3.2) return false;
  for (const [rx, ry, rr] of game.map.ruins ?? []) if (Math.hypot(rx - x, ry - y) < rr + r + 0.8) return false;
  for (const [kx, ky] of keep) if (Math.hypot(kx - x, ky - y) < r + 3.2) return false;
  for (const p of placed) if (Math.hypot(p.at[0] - x, p.at[1] - y) < p.r + r + 0.4) return false;
  return true;
}

function placeScenery(game, rnd) {
  const keep = keepPoints(game);
  const [x0, y0, x1, y1] = game.map.size;
  const spots = [];
  for (let x = x0 + 1.5; x < x1 - 1.5; x += 1) for (let y = y0 + 1.5; y < y1 - 1.5; y += 1) spots.push([x + (rnd() - 0.5) * 0.6, y + (rnd() - 0.5) * 0.6, rnd()]);
  // nearer the map's edges first: scenery frames the fight, it does not stand in the middle of it
  const edge = ([, y, k]) => Math.min(y - y0, y1 - y) * 0.15 + k;
  spots.sort((a, b) => edge(a) - edge(b));
  const placed = [];
  const apart = (x, y, d) => placed.every((p) => Math.hypot(p.at[0] - x, p.at[1] - y) > d);
  for (const kind of ["tank", "tree", "barrel"]) {
    let n = 0;
    for (const [x, y] of spots) {
      if (n >= WANT[kind]) break;
      const r = R[kind];
      if (!apart(x, y, kind === "tree" ? 7 : 9) || !roomAt(game, placed, keep, x, y, r)) continue;
      if (kind === "barrel") {
        // two or three drums together
        const group = [[x, y]];
        const count = rnd() < 0.5 ? 2 : 3;
        for (let k = 1; k < count; k++) {
          const a = rnd() * Math.PI * 2;
          const [bx, by] = [x + Math.cos(a) * 0.78, y + Math.sin(a) * 0.78];
          // drums of one group stand touching (0.78 m apart, 0.7 m wide); the rest keep their distance
          if (roomAt(game, placed, keep, bx, by, r) && group.every(([gx, gy]) => Math.hypot(gx - bx, gy - by) > 0.72)) group.push([bx, by]);
        }
        placed.push(...group.map(([gx, gy]) => ({ kind, at: [r2(gx), r2(gy)], r })));
      } else placed.push({ kind, at: [r2(x), r2(y)], r, ...(kind === "tree" && { size: r2(0.8 + rnd() * 0.35) }) });
      n++;
    }
  }
  return placed;
}

/** Everything one must reach can still be reached with the scenery standing; otherwise the last pieces go. */
function stillOpen(game, props) {
  const keep = keepPoints(game);
  let list = [...props];
  while (list.length) {
    const reach = makeNav(solidsOf({ ...game.map, props: list }), 0.45).region(...game.player.at);
    if (keep.every(([x, y]) => reach(x, y))) return list;
    list = list.slice(0, -1);
  }
  return list;
}

/** A new game with the map dressed; the old one is left as it was. */
export function redress(game, seed = 1) {
  const rnd = seeded(seed * 71 + 5);
  const kinds = kindsFor(game.map, rnd);
  const cover = game.map.cover.map((c, i) => (kinds.has(i) && kinds.get(i) !== "low" ? [...c.slice(0, 4), kinds.get(i)] : [...c]));
  cover.push(...closeEdges(game.map, game.exit).cover); // the road where it leaves the map: a barricade, at the end of the list
  const dressed = { ...game, map: { ...game.map, cover } };
  const props = stillOpen(dressed, placeScenery(dressed, rnd));
  return { ...dressed, map: { ...dressed.map, props } };
}
