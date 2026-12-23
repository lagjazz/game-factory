// How the computer's soldiers fight: find cover against the one they fear, come up and shoot in bursts,
// throw a grenade at someone who hides too long, run from grenades, and flank. Allies stay near the player
// (or where the player sent them). Returns the same intent the player's hands give. Do not edit: change game.json instead.
import { blockedAt, crossAt, segDistance, THICK } from "./map.js";
import { perceive, SUSPECT } from "./sense.js";
import { armoured, ROLES } from "./kinds.js";
import { GEAR } from "./gear.js";
import { warded } from "./arts.js";
import { isMachine } from "./gadgets.js";
import { outOfRings, reachable, waitForLight, wayTo } from "./gates.js";

const THINK = 0.25; // seconds between decisions; aiming and walking go on every step
const SEE = 26; // metres: how far an alert soldier sees
const AIM_DRIFT = 0.9; // seconds for the aim to wander to its next miss
const DANGER = 6.2; // run from a grenade this close
const NADE_WAIT = 5; // a foe this long in one place earns a grenade
const NADE_GAP = 7; // seconds between grenades of one fight

export const near = (a, x, y) => Math.hypot(a.x - x, a.y - y);
const burstOf = (g) => (g.lands ?? g.target).slice(0, 2); // where a flying grenade will burst

/** Would a grenade from u towards target burst where it does good? Its flight touches no wall (in a room: out through
 * the window or not at all; off a wall it comes back, shows where he is and hurts his own), the blast reaches the
 * target (no wall between), and it is far from u and from everyone of u's side. */
export function safeThrow(sim, u, target) {
  const r = sim.game.grenade?.radius ?? 5;
  const [x, y, z, walls] = sim.landing(u, target);
  if (walls > 0) return false;
  if (Math.hypot(x - target[0], y - target[1]) > r * 0.6) return false; // stopped short: wasted, or worse
  const shield = blockedAt(sim.solids, x, y, Math.max(z, 0.3), target[0], target[1], 1.0);
  if (shield && !shield.wall?.low) return false; // a wall or ruin takes the whole blast
  if (near(u, x, y) < r + 2) return false; // it walks away while the fuse burns, but not that fast
  return !sim.units.some((o) => o.alive && o !== u && o.side === u.side && near(o, x, y) < r + 2.5); // friends move too
}

/** May vehicle u fire its big gun at t? Not while one of its own men stands where the shell would burst. */
export function clearShot(sim, u, t) {
  const r = (u.guns?.[0]?.w ?? sim.game.weapons[u.def.weapon])?.splash ?? 0;
  return !sim.units.some((o) => o.alive && o !== u && o.side === u.side && !o.def.vehicle && near(o, t.x, t.y) < r + 1);
}

/** One decision step for soldier u: returns {mx, my, ax, ay, fire, fire2, grenade, reload}. */
export function think(sim, u) {
  const b = u.brain;
  if (!b.next || sim.time >= b.next) {
    b.dt = sim.time - (b.prev ?? sim.time);
    b.prev = sim.time;
    b.next = sim.time + THINK * (0.8 + sim.rnd() * 0.4);
    (u.def.vehicle && !u.def.role ? planVehicle : u.def.role === "sentry" ? ROLES.sentry : u.side === "us" ? planAlly : planEnemy)(sim, u, b);
    if (blastAhead(sim, u, b)) b.move = null; // wait out the fuse short of it
  }
  return u.side === "us" ? waitForLight(sim, u, outOfRings(sim, u, act(sim, u, b))) : act(sim, u, b);
}

/** A live grenade that will burst on u's way, while u is still clear of it: walking on would take u into the blast.
 * A vehicle stops only for its own side's (they tell it by radio); one of yours it does not see coming. */
function blastAhead(sim, u, b) {
  const to = b.move?.path?.[0];
  if (!to) return false;
  return sim.grenades.some((g) => {
    if (u.def.vehicle && g.side !== u.side) return false;
    const [x, y] = burstOf(g);
    return near(u, x, y) > DANGER && segDistance(u.x, u.y, to[0], to[1], x, y).d < DANGER;
  });
}

// ---- decisions (every THINK seconds) ----

export function foeInSight(sim, u, range = SEE) {
  let best = null;
  for (const o of sim.foesOf(u)) {
    if (o.dived) continue;
    const d = near(u, o.x, o.y) + (u.side === "us" && warded(sim, o) ? 40 : 0) + (sim.shielded(o) && u.side === "us" ? 12 : 0); // one behind a shield is the last to shoot at
    if (near(u, o.x, o.y) < range && (!best || d < best.d) && sim.sees(u, o)) best = { o, d };
  }
  return best?.o ?? null;
}

function planEnemy(sim, u, b) {
  if (!u.alert) {
    perceive(sim, u, b, b.dt);
    if (!u.alert) return planUnaware(sim, u, b);
  }
  const role = ROLES[u.def.role];
  if (role) return role(sim, u, b);
  planFight(sim, u, b, { anchor: null, hide: [1.2, 2.6], shoot: [0.8, 1.6], flank: u.id % 3 === 0 });
}

