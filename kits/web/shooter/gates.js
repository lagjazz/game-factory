// The rules of a works map (map.works, built by level/works.js): gates that a switch, a key, a cleared room or the clock
// opens; water that drains; rooms filled again when something is touched; fences of light on a timer; pads; belts.
// Also what to do next (objective), for the arrow on the screen and for the computer player. Nothing is drawn here.
// Do not edit: change game.json instead.
import { coverSpots, makeNav, pushOut, segDistance, solidsOf } from "./map.js";

export const PRESS = { reach: 1.5, hold: 0.7 }; // stand this close this long to throw a switch
export const PAD = { reach: 1.1, charge: 0.8 };
export const BEAM = { damage: 34, again: 0.6, high: 1.9 }; // a fence of light: what one crossing costs
const LATER = 0.55; // seconds before a fence lights up again in which one no longer steps in

const near = (a, x, y) => Math.hypot(a.x - x, a.y - y);
const has = (w, need) => !need || need.split("&").every((x) => w.have.has(x));
const timed = (g) => (g.open.startsWith("time:") ? g.open.slice(5).split("/").map(Number) : null);

/** The parts a map of streets has too, built for the map: {solids, nav, reach, spots, works}. */
export function worksOf(game, r) {
  const { map } = game;
  if (!map.works) {
    const solids = solidsOf(map);
    const nav = makeNav(solids, r);
    const reach = nav.region(...game.player.at);
    return { solids, nav, reach, spots: coverSpots(solids, r).filter((p) => reach(p.x, p.y)), works: null };
  }
  const base = solidsOf(map, { open: true });
  const extra = solidsOf(map).walls.slice(base.walls.length);
  const w = {
    ...map.works, base, extra, have: new Set(),
    gates: map.works.gates.map((g) => ({ ...g, up: false, clock: timed(g), wall: extra.find((x) => x.gate === g.id) })),
    switches: map.works.switches.map((s) => ({ ...s, on: false, held: 0 })),
    keys: map.works.keys.map((k) => ({ ...k, taken: false })),
    lasers: map.works.lasers.map((l) => ({ on: 1.5, off: 1.8, phase: 0, ...l, live: false })),
    pads: map.works.pads.map((p) => ({ ...p, held: 0 })),
    from: null, // the pad one has just come out of: it does not throw one back until one has stepped off
  };
  // what one can get to once all is open, on foot and by pad
  const all = makeNav(base, r);
  const parts = [all.region(...game.player.at)];
  for (let more = true; more;) {
    more = false;
    for (const { ends } of w.pads) for (const [a, b] of [ends, [...ends].reverse()]) {
      if (!parts.some((f) => f(...a)) || parts.some((f) => f(...b))) continue;
      parts.push(all.region(...b));
      more = true;
    }
  }
  const reach = (x, y) => parts.some((f) => f(x, y));
  const now = standing(w);
  return { solids: now.solids, nav: makeNav(now.ways, r), reach, spots: coverSpots(base, r).filter((p) => reach(p.x, p.y)), works: w };
}

/** What stands now: solids for bodies and bullets, ways for finding paths (a gate on a clock is a way: one waits for it). */
function standing(w) {
  const gate = (x) => w.gates.find((g) => g.id === x.gate);
  const up = w.extra.filter((x) => (x.gate ? !gate(x).up : !w.have.has(x.drain)));
  return {
    solids: { ...w.base, walls: [...w.base.walls, ...up] },
    ways: { ...w.base, walls: [...w.base.walls, ...up.filter((x) => !x.gate || !gate(x).clock)] },
  };
}

function changed(sim, walls) {
  const now = standing(sim.works);
  sim.solids = now.solids;
  if (!walls.length) return;
  for (const x of walls) sim.nav.update(now.ways, [Math.min(x.ax, x.bx), Math.min(x.ay, x.by), Math.max(x.ax, x.bx), Math.max(x.ay, x.by)]);
  sim.works.seen = null;
}

