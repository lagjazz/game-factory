// Underground works, decks and gorges from a plan (level file with "theme": "works"): rooms and halls cut out of solid
// ground, pits one can shoot over but not cross, gates that a switch, a key, a cleared room or the clock opens, water that
// drains, pads that carry one across. The plan is written by hand, because the route is the game: it doubles back, crosses over
// itself and comes home through doors that were shut. This turns it into walls, cover and foes (the parts of game.json),
// and walks it (walkWorks) to prove that it can be done and how long the way is.
// See docs/guides/20-level-layout.md ("据点").
import { seeded } from "../../core/sim.js";
import { coverSpots, makeNav, pushOut, segDistance, solidsOf, THICK } from "../map.js";

const R = 0.45;
const LONGEST = 11; // metres of one piece of wall
const APART = 3.2;
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const inside = ([x0, y0, x1, y1], x, y, m = 0) => x > x0 + m && x < x1 - m && y > y0 + m && y < y1 - m;
const rectOf = (p) => (Array.isArray(p) ? p : p.at); // (an array has a method called at)
const mid = ([x0, y0, x1, y1]) => [(x0 + x1) / 2, (y0 + y1) / 2];

/** The plan on a grid of metres: at(x, y) is "floor", "pit" or "rock" for the square whose south-west corner is (x, y). */
export function rasterOf(plan) {
  const [X0, Y0, X1, Y1] = plan.size;
  const w = X1 - X0;
  const h = Y1 - Y0;
  const cells = new Uint8Array(w * h); // 0 rock, 1 floor, 2 pit
  const fill = ([x0, y0, x1, y1], v, only = null) => {
    for (let y = Math.max(Y0, y0); y < Math.min(Y1, y1); y++) for (let x = Math.max(X0, x0); x < Math.min(X1, x1); x++) {
      const k = (y - Y0) * w + x - X0;
      if (only === null || cells[k] === only) cells[k] = v;
    }
  };
  for (const p of plan.pits ?? []) fill(rectOf(p), 2);
  for (const r of [...Object.values(plan.rooms), ...(plan.halls ?? []).map((at) => ({ at }))]) fill(r.at, 1);
  for (const p of plan.wells ?? []) fill(rectOf(p), 2); // pits inside rooms
  for (const b of plan.blocks ?? []) fill(b, 0);
  const at = (x, y) => (x < X0 || y < Y0 || x >= X1 || y >= Y1 ? "rock" : ["rock", "floor", "pit"][cells[(y - Y0) * w + x - X0]]);
  return { X0, Y0, X1, Y1, w, h, at };
}

/** Where two kinds of ground meet, as straight runs: [[ax, ay, bx, by, a, b]]; a is the kind on the left/below, b right/above. */
export function edgesOf(g) {
  const out = [];
  const run = (vertical) => {
    const [u0, u1, v0, v1] = vertical ? [g.X0, g.X1, g.Y0, g.Y1] : [g.Y0, g.Y1, g.X0, g.X1];
    for (let u = u0; u <= u1; u++) {
      let open = null;
      for (let v = v0; v <= v1; v++) {
        const a = v < v1 ? (vertical ? g.at(u - 1, v) : g.at(v, u - 1)) : null;
        const b = v < v1 ? (vertical ? g.at(u, v) : g.at(v, u)) : null;
        const kind = v < v1 && a !== b ? `${a} ${b}` : null;
        if (open && (kind !== open.kind || v - open.from >= LONGEST)) {
          const [ka, kb] = open.kind.split(" ");
          out.push(vertical ? [u, open.from, u, v, ka, kb] : [open.from, u, v, u, ka, kb]);
          open = null;
        }
        if (kind && !open) open = { kind, from: v };
      }
    }
  };
  run(true);
  run(false);
  return out;
}

/** Rock and pits as few rectangles (for the picture): [[x0, y0, x1, y1]]. */
export function rectsOf(g, kind) {
  const done = new Set();
  const out = [];
  const free = (x, y) => g.at(x, y) === kind && !done.has(`${x},${y}`);
  for (let y = g.Y0; y < g.Y1; y++) for (let x = g.X0; x < g.X1; x++) {
    if (!free(x, y)) continue;
    let x1 = x + 1;
    while (x1 < g.X1 && free(x1, y)) x1++;
    let y1 = y + 1;
    const row = (yy) => {
      for (let i = x; i < x1; i++) if (!free(i, yy)) return false;
      return true;
    };
    while (y1 < g.Y1 && row(y1)) y1++;
    for (let j = y; j < y1; j++) for (let i = x; i < x1; i++) done.add(`${i},${j}`);
    out.push([x, y, x1, y1]);
  }
  return out;
}