/** Not yet aware: walk the beat, or stand guard looking about; turn to and then go to look at anything odd. */
function planUnaware(sim, u, b) {
  Object.assign(b, { target: null, fire: false, walk: true });
  if (u.aware > SUSPECT && b.look) {
    b.lookAt = b.look;
    if (u.aware > 0.6 && near(u, ...b.look) > 3) goTo(sim, u, b, b.look); // something there: go and see
    else b.move = null;
    return;
  }
  if (u.patrol) {
    b.leg ??= 0;
    const [x, y] = u.patrol[b.leg];
    if (near(u, x, y) < 0.5) {
      b.restUntil ??= sim.time + 2 + sim.rnd() * 3;
      b.move = null;
      if (sim.time > b.restUntil) {
        b.leg = (b.leg + 1) % u.patrol.length;
        b.restUntil = null;
      }
    } else if (!b.move) goTo(sim, u, b, [x, y]);
  } else if (u.home && near(u, ...u.home) > 1) goTo(sim, u, b, u.home);
  else b.move = null;
  // a guard sweeps its gaze to and fro around the way it faces
  // a guard looks one way a while, then another: mostly to its front, now and then over its shoulder
  if (!b.move) {
    if (!b.glanceUntil || sim.time > b.glanceUntil) {
      const behind = sim.rnd() < 0.2;
      b.glance = u.face + (behind ? Math.PI + (sim.rnd() - 0.5) * 1.2 : (sim.rnd() - 0.5) * 2.4);
      b.glanceUntil = sim.time + 2 + sim.rnd() * 2.5;
    }
    b.lookAt = [u.x + Math.cos(b.glance) * 10, u.y + Math.sin(b.glance) * 10];
  } else b.lookAt = null;
}

function planAlly(sim, u, b) {
  const p = sim.player;
  const anchor = sim.order ? { x: sim.order[0], y: sim.order[1] } : p;
  // weapons free once anyone knows we are here, or once the player has fired; till then, keep quiet
  const loud = sim.time - p.firedAt < 4 || sim.foesOf(u).some((o) => o.alert && near(anchor, o.x, o.y) < SEE + 6);
  const threat = loud ? foeInSight(sim, u, SEE) : null;
  b.walk = false;
  b.down = p.crouching && !loud; // creep when the player creeps
  if (!threat && !loud) {
    // follow: a little behind and to the side of the player, or stand where sent
    const back = sim.order ? [anchor.x, anchor.y] : [p.x - Math.cos(p.aimYaw) * 2.4 + Math.sin(p.aimYaw) * 1.6 * side(u), p.y - Math.sin(p.aimYaw) * 2.4 - Math.cos(p.aimYaw) * 1.6 * side(u)];
    if (near(u, ...back) > 1.6) goTo(sim, u, b, back);
    else b.move = null;
    Object.assign(b, { target: null, fire: false, spot: null });
    return;
  }
  planFight(sim, u, b, { anchor, hide: [0.5, 1.1], shoot: [1.4, 2.4], flank: false });
}

const side = (u) => (u.id % 2 ? 1 : -1);