/** Something has been done ("switch:winch", "key:west", "clear:hall"): what waits for it opens, drains or attacks. */
export function done(sim, what) {
  const w = sim.works;
  if (!w || w.have.has(what)) return;
  w.have.add(what);
  const gone = [];
  for (const g of w.gates) {
    if (g.up || g.clock || !has(w, g.open)) continue;
    g.up = true;
    gone.push(g.wall);
    sim.events.push({ type: "gate", gate: g, open: true, at: middle(g.line) });
  }
  const dry = w.extra.filter((x) => x.drain === what);
  if (dry.length) sim.events.push({ type: "drain", id: what, at: [dry[0].ax, dry[0].ay] });
  if (gone.length || dry.length) changed(sim, [...gone, ...dry]);
  for (const f of sim.fights) if (f.state === "held" && has(w, f.trigger)) ambush(sim, f, f.groups);
}

const middle = ([ax, ay, bx, by]) => [(ax + bx) / 2, (ay + by) / 2];

/** Foes who come out of nowhere knowing where he is. */
function ambush(sim, f, groups) {
  const p = sim.player;
  f.state = "waiting";
  for (const g of groups) for (const u of sim.spawnGroup(g, f, g.at)) Object.assign(u, { alert: true, aware: 1, alertAt: sim.time, dropped: sim.time, brain: { last: { o: p, x: p.x, y: p.y, at: sim.time } } });
  sim.wake(f);
  sim.events.push({ type: "ambush", fight: f, at: groups[0]?.at });
}

/** Everything on the map that moves by itself or is touched, one step of dt seconds. */
export function worksStep(sim, dt) {
  const w = sim.works;
  if (!w) return;
  clocks(sim, w);
  fences(sim, w);
  belts(sim, w, dt);
  const p = sim.player;
  if (!p.alive) return;
  for (const s of w.switches) {
    if (s.on) continue;
    const close = near(p, ...s.at) < PRESS.reach;
    if (close && !has(w, s.needs)) {
      if (!s.told) sim.events.push({ type: "locked", what: s, at: s.at });
      s.told = true;
      continue;
    }
    if (!close) s.told = false;
    s.held = close ? s.held + dt : 0;
    if (s.held < PRESS.hold) continue;
    s.on = true;
    sim.events.push({ type: "switch", what: s, at: s.at });
    done(sim, `switch:${s.id}`);
    if (s.ambush) {
      const { at, unit, count } = s.ambush;
      const f = { name: s.ambush.name ?? "Ambush", zone: roomAt(w, at) ?? [at[0] - 12, at[1] - 12, at[0] + 12, at[1] + 12], groups: [], later: [], i: sim.fights.length, state: "waiting", since: 0 };
      sim.fights.push(f);
      ambush(sim, f, [{ unit, count, at, spread: 3 }]);
    }
  }
  for (const k of w.keys) {
    if (k.taken || near(p, ...k.at) > 1.3 || !has(w, k.needs)) continue;
    k.taken = true;
    sim.events.push({ type: "key", what: k, at: k.at });
    done(sim, `key:${k.id}`);
  }
  pads(sim, w, dt);
}

const roomAt = (w, [x, y]) => w.rooms.find(({ at: [x0, y0, x1, y1] }) => x > x0 && x < x1 && y > y0 && y < y1)?.at;

function clocks(sim, w) {
  let any = false;
  for (const g of w.gates) {
    if (!g.clock) continue;
    const [shut, open, phase = 0] = g.clock;
    const up = (sim.time + phase) % (shut + open) >= shut;
    if (up === g.up) continue;
    g.up = up;
    any = true;
    sim.events.push({ type: "gate", gate: g, open: up, at: middle(g.line), clock: true });
  }
  if (any) changed(sim, []);
}