const pitAt = (plan, x, y) => [...(plan.wells ?? []), ...(plan.pits ?? [])].find((p) => inside(rectOf(p), x, y));

/** Walls round every floor, their faces on its edge; a low bank where the floor ends at a pit. */
function wallsOf(plan, g) {
  const cover = [];
  const banks = []; // banks of water that can be drained: they go when it goes
  const t = THICK / 2;
  for (const [ax, ay, bx, by, a, b] of edgesOf(g)) {
    if (a !== "floor" && b !== "floor" && !(a === "pit" || b === "pit")) continue;
    const upright = ax === bx;
    if (a !== "floor" && b !== "floor" && (upright ? ax === g.X0 || ax === g.X1 : ay === g.Y0 || ay === g.Y1)) continue; // the void runs off the map
    if ([a, b].includes("rock")) {
      const s = a === "rock" ? -t : t; // into the rock
      cover.push(upright ? [r2(ax + s), ay, r2(bx + s), by, "solid"] : [ax, r2(ay + s), bx, r2(by + s), "solid"]);
      continue;
    }
    const s = a === "pit" ? -t : t;
    const seg = upright ? [r2(ax + s), ay, r2(bx + s), by, "bank"] : [ax, r2(ay + s), bx, r2(by + s), "bank"];
    const pit = pitAt(plan, ...(upright ? [ax + (a === "pit" ? -0.5 : 0.5), (ay + by) / 2] : [(ax + bx) / 2, ay + (a === "pit" ? -0.5 : 0.5)]));
    if (pit?.drain) banks.push({ id: pit.drain, wall: seg });
    else cover.push(seg);
  }
  return { cover, banks };
}

/** A line of a length about a point, along x or along y. */
const lineAt = (x, y, len, alongX) => (alongX ? [x - len / 2, y, x + len / 2, y] : [x, y - len / 2, x, y + len / 2]);

/** Low cover across the way in ranks, staggered from one rank to the next, never closing a rank from wall to wall. */
function coverIn(room, plan, rnd, clear) {
  const [x0, y0, x1, y1] = room.at;
  const alongX = (room.flow ?? (x1 - x0 >= y1 - y0 ? "x" : "y")) === "x";
  const [u0, u1, v0, v1] = alongX ? [x0, x1, y0, y1] : [y0, y1, x0, x1];
  const wide = v1 - v0;
  const out = [];
  const ranks = Math.max(1, Math.round((u1 - u0 - 5) / (room.dense ? 4.4 : 5.2)));
  for (let k = 0; k < ranks; k++) {
    const u = u0 + 3 + ((u1 - u0 - 6) * (k + 0.5)) / ranks + (rnd() - 0.5) * 1.6;
    const n = wide > 15 ? 3 : wide > 8 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      if (n > 1 && rnd() < 0.14) continue; // a gap in the rank
      const len = wide < 6 ? 1.6 : 1.8 + rnd() * 1.5;
      const slot = (wide - 2.4) / n;
      const v = v0 + 1.2 + slot * (i + (k % 2 ? 0.28 : 0.72)) + (rnd() - 0.5) * 0.8;
      const a = Math.max(v0 + 1.5, Math.min(v1 - 1.5 - len, v - len / 2));
      const turned = wide >= 9 && rnd() < 0.24; // some lie along the way: cover from the flank, and no ploughed field
      const seg = lineAt(alongX ? u : a + len / 2, alongX ? a + len / 2 : u, len, alongX === turned).map(r2);
      const [mx, my] = [(seg[0] + seg[2]) / 2, (seg[1] + seg[3]) / 2];
      if (!clear(mx, my, 2.6)) continue;
      out.push([...seg, len < 2 || rnd() < 0.4 ? "crate" : "bulwark"]);
    }
  }
  return out;
}

