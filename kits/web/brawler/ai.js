// How a computer fighter fights (kits/web/brawler). Returns the same intent the player's hands give:
// {sx, sy, run, crouch, jump, guard, dash, move}. Pure; random numbers come from the sim's seed.
//
// skill (0..1) sets how fast it reacts, how often it guards, punishes and cancels into specials;
// aggro (0..1) how much it presses forward. One enemy at a time closes in on the player (the "attack token"; a boss
// always has it); the rest stand off and wait their turn, so a fight is blow by blow with one man, then the next. There
// is a breath between turns, and none swings at a hero still blinking from getting up. Fists and feet are the fight:
// a rush is a rare thing, called out first, and a guard stops it dead and leaves its man open (grapple.js).
import { PICK, seek } from "./arms.js";
import { FOE_STEP, METER_MAX, STEP_IN, travelOf, wrap } from "./rules.js";
import { contactOf } from "./sim.js";
import { EX, canRush } from "./combo.js";
import { heroWay } from "./chapter.js";
import { covers } from "./umbrella.js";
import { isLunge, throwable } from "./grapple.js";

const TOKENS = 1;
const CIRCLE = 3.4; // metres the waiting enemies keep
export const RUSH_WARN = 32; // frames a foe stands announcing a rush before it goes
const RUSH_PACK = 1080; // frames between any two rushes at the hero
const RUSH_SELF = 1800; // frames between one foe's rushes; a boss, alone in his fight, half as long
const RUSH_FIRST = 480; // frames a foe fights with fists before its first
const ALERT = 90; // frames a fighter stays on its guard after being hit
const THINK = 9; // frames between plans
const SHOT_GAP = 300; // frames between one fighter's fireballs
const KNOCK_GAP = 420; // frames between two knockdown moves from the whole pack at the hero, and before the first one
const SEEN = { least: 0.7, skill: 0.3 }; // chance to guard a fireball or a rush, whatever else he is good for
const TURN_GAP = 55; // frames after one foe's move ends before another foe may start one at the hero (less with aggro)

/** How far ahead a move reaches (metres, the fighter's size), from where its fist or foot really goes. */
export function reachOf(f, key) {
  f.memory.reach ??= {};
  if (f.memory.reach[key] != null) return f.memory.reach[key];
  const move = f.moves[key];
  const row = f.char.clips[move.clip];
  const r = move.projectile ? move.projectile.range * 0.8 : row?.hits?.length ? contactOf(row).reach * f.scale + (move.tip ? move.tip - 1 : 0) + travelOf(move) + (move.kind === "normal" ? (STEP_IN[move.tier] ?? 0) * (f.team === "player" ? 0.75 : FOE_STEP) + 0.1 : 0.3) : 0.9;
  f.memory.reach[key] = r;
  return r;
}

const startupOf = (f, key) => f.char.clips[f.moves[key].clip]?.hits?.[0]?.window?.[0] ?? 0.2;

const OFF_FEET = new Set(["ko", "knockdown", "launched", "getup", "held"]);

function engaged(sim, f) {
  if (f.team === "player") return true;
  const p = sim.player;
  const ranked = sim.fighters
    .filter((o) => o.team === "enemy" && !OFF_FEET.has(o.state) && !o.memory.asleep)
    .sort((a, b) => !!b.def.boss - !!a.def.boss || Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y) || a.id - b.id);
  return ranked.indexOf(f) < TOKENS;
}

/** The moves it could start now, that reach the foe at distance d. */
function choices(sim, f, d, filter) {
  return Object.keys(f.moves).filter((k) => {
    const m = f.moves[k];
    if (m.kind === "follow" || /^j\./.test(m.input ?? "")) return false;
    if (m.kind === "super" && f.meter < (m.meter ?? 100)) return false;
    if (!rested(sim, f, k)) return false;
    if (filter && !filter(m, k)) return false;
    if (!sim.canStart(f, m, k)) return false;
    return d <= reachOf(f, k) + 0.1;
  });
}

/**
 * A computer fighter does not throw the same special again and again: each special rests a while after use, and a
 * charge move ([4]6P) needs the time a person would spend holding back for it.
 */