/** Is a fence alight at time t? */
const alight = (l, t) => (t + l.phase) % (l.on + l.off) < l.on;

function fences(sim, w) {
  const p = sim.player;
  for (const l of w.lasers) {
    const live = has(w, l.until) && l.until ? false : alight(l, sim.time);
    if (live !== l.live) sim.events.push({ type: "fence", at: middle(l.at), live });
    l.live = live;
    if (!live || !p.alive || sim.time - (l.hitAt ?? -9) < BEAM.again) continue;
    if (segDistance(...l.at, p.x, p.y).d > p.r + 0.1) continue;
    l.hitAt = sim.time;
    sim.hurt(p, BEAM.damage, null, { name: "beam" });
    sim.events.push({ type: "zap", u: p, at: [p.x, p.y] });
  }
}

function belts(sim, w, dt) {
  for (const { at: [x0, y0, x1, y1], v } of w.belts) for (const u of sim.units) {
    if (!u.alive || u.def.fly || u.x < x0 || u.x > x1 || u.y < y0 || u.y > y1) continue;
    [u.x, u.y] = pushOut(sim.solids, u.x + v[0] * dt, u.y + v[1] * dt, u.r);
  }
}

function pads(sim, w, dt) {
  const p = sim.player;
  if (w.from && near(p, ...w.from) > PAD.reach + 0.5) w.from = null;
  for (const pad of w.pads) {
    const i = pad.ends.findIndex((e) => near(p, ...e) < PAD.reach);
    if (i < 0 || w.from === pad.ends[i] || !has(w, pad.needs)) {
      pad.held = 0;
      continue;
    }
    pad.held += dt;
    if (pad.held < PAD.charge) continue;
    const [a, b] = [pad.ends[i], pad.ends[1 - i]];
    pad.held = 0;
    w.from = b;
    const squad = sim.units.filter((u) => u.alive && u.side === "us");
    squad.forEach((u, k) => {
      const turn = (k / squad.length) * Math.PI * 2;
      const [x, y] = u === p ? b : [b[0] + Math.cos(turn) * 1.6, b[1] + Math.sin(turn) * 1.6];
      [u.x, u.y] = pushOut(sim.solids, x, y, u.r);
      if (u !== p) Object.assign(u.brain, { move: null, spot: null });
    });
    sim.order = null;
    sim.events.push({ type: "pad", at: a, to: b });
  }
}

// ---- what next ----

/** Where one can walk from where the player stands, as things are now. Kept for a second. */
function around(sim) {
  const w = sim.works;
  if (!w.seen || sim.time - w.seen.at > 1 || near(sim.player, w.seen.x, w.seen.y) > 6) w.seen = { at: sim.time, x: sim.player.x, y: sim.player.y, can: sim.nav.region(sim.player.x, sim.player.y) };
  return w.seen.can;
}

/** The way to a goal: the goal itself, or the pad, switch or key that must come first: {at, what, kind}. */
export function wayTo(sim, goal, kind = "goal", name = null) {
  const w = sim.works;
  const at = { at: goal, kind, name };
  if (!w) return at;
  const can = around(sim);
  if (can(...goal)) return at;
  const list = [
    ...w.keys.filter((k) => !k.taken && has(w, k.needs)).map((k) => ({ at: k.at, kind: "key", name: k.name })),
    ...w.switches.filter((s) => !s.on && has(w, s.needs)).map((s) => ({ at: s.at, kind: "switch", name: s.name })),
  ];
  const p = sim.player;
  const best = (all) => all.sort((a, b) => near(p, ...a.at) - near(p, ...b.at))[0];
  const thing = best(list.filter((x) => can(...x.at)));
  if (thing) return thing;
  for (const pad of w.pads) {
    if (!has(w, pad.needs)) continue;
    for (const [a, b] of [pad.ends, [...pad.ends].reverse()]) {
      if (!can(...a) || can(...b)) continue;
      const there = (w.beyond ??= new Map()).get(b)?.nav === w.have.size ? w.beyond.get(b).can : sim.nav.region(...b);
      w.beyond.set(b, { nav: w.have.size, can: there });
      if (there(...goal) || list.some((x) => there(...x.at))) return { at: a, kind: "pad", name: "transfer pad" };
    }
  }
  return at;
}