/** Whether one can get to a place from `start` once every gate is open, on foot and by pad. */
function reachOf(nav, start, pads = []) {
  const parts = [nav.region(...start)];
  for (let more = true; more;) {
    more = false;
    for (const { ends } of pads) for (const [a, b] of [ends, [...ends].reverse()]) {
      const got = (p) => parts.some((f) => f(...p));
      if (got(a) && !got(b)) parts.push(nav.region(...b)), (more = true);
    }
  }
  return (x, y) => parts.some((f) => f(x, y));
}

/** Between two pieces a man passes easily or not at all: one that leaves a pinch is left out. */
const PINCH = THICK + 1.15;
function roomy(low, walls) {
  const kept = [];
  for (const c of low) {
    const [ax, ay, bx, by] = c;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.4));
    const pts = Array.from({ length: n + 1 }, (_, i) => [ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
    const tight = [...walls, ...kept].some((w) => pts.some(([x, y]) => segDistance(w[0], w[1], w[2], w[3], x, y).d < PINCH) || [[w[0], w[1]], [w[2], w[3]]].some(([x, y]) => segDistance(ax, ay, bx, by, x, y).d < PINCH));
    if (!tight) kept.push(c);
  }
  return kept;
}

const gateLine = ([x0, y0, x1, y1]) => (x1 - x0 < y1 - y0 ? [(x0 + x1) / 2, y0, (x0 + x1) / 2, y1] : [x0, (y0 + y1) / 2, x1, (y0 + y1) / 2]);

/** The parts of game.json for a plan. */
export function buildWorks(plan, units = {}) {
  const rnd = seeded((plan.seed ?? 1) * 131 + 17);
  const g = rasterOf(plan);
  const { cover: walls, banks } = wallsOf(plan, g);
  const marks = [plan.start, plan.exit, ...(plan.switches ?? []).map((s) => s.at), ...(plan.keys ?? []).map((s) => s.at), ...(plan.pads ?? []).flatMap((p) => p.ends), ...(plan.gates ?? []).map((s) => mid(s.at)), ...(plan.lasers ?? []).map((l) => [(l.at[0] + l.at[2]) / 2, (l.at[1] + l.at[3]) / 2])].filter(Boolean);
  const floorRound = (x, y, m) => [[-m, 0], [m, 0], [0, -m], [0, m]].every(([a, b]) => g.at(Math.floor(x + a), Math.floor(y + b)) === "floor");
  const clear = (x, y, m) => marks.every(([a, b]) => Math.hypot(a - x, b - y) > m) && floorRound(x, y, 1.1);
  const low = roomy(Object.values(plan.rooms).filter((r) => r.cover !== 0).flatMap((r) => coverIn(r, plan, rnd, clear)), [...walls, ...banks.map((b) => b.wall)]);
  const map = {
    theme: plan.ground ?? "city", size: plan.size, cell: 2, flat: true, roads: {}, cover: [...walls, ...low],
    works: {
      look: plan.look, floors: rectsOf(g, "floor"), rock: rectsOf(g, "rock"), pits: rectsOf(g, "pit").map((at) => ({ at, drain: pitAt(plan, ...mid(at))?.drain ?? null })), banks,
      gates: (plan.gates ?? []).map(({ at, ...x }) => ({ ...x, at, line: gateLine(at) })),
      switches: plan.switches ?? [], keys: plan.keys ?? [], lasers: plan.lasers ?? [], pads: plan.pads ?? [], belts: plan.belts ?? [], blocks: plan.blocks ?? [], lamps: plan.lamps ?? Object.values(plan.rooms).map((r) => [...mid(r.at), r.lamp ?? null]),
      rooms: Object.entries(plan.rooms).map(([id, r]) => ({ id, at: r.at, name: r.name ?? null })), decor: plan.decor ?? [],
    },
  };
  const solids = solidsOf(map, { open: true });
  const reach = reachOf(makeNav(solids, R), plan.start, plan.pads);
  const spots = coverSpots(solids, R).filter((s) => reach(s.x, s.y));
  const taken = [];
  const free = (x, y) => pushOut(solids, x, y, R + 0.25).map(r1);
  const order = plan.order ?? Object.keys(plan.rooms).filter((id) => plan.rooms[id].fight);
  const fights = [];
  const supplies = [];
  const pickups = [];
  for (const id of order) {
    const r = plan.rooms[id];
    fights.push(fightIn(id, r, { spots, taken, rnd, units, free, reach }));
    if (r.supply) supplies.push(free(...(Array.isArray(r.supply) ? r.supply : nearIn(r.at, r.from ?? plan.start, 0.18))));
    if (r.pickup) pickups.push({ at: free(...(r.pickupAt ?? nearIn(r.at, r.from ?? plan.start, 0.3))), weapon: r.pickup });
  }
  return {
    map, player: { unit: plan.player ?? "player", at: free(...plan.start) },
    allies: (plan.allies ?? ["ally", "ally"]).map((unit, i) => ({ unit, at: free(plan.start[0] + (i % 2 ? 1.4 : -1.4), plan.start[1] - 1.2) })),
    exit: [...plan.exit.slice(0, 2), plan.exit[2] ?? 2.5], fights, supplies, pickups,
  };
}