export function planFight(sim, u, b, { anchor, hide, shoot, flank }) {
  b.walk = false;
  b.down = undefined;
  const seen = foeInSight(sim, u);
  // what one sees, the squad knows (by radio); what nobody sees, nobody knows
  const squad = u.fight ?? (u.side === "us" ? sim.usIntel ??= {} : null);
  if (seen) {
    b.last = { o: seen, x: seen.x, y: seen.y, at: sim.time };
    if (squad) squad.intel = b.last;
  } else if (squad?.intel && (!b.last || squad.intel.at > b.last.at)) b.last = { ...squad.intel };
  const threat = seen ?? (b.last && sim.time - b.last.at < 20 && b.last.o.alive ? b.last.o : null);
  b.target = seen;
  if (!threat) {
    Object.assign(b, { fire: false, lookAt: null });
    if (u.side === "them" && u.fight && u.fight.state !== "clear") hunt(sim, u, b);
    return;
  }
  const tx = seen ? seen.x : b.last.x;
  const ty = seen ? seen.y : b.last.y;
  // lost sight of the foe: look where it was, then about, searching, as one would
  if (seen) b.lookAt = null;
  else {
    const since = sim.time - b.last.at;
    const towards = Math.atan2(ty - u.y, tx - u.x);
    const a = towards + (since > 1.5 ? Math.sin(sim.time * 1.4 + u.id) * Math.min(1.3, (since - 1.5) * 0.6) : 0);
    b.lookAt = [u.x + Math.cos(a) * 10, u.y + Math.sin(a) * 10];
  }
  // where it stays: a grenade there earns no patience
  if (!b.watch || near({ x: tx, y: ty }, b.watch.x, b.watch.y) > 2) b.watch = { x: tx, y: ty, since: sim.time };
  const danger = sim.grenades.find((g) => near(u, g.x, g.y) < DANGER) ?? sim.grenades.find((g) => near(u, ...burstOf(g)) < DANGER);
  // nobody seen for a while from this spot: move up to one nearer the foe
  // (ours: seen but behind his cover, out of the gun's line, is no better than unseen: go nearer or round)
  const inLine = seen && (!sim.works || u.side !== "us" || sim.canHit(u, seen));
  if (inLine) b.seenAt = sim.time;
  // one who came to help keeps coming, spot by spot, till it sees the foe
  const coming = Boolean(u.helping !== undefined && !seen);
  const stale = b.spot && near(u, b.spot.x, b.spot.y) < 0.6 && (coming || sim.time - (b.seenAt ?? sim.time) > (u.def.patience ?? 5));
  if (stale) {
    b.closer = near(b.spot, tx, ty) - 4;
    b.seenAt = sim.time;
  } else if (inLine) b.closer = null;
  const spotBad = stale || !b.spot || !covers(sim, b.spot, tx, ty) || (danger && near(b.spot, danger.x, danger.y) < DANGER) || (anchor && near(anchor, b.spot.x, b.spot.y) > 8);
  if (spotBad) {
    b.spot = pickSpot(sim, u, tx, ty, { anchor, flank, danger, closer: b.closer }) ?? (stale ? null : b.spot);
    if (b.spot) {
      goTo(sim, u, b, [b.spot.x, b.spot.y]);
      if (!b.move && near(u, b.spot.x, b.spot.y) > 0.6) {
        (b.shut ??= new Set()).add(b.spot); // no way there: never again
        b.spot = null;
        if (!seen) goTo(sim, u, b, [tx, ty]);
      }
    } else if (danger) goTo(sim, u, b, [u.x + (u.x - danger.x) * 2, u.y + (u.y - danger.y) * 2]);
    else if (!seen) goTo(sim, u, b, [tx, ty]); // nowhere to hide and nothing to see: close in
    else b.move = null;
    b.phase = "hide";
    b.until = sim.time + 0.4;
  }
  const there = b.spot && near(u, b.spot.x, b.spot.y) < 0.6;
  if (b.spot && !there && !b.move) { // pushed off it, or stopped short: go on, but not for ever
    b.tries = b.triedFor === b.spot ? b.tries + 1 : 1;
    b.triedFor = b.spot;
    if (b.tries > 5) (b.shut ??= new Set()).add(b.spot), (b.spot = null);
    else goTo(sim, u, b, [b.spot.x, b.spot.y]);
  }
  if (there || !b.spot) {
    b.move = there ? null : b.move;
    if (sim.time >= b.until) {
      b.phase = b.phase === "shoot" ? "hide" : "shoot";
      const [lo, hi] = b.phase === "shoot" ? shoot : hide;
      b.until = sim.time + lo + sim.rnd() * (hi - lo);
    }
  } else b.phase = sim.rnd() < 0.35 && seen ? "shoot" : "hide"; // sometimes shoot on the run
  // the aim wanders off the target and settles on it the longer it is held
  if (b.aimOn !== threat) Object.assign(b, { aimOn: threat, aimSince: sim.time });
  const skill = b.skill ?? u.def.skill ?? 0.5;
  if (!b.errAt || sim.time - b.errAt > AIM_DRIFT) {
    b.err = aimError(sim, u, threat, skill, sim.time - b.aimSince);
    b.errAt = sim.time;
  }
  const w = sim.weaponOf(u);
  b.fire = b.phase === "shoot" && seen !== null && near(u, tx, ty) < (w?.range ?? 25) * 0.9 && sim.time - b.aimSince > (u.def.react ?? 0.5);
  b.reload = b.phase === "hide" && w && sim.ammo(u) < (w.mag ?? 0) * 0.5;
  // a grenade for someone who hides too long in one place
  const fight = u.fight ?? sim;
  const d = near(u, threat.x, threat.y);
  b.grenade = null;
  if (u.grenades > 0 && sim.time - b.watch.since > NADE_WAIT && d > 5 && d < 16 && sim.time - (fight.lastNade ?? -99) > NADE_GAP && sim.rnd() < 0.5) {
    fight.lastNade = sim.time;
    b.grenade = [tx, ty];
  }
}

/** An enemy who lost the trail long ago while its fight goes on comes looking, at a walk, towards where the player
 * is: a squad that hid in a back room for good would leave a fight nobody can finish. It stays on its own ground. */
const HUNT_REPATH = 2;
function hunt(sim, u, b) {
  const p = sim.player;
  if (!p?.alive) return;
  b.walk = true;
  b.spot = null;
  const nade = sim.grenades.find((g) => near(u, ...burstOf(g)) < DANGER);
  if (nade) {
    const [x, y] = burstOf(nade);
    b.walk = false;
    return goTo(sim, u, b, [u.x + (u.x - x) * 2, u.y + (u.y - y) * 2]); // out of the blast first, running
  }
  const ground = groundOf(u);
  if (sim.works && ground && !onGround(ground, p.x, p.y)) {
    // he is outside their hall: back to their posts, eyes on where he must come from, not a crowd in the doorway
    if (u.home && near(u, ...u.home) > 1.2) !b.move && goTo(sim, u, b, u.home);
    else b.move = null;
    b.lookAt = [p.x, p.y];
    return;
  }
  const goal = b.move?.goal;
  // a fresh way at most every HUNT_REPATH seconds: a path across a big map is dear, and a dozen foes hunt at once
  const stale = !goal || near(p, goal[0], goal[1]) > 4 || near(u, goal[0], goal[1]) < 1;
  if (stale && !(sim.time - (b.huntAt ?? -Infinity) < HUNT_REPATH)) {
    goTo(sim, u, b, [p.x, p.y]);
    b.huntAt = sim.time;
  }
  const a = Math.atan2(p.y - u.y, p.x - u.x) + Math.sin(sim.time * 1.1 + u.id) * 0.9;
  b.lookAt = [u.x + Math.cos(a) * 10, u.y + Math.sin(a) * 10];
}

/** Where the aim wanders off target: an angle that shrinks while one aims at the same foe, more on a running foe. */
export function aimError(sim, u, t, skill, held) {
  const settle = Math.min(1, held / 2.5);
  const deg = (1 - skill) * 16 * (1 - settle * 0.6) + (t.moving ? 5 : 0);
  const a = (sim.rnd() - 0.5) * 2 * deg * (Math.PI / 180);
  const d = near(u, t.x, t.y);
  return [-Math.sin(Math.atan2(t.y - u.y, t.x - u.x)) * Math.tan(a) * d, Math.cos(Math.atan2(t.y - u.y, t.x - u.x)) * Math.tan(a) * d];
}

