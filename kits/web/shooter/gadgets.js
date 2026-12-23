// What the player can do beyond shooting: one gadget at a time, on a cooldown, never used up; heavy guns standing on the
// map that one steps up to; machines one climbs into. A gadget lies about as gear; a new one takes the old one's place.
// Do not edit: change game.json instead.
import { blockedAt, pushOut } from "./map.js";

const near = (a, x, y) => Math.hypot(a.x - x, a.y - y);

export const GADGETS = {
  dome: { name: "Shield dome", say: "Nothing hurts whoever stands in it, for 6 seconds", wait: 26, r: 3.1, last: 6 },
  emp: { name: "Pulse", say: "Stops every machine within 10 metres for 4 seconds", wait: 22, r: 10, last: 4 },
  sentry: { name: "Sentry gun", say: "Stands and shoots for 16 seconds", wait: 30, last: 16 },
  blink: { name: "Phase step", say: "Through anything but a wall, to where you point", wait: 7, reach: 8 },
};

/** Machines: what the pulse stops, and what it breaks. */
export const isMachine = (u) => Boolean(u.def.vehicle || u.def.machine || u.def.node);

/** The player's key: use the gadget he has, towards [x, y]. */
export function useGadget(sim, u, [x, y]) {
  const g = u.gadget;
  if (!g || u.gadgetWait > 0 || !u.alive) return false;
  const spec = GADGETS[g];
  if (USE[g](sim, u, spec, [x, y]) === false) return false;
  u.gadgetWait = spec.wait;
  sim.events.push({ type: "gadget", kind: g, u, at: [u.x, u.y] });
  return true;
}

const USE = {
  dome(sim, u, s) {
    (sim.domes ??= []).push({ x: u.x, y: u.y, r: s.r, from: sim.time, until: sim.time + s.last });
  },
  emp(sim, u, s) {
    for (const o of sim.foesOf(u)) {
      if (!isMachine(o) || near(o, u.x, u.y) > s.r) continue;
      o.stun = o.def.boss ? s.last * 0.5 : s.last;
      Object.assign(o.brain, { fire: false, fire2: false, lockedAt: null, move: null });
      sim.hurt(o, o.def.boss ? 25 : 18, u, { name: "pulse" });
    }
  },
  sentry(sim, u, s, [x, y]) {
    const a = Math.atan2(y - u.y, x - u.x);
    const at = pushOut(sim.solids, u.x + Math.cos(a) * 1.3, u.y + Math.sin(a) * 1.3, 0.45);
    const gun = sim.spawn("sentry_us", "us", at);
    Object.assign(gun, { until: sim.time + s.last, yaw: a, aimYaw: a });
  },
  blink(sim, u, s, [x, y]) {
    const d = Math.min(s.reach, Math.hypot(x - u.x, y - u.y));
    const a = Math.atan2(y - u.y, x - u.x);
    // over cover and pits, never through a wall, and only to where one can stand and walk on from
    for (let k = d; k > 1; k -= 0.4) {
      const [bx, by] = [u.x + Math.cos(a) * k, u.y + Math.sin(a) * k];
      if (blockedAt(sim.solids, u.x, u.y, 1.5, bx, by, 1.5)) continue;
      const [px, py] = pushOut(sim.solids, bx, by, u.r);
      if (Math.hypot(px - bx, py - by) > 0.6 || !sim.nav.isOpen(px, py) || !sim.reach(px, py) || (sim.works && !onFloor(sim, px, py))) continue;
      const from = [u.x, u.y];
      Object.assign(u, { x: px, y: py, roll: 0 });
      sim.events.push({ type: "blink", u, from, to: [px, py] });
      return true;
    }
    return false;
  },
};

const onFloor = (sim, x, y) => sim.works.floors.some(([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1);

// ---- heavy guns on the map and machines one climbs into ----

const REACH = 1.6;

/** The use key: into the machine or up to the gun beside one, or out of it again. */
export function climb(sim, p) {
  if (p.ride) return leave(sim, p);
  const r = sim.rides.find((x) => !x.gone && !x.by && near(p, x.x, x.y) < REACH + (x.r ?? 0));
  if (!r) return false;
  const def = sim.unitDef(r.unit);
  p.on = { def: p.def, guns: p.guns, gun: p.gun, hp: p.hp, r: p.r };
  p.ride = r;
  r.by = p;
  Object.assign(p, { x: r.x, y: r.y, def: { ...def, name: p.def.name, char: p.def.char, grenades: p.def.grenades }, hp: r.hp, r: def.radius ?? p.r, gun: 0, reload: 0, reloading: null, crouching: false, manual: false });
  p.guns = (def.weapons ?? [def.weapon]).map((name) => ({ name, w: sim.game.weapons[name], mag: sim.game.weapons[name].mag ?? 0, spare: Infinity }));
  sim.events.push({ type: "ride", u: p, ride: r, on: true });
  return true;
}

/** Out of it: by one's own will, or because it blew up. */
export function leave(sim, p, wrecked = false) {
  const { ride: r, on } = p;
  if (!r) return false;
  Object.assign(r, { x: p.x, y: p.y, yaw: p.aimYaw, hp: Math.max(0, p.hp), by: null, gone: wrecked });
  Object.assign(p, { def: on.def, guns: on.guns, gun: on.gun, hp: on.hp, r: on.r, ride: null, on: null, reload: 0, reloading: null });
  if (!r.fixed) [p.x, p.y] = pushOut(sim.solids, p.x - Math.cos(p.aimYaw) * 1.2, p.y - Math.sin(p.aimYaw) * 1.2, p.r);
  if (wrecked) p.saved = sim.time; // thrown clear: a moment in which nothing hurts him
  sim.events.push({ type: "ride", u: p, ride: r, on: false, wrecked });
  return true;
}

/** What the map says stands about: [{at, unit, yaw}]. */
export const ridesOf = (sim) => (sim.game.rides ?? []).map(({ at: [x, y], unit, yaw = 0 }) => {
  const def = sim.unitDef(unit);
  return { x, y, unit, yaw: (yaw * Math.PI) / 180, hp: def.hp, fixed: Boolean(def.fixed), r: def.radius ?? 0.5, by: null, gone: false };
});

export function gadgetsStep(sim, dt) {
  const p = sim.player;
  if (p.gadgetWait > 0) p.gadgetWait = Math.max(0, p.gadgetWait - dt);
  for (const u of sim.units) if (u.alive && u.until && sim.time > u.until) {
    Object.assign(u, { alive: false, diedAt: sim.time, spent: true });
    sim.events.push({ type: "spent", u, at: [u.x, u.y] });
  }
}