/** A point `k` of the way from where one comes in to the middle of a room. */
function nearIn(at, from, k) {
  const [cx, cy] = mid(at);
  const [ex, ey] = [Math.max(at[0] + 1.5, Math.min(at[2] - 1.5, from[0])), Math.max(at[1] + 1.5, Math.min(at[3] - 1.5, from[1]))];
  return [ex + (cx - ex) * k, ey + (cy - ey) * k];
}

/** Foes of one room: in cover that hides them from the way in, not on top of it, apart from one another. */
function fightIn(id, r, { spots, taken, rnd, units, free, reach }) {
  const from = r.from ?? mid(r.at);
  const pool = spots.filter((s) => inside(r.at, s.x, s.y, 0.3) && Math.hypot(s.x - from[0], s.y - from[1]) > (r.gap ?? 8))
    .map((s) => {
      const d = Math.hypot(from[0] - s.x, from[1] - s.y) || 1;
      return { ...s, facing: -(s.nx * (from[0] - s.x) + s.ny * (from[1] - s.y)) / d }; // 1: the wall stands between him and the way in
    });
  const groups = [];
  const put = (unit, s, more = {}) => {
    taken.push(s);
    groups.push({ unit, at: [r1(s.x), r1(s.y)], ...more });
  };
  for (const [unit, n] of Object.entries(r.fight ?? {})) {
    const big = (units[unit]?.radius ?? 0) > 1 || units[unit]?.boss;
    for (let k = 0; k < n; k++) {
      if (big) {
        const [x, y] = r.bossAt ?? mid(r.at);
        put(unit, { x: free(x, y)[0], y: free(x, y)[1] });
        continue;
      }
      const open = pool.filter((s) => taken.every((t) => Math.hypot(t.x - s.x, t.y - s.y) >= APART));
      const good = open.filter((s) => s.facing > 0.4);
      const list = good.length ? good : open;
      const s = list[Math.floor(rnd() * list.length)] ?? (() => {
        for (let i = 0; i < 60; i++) {
          const [x, y] = free(r.at[0] + 1.5 + rnd() * (r.at[2] - r.at[0] - 3), r.at[1] + 1.5 + rnd() * (r.at[3] - r.at[1] - 3));
          if (reach(x, y) && taken.every((t) => Math.hypot(t.x - x, t.y - y) > 2)) return { x, y };
        }
        const [x, y] = free(...mid(r.at));
        return { x, y };
      })();
      put(unit, s);
    }
  }
  const foot = groups.filter((x) => !units[x.unit]?.vehicle && !units[x.unit]?.boss);
  if (foot.length > 2) foot.at(-1).face = [0, 90, 180, 270][Math.floor(rnd() * 4)];
  if (foot.length > 3 && !r.trigger) foot[0].patrol = [free(r.at[0] + 2 + rnd() * (r.at[2] - r.at[0] - 4), r.at[1] + 2 + rnd() * (r.at[3] - r.at[1] - 4))].filter((p) => reach(...p));
  if (foot[0]?.patrol && !foot[0].patrol.length) delete foot[0].patrol;
  const [x0, y0, x1, y1] = r.ground ?? r.at; // how far they may go
  return {
    name: r.name ?? id, room: id, ...(r.hold ? { hold: r.hold } : {}), zone: [x0, y0, x1, y1], groups, ...(r.trigger ? { trigger: r.trigger } : {}),
    ...(r.later ? { later: r.later.map((l) => ({ after: l.after ?? 14, from: l.from, groups: [{ unit: l.unit ?? "trooper", count: l.count ?? 2, at: l.from }] })) } : {}),
  };
}