/** What to do next: {at, kind: "foes" | "switch" | "key" | "pad" | "exit" | "hold", name}. */
export function objective(sim) {
  const p = sim.player;
  const open = sim.fights.filter((f) => f.state !== "clear" && f.state !== "held");
  const on = open.find((f) => f.state === "on");
  if (on?.hold && holdLeft(sim, on) > 0) return { at: null, kind: "hold", name: on.name, left: holdLeft(sim, on) };
  const next = sim.works ? open.find((f) => { const u = nearest(sim, f, p); return u && wayTo(sim, [u.x, u.y]).kind === "goal" && around(sim)(u.x, u.y); }) ?? null : open[0];
  if (next) {
    const u = nearest(sim, next, p);
    if (u) return { at: [u.x, u.y], kind: "foes", name: next.name };
    if (!sim.works) return { at: [(next.zone[0] + next.zone[2]) / 2, (next.zone[1] + next.zone[3]) / 2], kind: "foes", name: next.name };
  }
  const far = open.map((f) => nearest(sim, f, p)).find(Boolean);
  const goal = far ? [far.x, far.y] : sim.game.exit?.slice(0, 2);
  return goal ? wayTo(sim, goal, far ? "foes" : "exit", null) : null;
}

const nearest = (sim, f, p) => sim.units.filter((u) => u.alive && u.fight === f).sort((a, b) => near(p, a.x, a.y) - near(p, b.x, b.y))[0];

/** Seconds a fight must still be held ("hold": seconds from its first shot). */
export const holdLeft = (sim, f) => (f.hold && f.state !== "clear" ? Math.max(0, f.hold - (f.state === "on" ? sim.time - f.since : 0)) : 0);

/** For those the computer moves: wait at a fence of light that burns or is about to. Changes the intent. */
export function waitForLight(sim, u, it) {
  const w = sim.works;
  if (!w?.lasers.length || (!it.mx && !it.my)) return it;
  for (const l of w.lasers) {
    const here = segDistance(...l.at, u.x, u.y);
    if (here.d > 1.7) continue;
    const ahead = segDistance(...l.at, u.x + it.mx * 0.4, u.y + it.my * 0.4);
    if (ahead.d >= here.d) continue; // walking away from it
    if (here.d < u.r + 0.25) continue; // in it already: through
    if (alight(l, sim.time) || alight(l, sim.time + LATER)) return { ...it, mx: 0, my: 0, roll: false };
  }
  return it;
}

/** Can the player walk there as things are now? (Any map without gates: yes.) */
export const reachable = (sim, x, y) => !sim.works || around(sim)(x, y);

/** For those the computer moves on our side: out of a ring where a blow is about to land. Changes the intent. */
export function outOfRings(sim, u, it) {
  const r = sim.rings.find((o) => near(u, o.x, o.y) < o.r + 0.5);
  if (!r) return it;
  const d = near(u, r.x, r.y) || 1;
  const away = [(u.x - r.x) / d || 1, (u.y - r.y) / d];
  // along whichever way is open: straight out, or to either side
  for (const turn of [0, 0.7, -0.7, 1.4, -1.4]) {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const [mx, my] = [away[0] * c - away[1] * s, away[0] * s + away[1] * c];
    const [x, y] = pushOut(sim.solids, u.x + mx * 1.5, u.y + my * 1.5, u.r);
    if (near(r, x, y) > d + 0.8) return { ...it, mx, my, fire: false, down: false, crouch: false, roll: r.at - sim.time < 0.45 };
  }
  return it;
}