const REST = { special: 150, super: 60, throw: 90, normal: 0 };
function rested(sim, f, k) {
  const m = f.moves[k];
  if (f.team === "enemy" && isRush(m) && !rushReady(sim, f)) return false;
  const used = f.memory.usedAt?.[k] ?? -1e9;
  let rest = f.team === "player" ? (m.kind === "special" ? 40 : 0) : REST[m.kind] ?? 0;
  if (/^\[[46]\]/.test(m.input ?? "")) rest = Math.max(rest, 240);
  if (m.kind === "throw" && /\d/.test(m.input ?? "") && f.team !== "player") rest = Math.max(rest, 360); // a command grab is a rare threat
  return sim.frame - used >= rest;
}

/** Note what it starts, for rested(). */
export function started(f, key, frame) {
  f.memory.usedAt ??= {};
  f.memory.usedAt[key] = frame;
}

function pick(sim, f, keys, weight) {
  if (!keys.length) return null;
  const w = keys.map((k) => Math.max(0.01, weight(f.moves[k], k)));
  let r = sim.rand() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < keys.length; i++) if ((r -= w[i]) <= 0) return keys[i];
  return keys.at(-1);
}

/** A rush: a special that carries the body a long way (a barge, a slide, a flying kick). */
export const isRush = isLunge;
const STANDING = new Set(["idle", "walk", "run", "crouch", "block"]);

/** May foe f rush now? Not within RUSH_PACK of any rush at the hero, nor RUSH_SELF of its own last one. */
function rushReady(sim, f) {
  const k = f.def.boss ? 0.5 : 1;
  f.memory.rushAt ??= sim.frame - RUSH_SELF * k + RUSH_FIRST;
  return sim.frame - (sim.rushAt ?? -1e9) >= RUSH_PACK * k && sim.frame - f.memory.rushAt >= RUSH_SELF * k;
}

/** The intent for fighter f this step. */
export function decide(sim, f) {
  if (f.team === "player" && sim.level && sim.phase === "explore") return heroWay(sim, f); // walk on to the next fight
  const b = f.memory;
  if (b.asleep || f.state === "held") return {}; // at its post (chapter.js): it stands until its group comes for the hero
  // a rush is announced: the foe stops, shouts and marks the floor (event "warn"), and goes RUSH_WARN frames later
  // unless it is knocked out of standing first
  if (b.warn) {
    if (!STANDING.has(f.state)) b.warn = null;
    else if (sim.frame >= b.warn.until) {
      const key = b.warn.key;
      b.warn = null;
      sim.turnTaken = f;
      return sim.canStart(f, f.moves[key], key) ? { move: key } : {};
    } else return { guard: false };
  }
  const it = think(sim, f);
  sim.lastKnock ??= sim.frame; // the pack opens with blows, not a charge that floors the hero at once
  const floors = it.move && f.team === "enemy" && f.moves[it.move]?.on_hit === "knockdown" && sim.targetOf(f) === sim.player;
  if (floors && sim.frame - (sim.lastKnock ?? -1e9) < KNOCK_GAP) delete it.move; // the pack floors the hero now and then
  if (it.move && f.team === "enemy" && f.state !== "attack" && !myTurn(sim, f)) {
    delete it.move;
    it.guard = it.guard ?? false;
  }
  if (it.move && f.team === "enemy" && f.state !== "attack") {
    sim.turnTaken = f;
    if (floors) sim.lastKnock = sim.frame;
  }
  if (it.move && f.team === "enemy" && isRush(f.moves[it.move])) {
    if (f.state === "attack" || !rushReady(sim, f)) delete it.move;
    else {
      const o = sim.targetOf(f);
      b.warn = { key: it.move, until: sim.frame + RUSH_WARN };
      sim.rushAt = b.rushAt = sim.frame;
      sim.events.push({ type: "warn", f, key: it.move, move: f.moves[it.move], dir: o ? Math.atan2(o.y - f.y, o.x - f.x) : f.yaw, frame: sim.frame });
      return { guard: false };
    }
  }
  if (it.move) it.ex = spendsEx(f, f.moves[it.move]);
  return it;
}

/** A computer fighter throws the EX version only with the meter nearly full, where it would go to waste: spent
 *  sooner, half bars starve the supers (the gate's bot fell from 16/16 wins to 13/16). */
function spendsEx(f, m) {
  return !!m?.ex && f.meter >= METER_MAX - EX.cost;
}