/**
 * Walk the plan as a player must: from the start to whatever can be reached, opening what that opens, room after room, to
 * the exit. Returns {ok, problems, steps: [{what, at, metres}], metres, straight, floor}: metres walked, the straight line
 * from start to exit, and square metres of floor.
 */
export function walkWorks(made) {
  const w = made.map.works;
  const problems = [];
  const have = new Set();
  const isOpen = (gate) => gate.open.split("&").every((x) => (x.startsWith("time:") ? true : have.has(x)));
  const solidsNow = () => solidsOf(made.map, { shut: (gt) => !isOpen(gt), wet: (id) => !have.has(id) });
  let [x, y] = made.player.at;
  const steps = [];
  let metres = 0;
  const things = [
    ...made.fights.map((f, i) => ({ what: `clear:${f.room}`, at: f.groups[0]?.at ?? mid(f.zone), order: i, needs: f.trigger, fight: true })),
    ...w.switches.map((s) => ({ what: `switch:${s.id}`, at: s.at, needs: s.needs })), ...w.keys.map((k) => ({ what: `key:${k.id}`, at: k.at, needs: k.needs })),
  ];
  let nav = makeNav(solidsNow(), R);
  const length = (path) => path.reduce(([s, a, b], [c, d]) => [s + Math.hypot(c - a, d - b), c, d], [0, x, y])[0];
  const go = (to) => {
    const reach = nav.region(x, y);
    const [tx, ty] = to;
    if (!reach(tx, ty)) {
      // by pad?
      for (const { ends, needs } of w.pads) if (!needs || have.has(needs)) for (const [a, b] of [ends, [...ends].reverse()]) if (reach(...a) && nav.region(...b)(tx, ty)) return { path: [...nav.path(x, y, ...a), b, ...nav.path(...b, tx, ty)], pad: Math.hypot(a[0] - b[0], a[1] - b[1]) };
      return null;
    }
    const path = nav.path(x, y, tx, ty);
    return path.length ? { path, pad: 0 } : null;
  };
  const left = [...things];
  for (let guard = 0; guard < 80; guard++) {
    const can = left.filter((t) => (!t.needs || have.has(t.needs)) && !(t.fight && left.some((o) => o.fight && o.order < t.order && !(o.needs && !have.has(o.needs))))).map((t) => ({ t, way: go(t.at) })).filter((c) => c.way);
    if (!can.length) break;
    const fights = can.filter((c) => c.t.fight).map((c) => c.t.order);
    const early = things.filter((t) => t.fight && !t.needs && fights.length && t.order > fights[0] + 1 && left.includes(t) && go(t.at));
    for (const t of early) problems.push(`${t.what} can be entered before ${things.find((o) => o.fight && o.order === fights[0]).what}`);
    can.sort((a, b) => length(a.way.path) - a.way.pad - (length(b.way.path) - b.way.pad));
    const { t, way } = can[0];
    const m = length(way.path) - way.pad;
    metres += m;
    [x, y] = t.at;
    have.add(t.what);
    for (const s of w.switches) if (`switch:${s.id}` === t.what) for (const o of s.also ?? []) have.add(o);
    left.splice(left.indexOf(t), 1);
    steps.push({ what: t.what, at: t.at, metres: Math.round(m) });
    nav = makeNav(solidsNow(), R);
  }
  if (left.length) problems.push(`cannot be reached: ${left.map((t) => `${t.what} at ${t.at}${t.needs ? ` (needs ${t.needs})` : ""}`).join(", ")}`);
  const out = go(made.exit);
  if (!out) problems.push(`the exit ${made.exit} cannot be reached when all is done`);
  else {
    metres += length(out.path) - out.pad;
    steps.push({ what: "exit", at: made.exit.slice(0, 2), metres: Math.round(length(out.path) - out.pad) });
  }
  // the gates must matter: with all of them shut the exit is out of reach
  const shut = makeNav(solidsOf(made.map, { shut: (gt) => !gt.open.startsWith("time:"), wet: () => true }), R);
  if (shut.region(...made.player.at)(...made.exit)) problems.push("the exit can be walked to at once: no gate stands in the way");
  const floor = w.floors.reduce((s, [a, b, c, d]) => s + (c - a) * (d - b), 0);
  return { ok: !problems.length, problems: [...new Set(problems)], steps, metres: Math.round(metres), straight: Math.round(Math.hypot(made.exit[0] - made.player.at[0], made.exit[1] - made.player.at[1])), floor };
}