/** Does crouching at spot s hide one from a shooter at (tx, ty)? */
function covers(sim, s, tx, ty) {
  if (s.wall) return crossAt(tx, ty, s.x, s.y, s.wall.ax, s.wall.ay, s.wall.bx, s.wall.by, THICK / 2) !== null && near(s, tx, ty) > 3;
  return Boolean(blockedAt(sim.solids, tx, ty, 1.4, s.x, s.y, 0.9));
}

function pickSpot(sim, u, tx, ty, { anchor, flank, danger, closer = null }) {
  const taken = sim.units.filter((o) => o !== u && o.alive && o.brain.spot).map((o) => o.brain.spot);
  const want = closer ? Math.max(5, closer - 2) : u.side === "us" ? 11 : 14;
  const ground = groundOf(u);
  let best = null;
  for (const s of sim.spots) {
    if (u.brain.shut?.has(s)) continue;
    const d = near(u, s.x, s.y);
    if (d > 16 || !onGround(ground, s.x, s.y) || (u.side === "us" && !reachable(sim, s.x, s.y))) continue;
    if (anchor && near(anchor, s.x, s.y) > 7) continue;
    if (danger && near(s, danger.x, danger.y) < DANGER + 1) continue;
    if (taken.some((t) => near(t, s.x, s.y) < 1.3)) continue;
    if (!covers(sim, s, tx, ty)) continue;
    const range = near(s, tx, ty);
    if (closer && (range > closer || s === u.brain.spot)) continue;
    let score = d * 0.6 + Math.abs(range - want) * 0.5 + (s.wall ? 0 : 4); // round a ruin one cannot shoot back
    if (flank) {
      const [hx, hy] = u.home ?? [u.x, u.y];
      const turn = Math.atan2(s.y - ty, s.x - tx) - Math.atan2(hy - ty, hx - tx);
      score -= Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 3; // round the side, away from where the fight began
    }
    if (!best || score < best.score) best = { s, score };
  }
  return best?.s ?? null;
}

/** The enemy holds its own ground: never further out than a little past its fight's zone, or the one it came to help. */
function groundOf(u) {
  if (!u.fight || u.def.nimble) return null; // dogs and drones go where he goes
  const zones = [u.fight.zone, ...(u.helping?.zone ? [u.helping.zone] : [])];
  const [x0, y0] = [Math.min(...zones.map((z) => z[0])), Math.min(...zones.map((z) => z[1]))];
  const [x1, y1] = [Math.max(...zones.map((z) => z[2])), Math.max(...zones.map((z) => z[3]))];
  return u.fight.room ? [x0 + 0.6, y0 + 0.6, x1 - 0.6, y1 - 0.6] : [x0 - 3, y0, x1 + 3, y1]; // in a works map a room's men stay in it
}

const onGround = (g, x, y) => !g || (x >= g[0] && x <= g[2] && y >= g[1] && y <= g[3]);

export function goTo(sim, u, b, [x, y]) {
  const g = groundOf(u);
  if (g) [x, y] = [Math.max(g[0], Math.min(g[2], x)), Math.max(g[1], Math.min(g[3], y))];
  let path = sim.nav.path(u.x, u.y, x, y);
  if (!path.length && near(u, x, y) > 3 && sim.spots.length) {
    // into a wall or a wreck: to the place nearest to it that one can stand in
    const s = sim.spots.reduce((p, q) => (near(q, x, y) < near(p, x, y) ? q : p));
    if (near(u, s.x, s.y) > 0.6) path = sim.nav.path(u.x, u.y, s.x, s.y);
  }
  b.move = path.length ? { goal: [x, y], path } : null; // no way there: think again, rather than stand with a goal and no path
}

function planVehicle(sim, u, b) {
  if (!u.alert) {
    perceive(sim, u, b, b.dt);
    if (!u.alert) return Object.assign(b, { move: null, fire: false, target: null, lookAt: [u.x + Math.cos(u.face) * 10, u.y + Math.sin(u.face) * 10] });
  }
  const seen = foeInSight(sim, u, 40);
  if (seen) {
    b.last = { o: seen, x: seen.x, y: seen.y, at: sim.time };
    if (u.fight) u.fight.intel = b.last;
  } else if (u.fight?.intel && (!b.last || u.fight.intel.at > b.last.at)) b.last = { ...u.fight.intel };
  const t = seen ?? b.last?.o;
  if (!t?.alive) return Object.assign(b, { move: null, fire: false, target: null });
  b.target = t;
  // the main gun lines up slowly and true; the machine gun beside it sprays like any gunner's
  if (!b.errAt || sim.time - b.errAt > AIM_DRIFT) {
    b.err = b.lockedAt != null ? [0, 0] : aimError(sim, u, t, u.def.skill ?? 0.4, 0);
    b.errAt = sim.time;
  }
  const d = near(u, t.x, t.y);
  const keep = u.def.keep ?? [10, 18];
  if (d > keep[1] || !sim.sees(u, t)) goTo(sim, u, b, [t.x, t.y]);
  else if (d < keep[0]) goTo(sim, u, b, [u.x + (u.x - t.x), u.y + (u.y - t.y)]);
  else b.move = null;
  const want = Math.atan2(t.y - u.y, t.x - u.x);
  const lined = Math.abs(Math.atan2(Math.sin(want - u.aimYaw), Math.cos(want - u.aimYaw))) < 0.06;
  // the big gun holds its laser on the target a while before it fires: time to run
  if (!lined || !sim.sees(u, t)) b.lockedAt = null;
  else b.lockedAt ??= sim.time;
  b.fire = b.lockedAt !== null && sim.time - b.lockedAt > (u.def.lock ?? 1.2) && clearShot(sim, u, t);
  b.fire2 = sim.sees(u, t) && d < 22 && b.lockedAt == null; // while the big gun lines up, its crew is not on the machine gun
}

