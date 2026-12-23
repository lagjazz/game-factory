// The kinds of enemy beyond the rifleman, each asking for another answer from the player. A unit names its "role":
//   sniper     holds his laser on you a second before the one shot that hurts: break the line
//   rusher     (breacher, flamer) comes straight in and must be stopped before he is close
//   shield     bullets do not go through his front: get round him, blow him up, or use a gun that pierces
//   grenadier  lobs round after round over cover: do not sit still
//   medic      mends the others behind the line: him first
//   charger    a robot dog with a bomb: shoot it while it is still among its own
//   drone      flies over cover and circles; fragile
//   exo        a boss on two legs: winds up his gun, sweeps, lobs a volley, never hides
//   gunship    a boss in the air: circles, gun runs, rockets
// Plans only: they set the same brain fields as ai.js and return nothing. Do not edit: change game.json instead.
import { blockedAt } from "./map.js";
import { warded } from "./arts.js";
import { aimError, clearShot, foeInSight, goTo, near, planFight } from "./ai.js";

export const armoured = (u) => Boolean(u.def.vehicle) && (u.def.armor ?? 0) >= 0.5; // only rockets and the like hurt it much
const STAY_CLEAR = 6.2; // metres from a grenade

/** Which unit really comes when a level asks for `name`: drawn from game.mix[name], at most units[k].most a fight. */
export function castUnit(sim, name, fight, inside = false) {
  const pool = sim.game.mix?.[name];
  if (!pool || !fight) return name;
  const had = (fight.cast ??= {});
  const others = Object.entries(had).reduce((s, [k, n]) => s + (k === name ? 0 : n), 0);
  if (!sim.game.units[name].vehicle && others >= Math.min(3, 1 + (fight.i ?? 0))) return name; // one odd man in the first fight, two in the next: they are met one by one
  const open = Object.entries(pool).filter(([k]) => {
    const def = sim.game.units[k];
    return def && (had[k] ?? 0) < (def.most ?? Infinity) && !(inside && (def.vehicle || def.role === "shield")); // machines and shields do not wait in rooms
  });
  if (!open.length) return name;
  let r = sim.fate() * open.reduce((s, [, w]) => s + w, 0);
  const got = (open.find(([, w]) => (r -= w) <= 0) ?? open.at(-1))[0];
  had[got] = (had[got] ?? 0) + 1;
  return got;
}

/** Whom u knows of, seen now or by the squad's radio: {o, x, y, seen}. Keeps b.last and the squad's knowledge fresh. */
function threatOf(sim, u, b, range) {
  const seen = foeInSight(sim, u, range);
  const squad = u.fight;
  if (seen) {
    b.last = { o: seen, x: seen.x, y: seen.y, at: sim.time };
    if (squad) squad.intel = b.last;
  } else if (squad?.intel && (!b.last || squad.intel.at > b.last.at)) b.last = { ...squad.intel };
  b.target = seen;
  if (seen) return { o: seen, x: seen.x, y: seen.y, seen: true };
  const l = b.last;
  if (l?.o.alive) return { o: l.o, x: l.o.x, y: l.o.y, seen: false }; // they press on towards where he went
  return null;
}

function steadyAim(sim, u, b, t, every = 0.9) {
  if (b.aimOn !== t) Object.assign(b, { aimOn: t, aimSince: sim.time });
  if (!b.errAt || sim.time - b.errAt > every) {
    b.err = aimError(sim, u, t, u.def.skill ?? 0.5, sim.time - b.aimSince);
    b.errAt = sim.time;
  }
}

function runFromGrenade(sim, u, b) {
  const g = sim.grenades.find((o) => near(u, ...(o.lands ?? o.target).slice(0, 2)) < STAY_CLEAR);
  if (!g) return false;
  const [x, y] = g.lands ?? g.target;
  goTo(sim, u, b, [u.x + (u.x - x) * 2, u.y + (u.y - y) * 2]);
  b.fire = false;
  return true;
}

