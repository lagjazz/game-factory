// Things lying about: what heals, shields, quickens, calls down shells, and the red drums that blow up. The game says how
// much of each ("loot": {medkit: 3, vest: 1, stim: 1, radio: 1}, "drums": 2 a fight); where they lie is drawn anew every game.
// Do not edit: change game.json instead.
import { segDistance } from "./map.js";
import { GADGETS } from "./gadgets.js";

export const GEAR = {
  medkit: { name: "Medical kit", say: "+60 health", wants: (p) => p.hp < p.def.hp * 0.95, give: (p) => (p.hp = Math.min(p.def.hp, p.hp + 60)) },
  vest: { name: "Body armour", say: "Takes the next 60 damage", wants: (p) => (p.vest ?? 0) < 45, give: (p) => (p.vest = 60) },
  stim: { name: "Stimulant", say: "Faster for 12 seconds", wants: (p) => !(p.stim > 0), give: (p) => (p.stim = 12) },
  radio: { name: "Field radio", say: "E calls an air strike", wants: () => true, give: (p) => (p.strikes = (p.strikes ?? 0) + 1) },
  ...Object.fromEntries(Object.entries(GADGETS).map(([k, g]) => [k, { name: g.name, say: `V: ${g.say}`, gadget: true, wants: (p) => p.gadget !== k, give: (p) => Object.assign(p, { gadget: k, gadgetWait: 0 }) }])),
};
export const DRUM = { r: 0.36, height: 1.0, hp: 22, blast: 3.6, damage: 115 };
const STRIKE = { wait: 1.7, shells: 7, every: 0.16, wide: 4.2, r: 3.6, damage: 150 };

const near = (a, x, y) => Math.hypot(a.x - x, a.y - y);

/** Where this game's gear and drums lie: {items: [{x, y, kind, taken}], drums: [{x, y, hp}]}. */
export function scatter(sim) {
  const { loot = {}, drums = 0, fights = [] } = sim.game;
  const taken = [...sim.supplies, ...sim.arms];
  const free = (x, y, gap) => taken.every((t) => near(t, x, y) > gap) && near(sim.player, x, y) > 5;
  const spotIn = ([x0, y0, x1, y1], gap) => {
    const spots = sim.spots.filter((s) => s.x > x0 && s.x < x1 && s.y > y0 && s.y < y1 && free(s.x, s.y, gap));
    return spots[Math.floor(sim.fate() * spots.length)] ?? null;
  };
  const put = (list, s, row) => {
    if (!s) return;
    const it = { x: s.x, y: s.y, ...row };
    list.push(it);
    taken.push(it);
  };
  const items = (sim.game.gear ?? []).map(({ at: [x, y], kind }) => ({ x, y, kind, taken: false })); // what the map itself lays down
  taken.push(...items);
  const kinds = Object.entries(loot).flatMap(([k, n]) => Array(n).fill(k));
  // spread along the level, one fight after another
  const start = Math.floor(sim.fate() * Math.max(1, fights.length));
  kinds.forEach((kind, i) => fights.length && put(items, spotIn(fights[(start + i) % fights.length].zone, 3), { kind, taken: false }));
  const red = [];
  for (const f of fights) for (let i = 0; i < drums; i++) put(red, spotIn(f.zone, 2.2), { hp: DRUM.hp });
  return { items, drums: red };
}

/** Walking over a piece of gear one has a use for takes it. */
export function takeGear(sim) {
  const p = sim.player;
  if (!p.alive) return;
  for (const it of sim.items) {
    if (it.taken || near(p, it.x, it.y) > 1.2 || !GEAR[it.kind].wants(p)) continue;
    it.taken = true;
    GEAR[it.kind].give(p);
    sim.events.push({ type: "gear", kind: it.kind, at: [it.x, it.y] });
  }
}

/** The drum a bullet from (px, py) to (qx, qy) at height z runs into before `t` of its way: {drum, t} or null. */
export function drumHit(sim, px, py, qx, qy, z, t) {
  let best = null;
  if (z > DRUM.height) return null;
  for (const d of sim.drums) {
    if (d.hp <= 0) continue;
    const hit = segDistance(px, py, qx, qy, d.x, d.y);
    if (hit.d < DRUM.r && hit.t <= (best?.t ?? t)) best = { drum: d, t: hit.t };
  }
  return best;
}

export function hurtDrum(sim, d, damage, by, delay = 0.05) {
  if (d.hp <= 0) return;
  d.hp -= damage;
  if (d.hp <= 0) sim.pending.push({ at: [d.x, d.y, 0.5], t: delay, r: DRUM.blast, damage: DRUM.damage, by, what: "drum" });
}

/** The player's radio: shells on the way to [x, y]. */
export function callStrike(sim, u, [x, y]) {
  if (!(u.strikes > 0)) return;
  u.strikes -= 1;
  for (let i = 0; i < STRIKE.shells; i++) {
    const a = sim.fate() * Math.PI * 2;
    const d = Math.sqrt(sim.fate()) * STRIKE.wide * (i ? 1 : 0);
    sim.pending.push({ at: [x + Math.cos(a) * d, y + Math.sin(a) * d, 0.2], t: STRIKE.wait + i * STRIKE.every, r: STRIKE.r, damage: STRIKE.damage, by: u, what: "strike", pierce: true });
  }
  sim.events.push({ type: "strike", at: [x, y], wait: STRIKE.wait, r: STRIKE.wide + STRIKE.r });
}

/** Everything set to go off: drums, bombs, shells. */
export function pendingStep(sim, dt) {
  const due = [];
  const wait = [];
  for (const p of sim.pending) (p.t - dt <= 0 ? due : wait).push({ ...p, t: p.t - dt });
  sim.pending = wait;
  for (const p of due) sim.explode(p.at, p.r, p.damage, p.by, Boolean(p.pierce), p.what);
}

/** Fire goes on burning: a little damage four times a second. */
export function burnStep(sim, dt) {
  for (const u of sim.units) {
    if (!u.alive || !u.burn) continue;
    u.burn = { ...u.burn, left: u.burn.left - dt, owed: u.burn.owed + dt };
    if (u.burn.owed >= 0.25) {
      sim.hurt(u, u.burn.rate * u.burn.owed, u.burn.by, { name: "fire" });
      if (u.burn) u.burn.owed = 0;
    }
    if (u.burn.left <= 0) u.burn = null;
  }
}