/** The bot hero and fighters marked ai.rush cancel a landed blow into a rush and follow with a heavier one. */
const rushes = (f) => f.team === "player" || !!f.def.ai?.rush;

/** May foe f start a move at the hero now? Not while another foe is in one, nor soon after, nor at a hero just up. */
function myTurn(sim, f) {
  const p = sim.player;
  if (sim.targetOf(f) !== p) return true;
  if (p.invuln > 0 || p.state === "getup") return false;
  const busy = sim.fighters.find((o) => o !== f && o.team === "enemy" && (o.state === "attack" || o.memory.warn));
  if (busy) {
    sim.turnEnds = sim.frame;
    return false;
  }
  const gap = TURN_GAP * (1.4 - (f.def.ai?.aggro ?? 0.6));
  return sim.turnTaken === f || sim.frame - (sim.turnEnds ?? -1e9) >= gap;
}

function think(sim, f) {
  const ai = f.def.ai ?? { skill: 0.9, aggro: 0.7 };
  const skill = f.team === "player" ? (sim.opts.skill ?? 0.9) : ai.skill ?? 0.5;
  const aggro = f.team === "player" ? 0.8 : ai.aggro ?? 0.6;
  const b = f.memory;
  const o = sim.targetOf(f);
  if (!o) return {};
  const dx = o.x - f.x;
  const dy = o.y - f.y;
  const d = Math.hypot(dx, dy);
  const toward = Math.atan2(dy, dx);
  const it = { sx: 0, sy: 0 };

  // ---- something to swing lies near: go and get it ----
  const lying = f.team === "enemy" && STANDING.has(f.state) ? seek(sim, f) : null;
  if (lying) {
    const away = Math.atan2(lying.y - f.y, lying.x - f.x);
    if (Math.hypot(lying.x - f.x, lying.y - f.y) < PICK.reach * 0.6) return { ...it, take: lying };
    return { ...it, sx: Math.cos(away), sy: Math.sin(away), run: true };
  }

  // ---- a man left open by the rush he was stopped in, close enough to take hold of: throw him ----
  if (f.team === "player" && (STANDING.has(f.state) || f.state === "blockstun")) {
    const grip = throwable(sim, f);
    if (grip?.open) return f.state === "blockstun" ? { ...it, guard: true } : { ...it, move: grip.key };
  }

  // ---- out of a rush: the heavier blow it was for ----
  if (f.state === "dash" && f.rush) {
    const keys = choices(sim, f, Math.max(0, d - 0.6), (m) => m.kind === "normal" && m.tier !== "light");
    return keys.length ? { ...it, move: pick(sim, f, keys, (m) => m.damage) } : it;
  }
  // ---- in a move: cancel a blow that landed into something bigger ----
  if (f.state === "attack") {
    if (f.connected && rushes(f) && canRush(f) && !b.cancelTried && sim.rand() < skill * 0.3) {
      b.cancelTried = true;
      return { ...it, dash: 6 };
    }
    if ((f.connected || f.blocked) && !b.cancelTried) {
      b.cancelTried = true;
      if (sim.rand() < skill * (f.connected ? 1 : 0.4)) {
        const keys = choices(sim, f, d, (m) => m.kind === "special" || m.kind === "super" || (m.kind === "normal" && m.tier !== "light"));
        it.move = pick(sim, f, keys, (m, k) => (m.kind === "super" ? (f.meter >= METER_MAX ? 12 : 4) : m.kind === "special" ? 2 + unused(sim, f, k) : 1));
      }
    }
    return it;
  }
  b.cancelTried = false;

  // ---- react to what the foe does (after a reaction delay set by skill) ----
  // one just hit is on its guard for a while: it sees the next blow coming at once and most often blocks it, so a
  // string of jabs does not hold a foe forever
  const alert = skill > 0 && sim.frame - (b.hitAt ?? -1e9) < ALERT;
  const late = alert ? 1 : Math.round(14 - skill * 11);
  // any foe close and swinging, not only the one it faces
  const swinger = sim.foes(f).find((x) => x.state === "attack" && !x.move.projectile && x.mt >= late && Math.hypot(x.x - f.x, x.y - f.y) < reachOf(x, x.moveKey) + 0.6);
  const threat = !!swinger;
  const shot = sim.projectiles.find((p) => p.owner.team !== f.team && Math.hypot(p.x - f.x, p.y - f.y) < 5 &&
    Math.cos(Math.atan2(f.y - p.y, f.x - p.x) - Math.atan2(p.vy, p.vx)) > 0.7);
  if (o.state === "jump" && o.vz < 1.5 && d < 2.6 && !b.antiAir) {
    b.antiAir = true;
    if (sim.rand() < skill) {
      const keys = choices(sim, f, d, (m) => m.on_hit === "launch" || !!m.invuln);
      if (keys.length) return { ...it, move: pick(sim, f, keys, () => 1) };
    }
  }
  if (o.state !== "jump") b.antiAir = false;
  // a ball or a rush takes its time to arrive: anyone who can fight at all mostly sees it coming
  const seen = shot || (swinger && isRush(swinger.move)) ? SEEN.least + SEEN.skill * skill : 0;
  if ((threat || shot) && !b.guardRoll) {
    const chance = alert ? Math.min(0.95, skill * 0.9 + 0.45 * Math.min(1, skill * 2.5)) : skill * 0.9;
    b.guardRoll = { guard: sim.rand() < (skill > 0 ? Math.max(chance, seen) : 0), jump: !!shot && sim.rand() < skill * 0.12 };
  }
  if (!threat && !shot) b.guardRoll = null;
  if (b.guardRoll) {
    if (b.guardRoll.jump && sim.canStart(f, { kind: "x" }, "") && f.state !== "jump") {
      const a = Math.atan2(o.y - f.y, o.x - f.x);
      return { ...it, sx: Math.cos(a), sy: Math.sin(a), jump: true };
    }
    if (b.guardRoll.guard) {
      const m = threat ? swinger.move : shot?.move;
      return { ...it, guard: true, crouch: m?.guard === "low" || (m?.guard !== "overhead" && f.crouch && sim.rand() < 0.5) };
    }
  }

  // ---- punish a whiff or a blocked heavy ----
  if (o.state === "attack" && !o.connected && o.row && o.t > (o.row.hits.at(-1).window[1] + 0.05) && !b.punished) {
    b.punished = true;
    if (sim.rand() < skill) {
      const keys = choices(sim, f, d, (m) => m.kind !== "throw" && !m.projectile);
      const k = pick(sim, f, keys, (m) => (m.kind === "super" ? 3 : m.damage / 40));
      if (k) return { ...it, move: k };
    }
  }
  if (o.state !== "attack") b.punished = false;

  // ---- a foe on the floor or getting up cannot be hit: stand just off it, ready, instead of swinging at air ----
  if (o.state === "knockdown" || o.state === "getup" || o.state === "ko") {
    b.plan = { range: 1.3 };
    b.next = sim.frame + 4;
  }

  // ---- plan: every few frames, choose where to be and what to throw ----
  if (!b.next || sim.frame >= b.next) {
    b.next = sim.frame + THINK + Math.floor(sim.rand() * 6);
    b.plan = plan(sim, f, o, d, skill, aggro);
  }
  const p = (b.plan ??= { range: 1.3 });
  if (p.move && rested(sim, f, p.move) && sim.canStart(f, f.moves[p.move], p.move) && d <= reachOf(f, p.move) + 0.1) {
    b.plan = { ...p, move: null };
    it.move = p.move;
    return it;
  }
  // where to stand
  let want = p.range;
  if (!engaged(sim, f)) want = Math.max(want, CIRCLE);
  const side = (f.id % 2 ? 1 : -1) * (p.strafe ? 1 : 0);
  if (d > want + 0.25) {
    const a = toward + side * 0.5;
    it.sx = Math.cos(a);
    it.sy = Math.sin(a);
    it.run = d > want + 3.5 && f.team !== "player" ? true : d > want + 4.5;
  } else if (d < want - 0.6) {
    it.sx = -Math.cos(toward);
    it.sy = -Math.sin(toward);
  } else if (p.strafe) {
    const a = toward + side * Math.PI / 2;
    it.sx = Math.cos(a) * 0.6;
    it.sy = Math.sin(a) * 0.6;
  }
  if (p.dash && d > 3 && d < 6 && !b.dashed) {
    b.dashed = true;
    it.dash = 6;
  }
  if (p.jumpIn && d < 3.6 && d > 2.2) {
    b.plan = { ...p, jumpIn: false, move: "jump_kick" in f.moves ? null : p.move };
    it.jump = true;
    b.airKick = true;
  }
  if (f.state === "jump" && b.airKick && f.vz < 1.5 && d < 2.0) {
    const air = Object.keys(f.moves).find((k) => /^j\./.test(f.moves[k].input ?? ""));
    if (air && sim.canStart(f, f.moves[air], air)) {
      b.airKick = false;
      it.move = air;
    }
  }
  if (f.state !== "jump") b.airKick = b.airKick && p.jumpIn === false ? false : b.airKick;
  it.guard = !!p.turtle && d < 2.4;
  it.crouch = !!p.low && d < 2.2;
  return it;
}