function rusher(sim, u, b) {
  Object.assign(b, { walk: false, down: false, spot: null, reload: false });
  const t = threatOf(sim, u, b, 26);
  if (!t) return void Object.assign(b, { fire: false, move: null });
  if (runFromGrenade(sim, u, b)) return;
  const d = near(u, t.x, t.y);
  const w = sim.weaponOf(u);
  steadyAim(sim, u, b, t.o);
  if (d > (u.def.close ?? 4.5) || !t.seen) goTo(sim, u, b, [t.x, t.y]);
  else b.move = null;
  b.lookAt = t.seen ? null : [t.x, t.y];
  b.fire = t.seen && d < w.range * 0.85 && sim.time - b.aimSince > (u.def.react ?? 0.4);
}

function shield(sim, u, b) {
  rusher(sim, u, b);
  b.walk = Boolean(b.target) && near(u, b.target.x, b.target.y) < 16; // step by step behind it once he is near
  if ((sim.time + u.id) % 3.2 > 1.3) b.fire = false; // a burst round the edge, then behind it again
}

function sniper(sim, u, b) {
  planFight(sim, u, b, { anchor: null, hide: [1.4, 2.4], shoot: [2.6, 3.4], flank: false });
  const t = b.target;
  const fired = b.lockedAt != null && u.firedAt > b.lockedAt;
  if (!t || (b.spot && b.phase !== "shoot") || fired || u.reload > 0 || u.cool > 0) {
    b.lockedAt = null;
    b.fire = false;
    return;
  }
  b.lockedAt ??= sim.time;
  b.err = [0, 0]; // the beam shows where the shot will go; it is late, not wide
  b.fire = sim.time - b.lockedAt > (u.def.lock ?? 1.2);
}

function grenadier(sim, u, b) {
  planFight(sim, u, b, { anchor: null, hide: [1.6, 2.8], shoot: [0.7, 1.2], flank: false });
  const last = b.last;
  const far = last && last.o.alive && sim.time - last.at < 6 ? near(u, last.x, last.y) : 0;
  const w = sim.weaponOf(u);
  // over cover, at where the squad last saw him; not at his own feet, nor on his friends
  b.fire = b.phase === "shoot" && far > 7 && far < w.range && clearShot(sim, u, last);
  if (b.fire && !b.target) b.lob = [last.x, last.y];
  else b.lob = null;
}

function medic(sim, u, b) {
  const hurt = sim.units.filter((o) => o !== u && o.alive && o.side === u.side && !o.def.vehicle && o.hp < o.def.hp * 0.85 && near(u, o.x, o.y) < 18)
    .sort((p, q) => p.hp / p.def.hp - q.hp / q.def.hp)[0];
  b.heal = null;
  if (!hurt || runFromGrenade(sim, u, b)) return planFight(sim, u, b, { anchor: null, hide: [1.6, 2.6], shoot: [0.6, 1.1], flank: false });
  threatOf(sim, u, b, 26);
  Object.assign(b, { fire: false, spot: null, down: undefined, walk: false, lookAt: [hurt.x, hurt.y], target: null });
  if (near(u, hurt.x, hurt.y) > HEAL.reach * 0.7) goTo(sim, u, b, [hurt.x, hurt.y]);
  else b.move = null;
  if (near(u, hurt.x, hurt.y) < HEAL.reach && !blockedAt(sim.solids, u.x, u.y, 1.2, hurt.x, hurt.y, 1.2)) b.heal = hurt.id;
}

function charger(sim, u, b) {
  const t = threatOf(sim, u, b, 30);
  b.fire = false;
  if (!t) return void (b.move = null);
  goTo(sim, u, b, [t.x, t.y]);
  b.lookAt = [t.x, t.y];
}

/** Round and round a point at radius r, in the air: nothing stands in the way. */
function circle(u, b, x, y, r, turn) {
  const a = Math.atan2(u.y - y, u.x - x) + turn;
  b.move = { goal: [x, y], path: [[x + Math.cos(a) * r, y + Math.sin(a) * r]] };
}