// ---- every step ----

function act(sim, u, b) {
  const it = { mx: 0, my: 0 };
  if (b.lob && b.fire) [it.ax, it.ay, it.fire] = [b.lob[0], b.lob[1], true];
  if (b.move?.path?.length) {
    let [x, y] = b.move.path[0];
    if (near(u, x, y) < (b.move.path.length > 1 && !(b.strict > sim.time) ? 0.35 : 0.12)) {
      b.move.path.shift();
      if (!b.move.path.length) b.move = null;
      else [x, y] = b.move.path[0];
    }
    const d = near(u, x, y) || 1;
    if (b.move) [it.mx, it.my] = [(x - u.x) / d, (y - u.y) / d];
  }
  // caught on a corner (works maps): a second without getting on, and the way is looked for again from where he stands
  if (sim.works && b.move && (it.mx || it.my)) {
    if (!b.mark || near(u, b.mark.x, b.mark.y) > 0.25) b.mark = { x: u.x, y: u.y, at: sim.time };
    else if (sim.time - b.mark.at > 1) {
      // and the next corners are taken to the point, not cut; hanging again, cut as ever
      b.strict = b.strict > sim.time - 2 ? 0 : sim.time + 2;
      [b.move, b.mark] = [null, null];
    }
  } else b.mark = null;
  const t = b.target;
  // the miss drifts smoothly from one to the next: a steady laser, not a twitching one
  const [ex, ey] = b.err ?? [0, 0];
  b.errNow = b.errNow ? [b.errNow[0] + (ex - b.errNow[0]) * 0.06, b.errNow[1] + (ey - b.errNow[1]) * 0.06] : [ex, ey];
  if (t?.alive) {
    it.ax = t.x + b.errNow[0];
    it.ay = t.y + b.errNow[1];
    it.fire = Boolean(b.fire);
    it.fire2 = Boolean(b.fire2);
  } else if (it.fire) void 0; // over cover, at a place
  else if (b.lookAt) [it.ax, it.ay] = b.lookAt;
  else if (b.move?.path?.length) [it.ax, it.ay] = b.move.path[0];
  if (b.walk) it.walk = true;
  if (b.down !== undefined) it.down = b.down;
  if (b.reload) it.reload = true;
  if (b.grenade) {
    if (safeThrow(sim, u, b.grenade)) it.grenade = b.grenade;
    b.grenade = null;
  }
  return it;
}

/** The fight to go to next: the first in order that can be walked to; without gates simply the first left. */
function nextFight(sim, u) {
  const open = sim.fights.filter((f) => f.state !== "clear" && f.state !== "held");
  if (!sim.works) return open[0];
  const by = open.map((f) => ({ f, o: sim.units.filter((o) => o.alive && o.fight === f && reachable(sim, o.x, o.y)).length })).find((x) => x.o);
  return by?.f ?? open.find((f) => sim.units.some((o) => o.alive && o.fight === f)) ?? open.find((f) => u.x > f.zone[0] && u.x < f.zone[2] && u.y > f.zone[1] && u.y < f.zone[3]);
}

/** Metres to walk to o (Infinity: no way). */
function wayLong(sim, u, o) {
  if (!reachable(sim, o.x, o.y)) return Infinity;
  let [x, y, d] = [u.x, u.y, 0];
  for (const [a, b] of sim.nav.path(u.x, u.y, o.x, o.y)) [d, x, y] = [d + Math.hypot(a - x, b - y), a, b];
  return d || Infinity;
}

/** Where the way leads on from here when no foe can be reached. */
function onward(sim, u) {
  const f = nextFight(sim, u);
  const o = f && sim.units.find((x) => x.alive && x.fight === f);
  return wayTo(sim, o ? [o.x, o.y] : (sim.game.exit?.slice(0, 2) ?? [u.x, u.y])).at;
}

/** When the computer player uses what he carries. */
function gadgetFor(sim, u, b, it) {
  if (!u.gadget || u.gadgetWait > 0) return;
  const foes = sim.foesOf(u).filter((o) => o.alert && near(u, o.x, o.y) < 16);
  const use = { dome: u.hp < u.def.hp * 0.5 && foes.length > 0, emp: foes.some((o) => isMachine(o) && near(u, o.x, o.y) < 9), sentry: foes.length > 1, blink: false }[u.gadget];
  if (use) it.gadget = b.target ? [b.target.x, b.target.y] : [u.x + 1, u.y];
}

