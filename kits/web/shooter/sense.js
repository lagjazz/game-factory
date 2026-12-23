// What a soldier who does not yet know about you notices: a cone of sight ahead, a short ring all round,
// shots and blasts heard, and friends who call out. Suspicion builds up before they open fire, so one can
// creep past, stay low behind cover, or strike first. Do not edit: change game.json instead.

export const SIGHT = {
  range: 24, // metres: how far one sees a standing, moving soldier in the open
  half: (55 * Math.PI) / 180, // half the width of the cone ahead
  around: 3.5, // this close one is noticed from any side
  crouch: 0.5, // a crouching soldier is seen from this share of the range
  still: 0.75, // and one who keeps still from this share
  rate: 2.4, // suspicion per second at point-blank (1 = found)
  fade: 0.12, // per second, when nothing is seen
};
export const HEAR = { shot: 16, boom: 26 }; // gunfire and blasts carry this far
export const CALL = { range: 22, delay: 0.7 }; // a shout reaches friends this far, after this long
// a friend in a firefight this close brings one over to help; further off one stays put. Its own squad all come,
// from other squads only the `most` nearest (per fight), so a fight grows a little, it does not swallow the next one
// `walk`: and it must be able to walk there in this many metres (a wall between two streets keeps the other street out)
export const HELP = { range: 24, most: 2, walk: 30 };
export const SUSPECT = 0.35; // past this they turn and look, then walk over to look

const near = (a, x, y) => Math.hypot(a.x - x, a.y - y);

/** How fast u grows sure it has seen o (per second); 0 when o cannot be seen at all. */
export function noticeRate(sim, u, o) {
  const d = near(u, o.x, o.y);
  const range = (u.def.sight ?? SIGHT.range) * (o.def.stealth ?? 1) * (sim.stance(o) === "crouch" ? SIGHT.crouch : 1) * (o.moving || o.roll ? 1 : SIGHT.still);
  const hush = sim.weaponOf(o)?.quiet ?? 1; // a silenced gun carries this share of the way
  const loud = sim.time - o.firedAt < 0.3 && hush === 1 && d < (u.def.sight ?? SIGHT.range) * 1.2; // a muzzle flash is seen by anyone looking
  if (d > range && !loud) return 0;
  const off = Math.abs(Math.atan2(Math.sin(Math.atan2(o.y - u.y, o.x - u.x) - u.yaw), Math.cos(Math.atan2(o.y - u.y, o.x - u.x) - u.yaw)));
  if (off > SIGHT.half && d > SIGHT.around) return 0;
  if (!sim.sees(u, o)) return 0;
  if (loud) return 99;
  const side = off > SIGHT.half ? 0.35 : 1; // out of the corner of the eye: slower
  return SIGHT.rate * side * Math.max(0.12, 1.1 - d / range);
}

/** In a works map a boss waits in his hall, whatever he hears, till someone comes near it (or shoots him). */
export function waits(sim, u) {
  if (!sim.works || !u.def.boss || !u.fight) return false;
  const [x0, y0, x1, y1] = u.fight.zone;
  const p = sim.player;
  return p.x < x0 - 1 || p.x > x1 + 1 || p.y < y0 - 1 || p.y > y1 + 1;
}

/** Every think: an unaware soldier looks, listens and grows suspicious. Returns what it suspects, if anything. */
export function perceive(sim, u, b, dt) {
  if (waits(sim, u)) return null;
  let best = null;
  for (const o of sim.foesOf(u)) {
    const r = noticeRate(sim, u, o);
    if (r > 0 && (!best || r > best.r)) best = { o, r };
  }
  if (best) {
    u.aware = Math.min(1, u.aware + best.r * dt);
    b.look = [best.o.x, best.o.y];
    if (u.aware >= 1) return spot(sim, u, best.o, [best.o.x, best.o.y]);
  } else u.aware = Math.max(0, u.aware - SIGHT.fade * dt);
  // gunfire and blasts near by: they know where it came from, roughly
  for (const o of sim.foesOf(u))
    if (sim.time - o.firedAt < 0.35 && near(u, o.x, o.y) < HEAR.shot * (sim.weaponOf(o)?.quiet ?? 1))
      return spot(sim, u, o, [o.x + (sim.rnd() - 0.5) * 4, o.y + (sim.rnd() - 0.5) * 4]);
  return null;
}