function drone(sim, u, b) {
  const t = threatOf(sim, u, b, 30);
  if (!t) return void Object.assign(b, { fire: false, move: null });
  steadyAim(sim, u, b, t.o);
  circle(u, b, t.x, t.y, u.def.keep?.[0] ?? 7, u.id % 2 ? 0.5 : -0.5);
  b.fire = t.seen && sim.time % 2.6 < 1.3 && near(u, t.x, t.y) < sim.weaponOf(u).range * 0.9; // bursts, and a breath between them
}

/** Is he out of u's hall (works maps)? Then u goes back to its middle: nobody bars a door he cannot be fought in. */
function outside(sim, u, t) {
  if (!u.fight?.room) return false;
  const [x0, y0, x1, y1] = u.fight.zone;
  return t.x < x0 || t.x > x1 || t.y < y0 || t.y > y1;
}
function back(sim, u, b) {
  if (u.home && near(u, ...u.home) > 1.5) goTo(sim, u, b, u.home);
  else b.move = null;
}

// a boss's round: seconds of each part. The wind-up is the warning, the rest is the time to hurt him
const EXO = { wind: 1.1, sweep: 2.4, rest: 1.7 };
function exo(sim, u, b) {
  const t = threatOf(sim, u, b, 40);
  b.down = false;
  if (!t) return void Object.assign(b, { fire: false, fire2: false, move: null, lockedAt: null });
  steadyAim(sim, u, b, t.o, 0.5);
  const d = near(u, t.x, t.y);
  if (outside(sim, u, t)) back(sim, u, b);
  else if (d > (u.def.keep?.[1] ?? 12) || !t.seen) goTo(sim, u, b, [t.x, t.y]);
  else b.move = null;
  b.walk = true;
  if (!b.round || sim.time - b.round > EXO.wind + EXO.sweep + EXO.rest) b.round = t.seen ? sim.time : null;
  const at = b.round ? sim.time - b.round : -1;
  b.lockedAt = at >= 0 && at < EXO.wind ? b.round : null;
  const kept = warded(sim, u); // behind his ward he spares his strength: that is the time to break the nodes
  b.fire = at >= EXO.wind && at < EXO.wind + EXO.sweep * (kept ? 0.45 : 1);
  if (b.fire) b.move = null; // he plants his feet to fire
  b.fire2 = !kept && at >= EXO.wind + EXO.sweep && d > 5;
}

function gunship(sim, u, b) {
  const t = threatOf(sim, u, b, 60);
  if (!t) return void Object.assign(b, { fire: false, fire2: false, move: null, lockedAt: null });
  steadyAim(sim, u, b, t.o, 0.6);
  const part = sim.time % 11;
  circle(u, b, t.x, t.y, u.def.keep?.[0] ?? 13, part < 5.5 ? 0.35 : -0.35);
  b.fire = t.seen && part > 1 && part < 4;
  b.lockedAt = part > 6 && part < 7.4 ? (b.lockedAt ?? sim.time) : null; // the rockets are called out first
  b.fire2 = part >= 7.4 && part < 9.6;
}

/** A gun on a mount: it does not move; it holds its light on one a moment, then fires a run. */
function sentry(sim, u, b) {
  const seen = foeInSight(sim, u, u.def.sight ?? 22);
  Object.assign(b, { move: null, target: seen, walk: false, down: undefined });
  if (!seen) return void Object.assign(b, { fire: false, lockedAt: null, lookAt: [u.x + Math.cos(sim.time * 0.5 + u.id) * 9, u.y + Math.sin(sim.time * 0.5 + u.id) * 9] });
  steadyAim(sim, u, b, seen, 0.5);
  b.held = b.held && b.on === seen ? b.held : sim.time;
  b.on = seen;
  const at = (sim.time - b.held) % ((u.def.lock ?? 0.8) + (u.def.run ?? 1.6));
  b.fire = at > (u.def.lock ?? 0.8);
  b.lockedAt = b.fire ? null : (b.lockedAt ?? sim.time);
}