/** The player played by the computer (for the gate): walks to the next fight, then fights like everyone else. */
const STALK = 6; // seconds the computer player keeps after a foe it set out to creep up on, out of sight
export function playerBot(sim, { skill = 0.6 } = {}) {
  const u = sim.player;
  const b = u.brain;
  b.skill = skill;
  if (!b.next || sim.time >= b.next) {
    b.next = sim.time + THINK;
    const known = sim.foesOf(u).some((o) => o.alert && near(u, o.x, o.y) < SEE);
    let busy = foeInSight(sim, u) || known;
    // one who does not know of us and stands where we cannot walk (over a pit, beyond a gate) is left in peace
    const spied = busy && foeInSight(sim, u);
    const seen = spied && ((spied.alert && (reachable(sim, spied.x, spied.y) || sim.canHit(u, spied))) || !sim.works || wayLong(sim, u, spied) < 20 + near(u, spied.x, spied.y)) ? spied : null;
    busy = seen || known; // (one spied over a pit is no business of ours yet)
    if (!busy) b.safe = [u.x, u.y];
    const foes = sim.foesOf(u).filter((o) => o.alert && near(u, o.x, o.y) < SEE + 4);
    // a grenade at our feet comes before anything else: get out of its reach, behind something if we can
    // anyone's: one of ours that came back off a wall kills just the same
    const nade = sim.grenades.find((g) => near(u, g.x, g.y) < DANGER || near(u, ...burstOf(g)) < DANGER);
    if (nade) {
      const [gx, gy] = near(u, nade.x, nade.y) < DANGER ? [nade.x, nade.y] : burstOf(nade);
      const out = sim.spots.filter((p) => near(p, gx, gy) > DANGER + 0.5 && near(u, p.x, p.y) < 9).sort((a, c) => near(u, a.x, a.y) - near(u, c.x, c.y))[0];
      goTo(sim, u, b, out ? [out.x, out.y] : [u.x + (u.x - gx) * 3, u.y + (u.y - gy) * 3]);
      Object.assign(b, { spot: null, hideAt: null, fire: false });
      return act(sim, u, b);
    }
    if (u.hp < u.def.hp * 0.6) b.healing = true;
    if (u.hp > u.def.hp * 0.9) b.healing = false;
    if (b.healing && foes.length) {
      const kit = sim.items.filter((it) => !it.taken && it.kind === "medkit" && near(u, it.x, it.y) < 16).sort((a, c) => near(u, a.x, a.y) - near(u, c.x, c.y))[0];
      if (kit) {
        if (!b.move || near({ x: b.move.goal[0], y: b.move.goal[1] }, kit.x, kit.y) > 0.5) goTo(sim, u, b, [kit.x, kit.y]);
        return Object.assign(b, { target: null, fire: false, spot: null, hideAt: null }), act(sim, u, b);
      }
      // out of every foe's sight until the wounds close
      const hidden = (x, y) => foes.every((o) => blockedAt(sim.solids, o.x, o.y, 1.4, x, y, 1.0));
      if (!b.hideAt || !hidden(...b.hideAt)) {
        const spots = sim.spots.filter((p) => near(u, p.x, p.y) < 14 && hidden(p.x, p.y)).sort((a, c) => near(u, a.x, a.y) - near(u, c.x, c.y));
        b.hideAt = spots[0] ? [spots[0].x, spots[0].y] : b.safe ?? null; // or back to where none saw us
        if (b.hideAt) goTo(sim, u, b, b.hideAt);
      }
      if (b.hideAt) return Object.assign(b, { target: null, fire: false, spot: null }), act(sim, u, b);
    }
    b.hideAt = null;
    // every gun empty: fetch rounds (the dead's magazines, a supply crate) before anything else; grenades meanwhile
    if (u.guns.length && u.guns.every((g) => g.mag + g.spare <= 0)) {
      const stores = [...sim.drops, ...sim.supplies].filter((d) => !d.taken).sort((a, c) => near(u, a.x, a.y) - near(u, c.x, c.y));
      const store = stores[0];
      if (store && (!b.move || near({ x: b.move.goal[0], y: b.move.goal[1] }, store.x, store.y) > 0.5)) goTo(sim, u, b, [store.x, store.y]);
      if (seen && u.grenades > 0 && near(u, seen.x, seen.y) > 6 && near(u, seen.x, seen.y) < 17 && sim.time - (b.lastNade ?? -99) > 3) {
        b.lastNade = sim.time;
        b.grenade = [seen.x, seen.y];
      }
      Object.assign(b, { spot: null, fire: false, target: null });
      return act(sim, u, b);
    }
    // a tank and nothing that hurts it: fetch the gun that does, before anything else
    b.armour ||= sim.foesOf(u).some((o) => armoured(o) && (o.alert || near(u, o.x, o.y) < 30)); // once known of, it is not forgotten on the way back for the gun
    if (!sim.foesOf(u).some(armoured)) b.armour = false;
    const noRockets = b.armour && !u.guns.some((g) => g.w.pierce && g.mag + g.spare > 0);
    const hasLauncher = u.guns.some((g) => g.w.pierce);
    const heavyCase = noRockets && (sim.arms.find((a) => !a.taken && sim.game.weapons[a.weapon]?.pierce) ?? (hasLauncher ? sim.supplies.filter((c) => !c.taken).sort((a, c) => near(u, a.x, a.y) - near(u, c.x, c.y))[0] : null));
    if (heavyCase) {
      if (!b.move || near({ x: b.move.goal[0], y: b.move.goal[1] }, heavyCase.x, heavyCase.y) > 1) goTo(sim, u, b, [heavyCase.x, heavyCase.y]);
      Object.assign(b, { spot: null, fire: Boolean(seen), target: seen && !armoured(seen) ? seen : null });
      return act(sim, u, b);
    }
    // a shield coming on: his front stops every bullet, so a grenade at his feet, and never let him get close
    const wall = seen && sim.shielded(seen) && sim.canHit(u, seen) ? seen : null;
    if (wall && near(u, wall.x, wall.y) < 6 && !b.healing) {
      const back = sim.spots.filter((s) => near(wall, s.x, s.y) > 9 && near(u, s.x, s.y) < 13).sort((a, c) => near(u, a.x, a.y) - near(u, c.x, c.y))[0];
      if (back) (goTo(sim, u, b, [back.x, back.y]), Object.assign(b, { spot: null, fire: false, target: null, lookAt: [wall.x, wall.y] }));
      if (back) return act(sim, u, b);
    }
    if (wall && u.grenades > 0 && near(u, wall.x, wall.y) > 6 && near(u, wall.x, wall.y) < 16 && sim.time - (b.lastNade ?? -99) > 2.5) {
      b.lastNade = sim.time;
      b.grenade = [wall.x, wall.y];
    }
    const tank = !u.guns.some((g) => g.w.pierce && g.mag + g.spare > 0) && sim.foesOf(u).find((o) => armoured(o) && !o.def.fly && near(u, o.x, o.y) > 6 && near(u, o.x, o.y) < 16 && sim.sees(u, o));
    if (tank && u.grenades > 0 && sim.time - (b.lastNade ?? -99) > 3) {
      b.lastNade = sim.time; // out of rockets: grenades under its tracks
      b.grenade = [tank.x, tank.y];
    } else if (seen && u.grenades > 0 && seen.crouching && seen.cover && near(u, seen.x, seen.y) > 6 && near(u, seen.x, seen.y) < 17 && sim.time - (b.lastNade ?? -99) > 5) {
      b.lastNade = sim.time;
      b.grenade = [seen.x, seen.y];
    }
    // to and fro in one place for long, nobody felled: stop weighing it and go on for a while, shooting at whoever shows
    if (sim.works) {
      if (!b.camp || near(u, b.camp.x, b.camp.y) > 5 || b.healing || sim.stats.kills !== b.camp.kills) b.camp = { x: u.x, y: u.y, at: sim.time, kills: sim.stats.kills };
      if (sim.time - b.camp.at > 40) [b.push, b.camp] = [sim.time + 7, null];
      if (b.push > sim.time) {
        const next = nextFight(sim, u);
        const o = sim.foesOf(u).filter((x) => reachable(sim, x.x, x.y) && !warded(sim, x) && (!next || x.fight === next || x.alert)).sort((p, q) => near(u, p.x, p.y) - near(u, q.x, q.y))[0];
        const goal = o ? [o.x, o.y] : onward(sim, u);
        if (!b.move || near({ x: b.move.goal[0], y: b.move.goal[1] }, ...goal) > 2) goTo(sim, u, b, goal);
        const hit = seen && sim.canHit(u, seen);
        return Object.assign(b, { spot: null, target: hit ? seen : null, fire: Boolean(hit), lookAt: null, err: [0, 0] }), act(sim, u, b);
      }
    }
    // a warded boss: his nodes first, from near enough to hit them
    const node = seen && warded(sim, seen) && !b.healing && sim.units.filter((o) => o.alive && o.def.node && o.fight === seen.fight && reachable(sim, o.x, o.y)).sort((a, c) => near(u, a.x, a.y) - near(u, c.x, c.y))[0];
    if (node) {
      const clear = near(u, node.x, node.y) < 20 && sim.canHit(u, node);
      if (clear) b.move = null;
      else if (!b.move || near({ x: b.move.goal[0], y: b.move.goal[1] }, node.x, node.y) > 2) goTo(sim, u, b, [node.x, node.y]);
      return Object.assign(b, { spot: null, target: clear ? node : null, fire: clear, lookAt: clear ? null : [node.x, node.y], err: [0, 0], quietFrom: 0 }), act(sim, u, b);
    }
    // a stand-off (they wait, we wait): after a while go in, shooting
    if (sim.works && busy && !b.healing) {
      const near1 = [...foes, ...(seen && !seen.alert ? [seen] : [])].filter((o) => reachable(sim, o.x, o.y) && !warded(sim, o)).sort((a, c) => near(u, a.x, a.y) - near(u, c.x, c.y))[0];
      const fresh = Math.max(b.quietFrom ?? 0, u.hurtAt, ...foes.map((o) => o.hurtAt));
      if (!b.quietFrom) b.quietFrom = sim.time;
      if (near1 && sim.time - fresh > 9) {
        const easy = foes.filter((o) => near(u, o.x, o.y) < 24 && sim.canHit(u, o) && !warded(sim, o)).sort((a, c) => near(u, a.x, a.y) - near(u, c.x, c.y))[0];
        if (!b.move || near({ x: b.move.goal[0], y: b.move.goal[1] }, near1.x, near1.y) > 2) goTo(sim, u, b, [near1.x, near1.y]);
        return Object.assign(b, { spot: null, target: easy ?? null, fire: Boolean(easy), lookAt: easy ? null : [near1.x, near1.y], err: [0, 0] }), act(sim, u, b);
      }
    } else b.quietFrom = 0;
    // far off and not hurting us: on towards him, shooting as we go (cover from him would put him out of sight again)
    if (sim.works && foes.length < 2 && seen?.alert && near(u, seen.x, seen.y) > 17 && sim.time - u.hurtAt > 2.5 && reachable(sim, seen.x, seen.y)) {
      if (!b.move || near({ x: b.move.goal[0], y: b.move.goal[1] }, seen.x, seen.y) > 3) goTo(sim, u, b, [seen.x, seen.y]);
      return Object.assign(b, { spot: null, target: seen, fire: sim.canHit(u, seen), err: aimError(sim, u, seen, skill, 1) }), act(sim, u, b);
    }
    const sneaking = seen && !seen.alert && !sim.foesOf(u).some((o) => o.alert && near(u, o.x, o.y) < SEE) && near(u, seen.x, seen.y) > 15;
    if (sneaking) {
      // it has not seen us: creep closer before the first shot
      b.stalk = { o: seen, until: sim.time + STALK };
      if (!b.move || near({ x: b.move.goal[0], y: b.move.goal[1] }, seen.x, seen.y) > 3) goTo(sim, u, b, [seen.x, seen.y]);
      Object.assign(b, { target: null, fire: false, spot: null, lookAt: [seen.x, seen.y] });
    } else if ((seen && (reachable(sim, seen.x, seen.y) || (near(u, seen.x, seen.y) < 24 && sim.canHit(u, seen)))) || (busy && b.last && sim.time - b.last.at < 15 && reachable(sim, b.last.x, b.last.y))) planFight(sim, u, b, { anchor: null, hide: [0.4, 0.9], shoot: [1.2, 2.2], flank: false });
    else if (busy) {
      // they know where we are but we see none: a gun lying close by first, then find the nearest
      const arm = sim.works && sim.arms.find((a) => !a.taken && near(u, a.x, a.y) < 18 && reachable(sim, a.x, a.y));
      const foe = arm ?? sim.foesOf(u).filter((o) => o.alert && reachable(sim, o.x, o.y)).sort((a, c) => near(u, a.x, a.y) - near(u, c.x, c.y))[0] ?? { x: onward(sim, u)[0], y: onward(sim, u)[1] };
      if (!b.move || near({ x: b.move.goal[0], y: b.move.goal[1] }, foe.x, foe.y) > 3) goTo(sim, u, b, [foe.x, foe.y]);
      Object.assign(b, { target: null, fire: false, spot: null });
    }
    else {
      const left = sim.foesOf(u);
      const next = nextFight(sim, u);
      // the one we set out to creep up on, though a doorway's edge hides it a moment; else the nearest
      const stalked = b.stalk && sim.time < b.stalk.until && b.stalk.o.alive && !b.stalk.o.alert ? b.stalk.o : null;
      const foe = stalked ?? (next && left.filter((o) => o.fight === next).sort((a, c) => near(u, a.x, a.y) - near(u, c.x, c.y))[0]);
      const arm = sim.arms.find((a) => !a.taken && near(u, a.x, a.y) < 18 && reachable(sim, a.x, a.y));
      // a thing it set out for it fetches (the way there may lead round a house), but not for ever
      if (!b.fetch || b.fetch.it.taken || sim.time > b.fetch.until) {
        const it = sim.items.find((x) => !x.taken && !b.fetched?.has(x) && GEAR[x.kind].wants(u) && near(u, x.x, x.y) < 14 && reachable(sim, x.x, x.y));
        b.fetch = it ? { it, until: sim.time + 25 } : null;
        if (it) (b.fetched ??= new Set()).add(it);
      }
      const gear = b.fetch?.it;
      const plain = arm ? [arm.x, arm.y] : gear ? [gear.x, gear.y] : foe ? [foe.x, foe.y] : next ? [(next.zone[0] + next.zone[2]) / 2, (next.zone[1] + next.zone[3]) / 2] : sim.game.exit?.slice(0, 2) ?? [u.x, u.y];
      const goal = wayTo(sim, plain).at; // through what must be opened first
      if (!b.move || near({ x: b.move.goal[0], y: b.move.goal[1] }, ...goal) > 3) goTo(sim, u, b, goal);
      Object.assign(b, { target: null, fire: false, spot: null });
    }
  }
  const it = waitForLight(sim, u, outOfRings(sim, u, act(sim, u, b)));
  it.auto = true;
  gadgetFor(sim, u, b, it);
  // the radio: for a boss or a tank, kept off our own feet
  if (u.strikes > 0 && b.target && (b.target.def.boss || armoured(b.target)) && near(u, b.target.x, b.target.y) > 10) it.strike = [b.target.x, b.target.y];
  const unaware = sim.foesOf(u).filter((o) => !o.alert && near(u, o.x, o.y) < 28);
  const alerted = sim.foesOf(u).some((o) => o.alert && near(u, o.x, o.y) < SEE);
  it.down = unaware.length > 0 && !alerted && !b.target; // creep up on those who do not know we are here
  // a big gun's laser is on us: stay down until it has fired
  if (sim.foesOf(u).some((o) => (o.def.vehicle || o.def.lock) && o.brain.target === u && o.brain.lockedAt != null && o.cool <= 0)) it.fire = false;
  const heavy = b.target && armoured(b.target) ? u.guns.findIndex((g) => g.w.pierce && g.mag + g.spare > 0) : -1;
  // otherwise the gun with the most hurt per second that reaches, and has rounds
  const d = b.target ? near(u, b.target.x, b.target.y) : 15;
  const power = (g) => (g.w.splash || g.mag + g.spare <= 0 || g.w.range < d ? -1 : g.w.damage * g.w.rate * (g.w.pellets ?? 1) * Math.min(1, 12 / Math.max(1, (g.w.spread[0] + g.w.spread[1]) * d * 0.15)));
  const best = u.guns.reduce((k, g, i) => (power(g) > power(u.guns[k]) ? i : k), 0);
  // a tank about: the launcher in hand and loaded before it shows itself
  const launcher = u.guns.findIndex((g) => g.w.pierce && g.mag + g.spare > 0);
  const armourNear = sim.foesOf(u).some((o) => armoured(o) && o.alert && near(u, o.x, o.y) < 30);
  const heldBack = armourNear && launcher >= 0 && !(b.target && !armoured(b.target) && near(u, b.target.x, b.target.y) < 12);
  if (u.guns[u.gun]?.mag === 0 && u.guns[u.gun].spare > 0) it.reload = true;
  const want = heldBack ? launcher : heavy >= 0 ? heavy : power(u.guns[best]) > power(u.guns[u.gun]) * 1.4 ? best : u.gun; // no dithering between two guns
  if (want !== u.gun) it.swap = want;
  return it;
}