/** u has found o (at roughly x, y): it goes to fight and shouts to its friends. */
export function spot(sim, u, o, [x, y]) {
  if (u.alert) return o;
  u.alert = true;
  u.aware = 1;
  u.alertAt = sim.time;
  u.brain.last = { o, x, y, at: sim.time };
  sim.events.push({ type: "alert", u, call: true });
  sim.calls.push({ at: sim.time + CALL.delay, from: u, o, x, y });
  if (u.fight) sim.wake(u.fight);
  return o;
}

/** Shouts that have carried: friends in earshot learn where the foe is. */
export function hearCalls(sim) {
  const due = sim.calls.filter((c) => sim.time >= c.at);
  if (!due.length) return;
  sim.calls = sim.calls.filter((c) => sim.time < c.at);
  for (const c of due) {
    if (!c.from.alive) continue;
    for (const u of sim.units) {
      if (!u.alive || u.alert || waits(sim, u) || u.side !== c.from.side || u.fight !== c.from.fight || near(u, c.from.x, c.from.y) > CALL.range) continue; // the shout is for one's own squad
      u.alert = true;
      u.aware = 1;
      u.alertAt = sim.time;
      u.brain.last = { o: c.o, x: c.x, y: c.y, at: sim.time };
      sim.events.push({ type: "alert", u, call: false });
      if (u.fight) sim.wake(u.fight);
    }
  }
}

/** A blast wakes everyone who hears it; they know it came from over there. */
export function hearBlast(sim, [x, y], by) {
  for (const u of sim.units) {
    if (!u.alive || u.alert || waits(sim, u) || u.side === by?.side || near(u, x, y) > HEAR.boom) continue;
    u.aware = Math.max(u.aware, 0.9);
    u.brain.look = by ? [by.x, by.y] : [x, y];
    if (near(u, x, y) < HEAR.boom * 0.6) spot(sim, u, by ?? sim.player, by ? [by.x + (sim.rnd() - 0.5) * 6, by.y + (sim.rnd() - 0.5) * 6] : [x, y]);
  }
}

/** A friend shooting at a foe it knows of: every unaware friend in earshot (HELP.range), of any squad, comes to help.
 *  u.helping is the fight it came for: it may leave its own ground to reach it (ai.js goTo). */
export function callHelp(sim) {
  for (const u of sim.units) {
    // only those fighting on their own ground call: a helper's shots do not call more help (no chain across the level)
    if (!u.alive || !u.alert || u.helping !== undefined || sim.time - u.firedAt > 0.35 || !u.brain.last) continue;
    const fight = u.fight ?? sim;
    const near1 = sim.units
      .filter((v) => v !== u && v.alive && !v.alert && !waits(sim, v) && v.side === u.side && !v.def.vehicle && near(v, u.x, u.y) <= HELP.range)
      .filter((v) => canWalkTo(sim, v, u))
      .sort((p, q) => near(p, u.x, u.y) - near(q, u.x, u.y));
    for (const v of near1) {
      const outsider = v.fight !== u.fight;
      if (outsider && (fight.helpers ?? 0) >= HELP.most) continue;
      if (outsider) fight.helpers = (fight.helpers ?? 0) + 1;
      v.alert = true;
      v.aware = 1;
      v.alertAt = sim.time;
      v.helping = u.fight ?? null;
      v.brain.last = { ...u.brain.last, at: sim.time };
      sim.events.push({ type: "alert", u: v, call: false });
      if (v.fight) sim.wake(v.fight);
    }
  }
}

/** Can v walk to u in HELP.walk metres? A path search, so the answer is kept for a few seconds. */
function canWalkTo(sim, v, u) {
  const walks = (v.brain.helpWalk ??= new Map());
  const kept = walks.get(u);
  if (kept && sim.time - kept.at < 3) return kept.ok;
  const pts = sim.nav.path(v.x, v.y, u.x, u.y);
  let len = 0;
  let [x, y] = [v.x, v.y];
  for (const [px, py] of pts) {
    len += Math.hypot(px - x, py - y);
    [x, y] = [px, py];
  }
  const ok = pts.length > 0 && len <= HELP.walk;
  walks.set(u, { at: sim.time, ok });
  return ok;
}