/** One who is never where he was: shoots from cover, and his art moves him (arts.js "blink"). */
function blinker(sim, u, b) {
  planFight(sim, u, b, { anchor: null, hide: [0.4, 0.8], shoot: [1.4, 2.2], flank: true });
}

/** A heart of a machine, or a boss that never leaves his place: turns and fires in long runs. */
function core(sim, u, b) {
  const t = threatOf(sim, u, b, 40);
  b.move = null;
  if (!t) return void Object.assign(b, { fire: false, fire2: false });
  steadyAim(sim, u, b, t.o, 0.6);
  const part = (sim.time - (u.alertAt ?? 0)) % 6.4;
  b.fire = t.seen && part > 1 && part < 3.4;
  b.fire2 = part > 4.2 && part < 5.2;
}

/** Stands and hums: a node that wards a boss. */
function still(sim, u, b) {
  Object.assign(b, { move: null, fire: false, target: null });
}

export const ROLES = { sentry, blinker, core, still, sniper, rusher, shield, grenadier, medic, charger, drone, exo, gunship };

// ---- what the sim does for them every step ----

export const HEAL = { reach: 5, rate: 13 };
const DOG = { near: 1.7, fuse: 0.45 };

export function kindsStep(sim, dt) {
  for (const u of sim.units) {
    if (!u.alive) continue;
    const role = u.def.role;
    if (role === "medic") {
      const o = u.brain.heal && sim.units.find((x) => x.id === u.brain.heal && x.alive);
      if (o && near(u, o.x, o.y) < HEAL.reach) o.hp = Math.min(o.def.hp, o.hp + HEAL.rate * dt);
    }
    if (role === "charger" && u.alert) {
      if (u.fuse === undefined && sim.foesOf(u).some((o) => near(u, o.x, o.y) < DOG.near)) {
        u.fuse = DOG.fuse;
        sim.events.push({ type: "beep", u });
      }
      if (u.fuse !== undefined && (u.fuse -= dt) <= 0) sim.hurt(u, 9999, null, { name: "bomb" });
    }
    if (u.def.boss && u.alert) bossStep(sim, u);
  }
}

/** A boss calls for men as his health falls ("adds": [{below, unit, count}]) and grows angry below "rage". */
function bossStep(sim, u) {
  const left = u.hp / u.def.hp;
  u.called ??= new Set();
  (u.def.boss.adds ?? []).forEach((a, i) => {
    if (left > a.below || u.called.has(i)) return;
    u.called.add(i);
    const [x0, y0, x1, y1] = u.fight?.zone ?? sim.game.map.size;
    const p = sim.player;
    // out of a spot of his own ground, away from the player
    const [mx0, my0, mx1, my1] = sim.game.map.size;
    const [w, e] = [Math.max(x0, mx0 + 6), Math.min(x1, mx1 - 6)]; // not behind the barricade where the road leaves the map
    const spots = sim.spots.filter((s) => s.x > w && s.x < e && s.y > Math.max(y0, my0 + 2) && s.y < Math.min(y1, my1 - 2)).sort((s, t) => near(p, t.x, t.y) - near(p, s.x, s.y));
    const from = spots[Math.floor(sim.fate() * Math.min(6, spots.length))] ?? u;
    for (const o of sim.spawnGroup({ unit: a.unit, count: a.count, at: [from.x, from.y] }, u.fight, [from.x, from.y])) Object.assign(o, { alert: true, aware: 1, alertAt: sim.time, brain: { last: { o: p, x: p.x, y: p.y, at: sim.time } } });
    sim.events.push({ type: "more", fight: u.fight, at: [from.x, from.y] });
  });
  const angry = left < (u.def.boss.rage ?? 0);
  if (angry && !u.angry) sim.events.push({ type: "rage", u });
  u.angry = angry;
}