/** How much this move has been left unused by the player-bot (it tries every special in a run). */
function unused(sim, f, k) {
  return f === sim.player && !sim.stats.used[k] ? 3 : 0;
}

function plan(sim, f, o, d, skill, aggro) {
  const near = choices(sim, f, d, null);
  const all = Object.keys(f.moves).filter((k) => !["follow"].includes(f.moves[k].kind) && !/^j\./.test(f.moves[k].input ?? ""));
  const usable = all.filter((k) => f.moves[k].kind !== "super" || f.meter >= (f.moves[k].meter ?? 100));
  const roll = sim.rand();
  // a fireball at range
  // a fireball at range, now and then (one out at a time), then walk in behind it
  const ready = sim.frame - (f.memory.shotAt ?? -999) > SHOT_GAP && !sim.projectiles.some((p) => p.owner === f);
  const shots = ready ? usable.filter((k) => f.moves[k].projectile) : [];
  if (shots.length && d > 4.5 && roll < 0.25 + skill * 0.2) {
    f.memory.shotAt = sim.frame;
    return { move: shots[0], range: Math.min(d, 2.2) };
  }
  // up close a careful fighter often waits behind its guard for the foe to commit
  if (d < 1.8 && sim.rand() < skill * 0.35) return { range: d, turtle: true, low: sim.rand() < 0.4 };
  if (roll > aggro + 0.15 && f.team !== "player") return { range: 2.6 + sim.rand() * 1.2, strafe: true, turtle: sim.rand() < skill * 0.6 };
  // otherwise walk in and pick a blow worth its start-up
  const weight = (m, k) => {
    let w = m.damage / 50;
    if (m.kind === "special") w *= (isRush(m) ? 0.4 : 0.8) + unused(sim, f, k); // fists and feet first
    if (m.invuln) w *= o.state === "jump" || o.state === "attack" ? 2 : 0.15; // a reversal, not a poke
    if (m.kind === "super") w *= f.meter >= METER_MAX ? 10 : 2; // three bars banked: spend them
    if (m.kind === "throw") w *= o.state === "block" || o.guarding ? 3 : 0.5;
    if (covers(o, f)) w *= m.kind === "throw" ? 8 : m.kind === "super" ? 1 : 0.5; // an open iron umbrella: throw him
    if (m.guard === "low" && o.guarding && !o.crouch) w *= 2.2;
    if (m.guard === "overhead" && o.crouch) w *= 2.2;
    w *= 1 / (0.4 + startupOf(f, k));
    return w;
  };
  const pool = (near.length ? near : usable.filter((k) => rested(sim, f, k))).filter((k) => !f.moves[k].projectile && (f.moves[k].kind !== "throw" || d < 1.4));
  const key = pick(sim, f, pool, weight);
  if (!key) return { range: 1.2 };
  const r = reachOf(f, key);
  const jumpIn = !near.length && d > 2.4 && sim.rand() < 0.03 * aggro && Object.values(f.moves).some((m) => /^j\./.test(m.input ?? ""));
  return { move: key, range: Math.max(0.7, r - 0.35), dash: d > 4 && sim.rand() < aggro * 0.06, jumpIn, low: f.moves[key].input?.startsWith("2") };
}

/** The boon the computer would take: health when hurt, else the first offered. */
export function chooseBoon(sim) {
  const p = sim.player;
  const heal = sim.choices.find((b) => b.heal);
  if (heal && p.hp < p.hpMax * 0.55) return heal.id;
  return (sim.choices.find((b) => !b.heal) ?? sim.choices[0]).id;
}

export const _test = { engaged, choices, wrap, plan };
