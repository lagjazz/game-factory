// A top-down squad shooter without pictures: fixed 60 Hz, deterministic, runs in Node for tests and in the browser.
// Every soldier (the player too) is moved by the same intent: {mx, my, ax, ay, fire, crouch, grenade, reload, roll, order}.
// Do not edit: change game.json instead.
import { seeded } from "../core/sim.js";
import { LOW, apart, blockedAt, crossAt, pushOut, segDistance, THICK, walkable } from "./map.js";
import { think } from "./ai.js";
import { callHelp, hearBlast, hearCalls, spot } from "./sense.js";
import { castUnit, kindsStep } from "./kinds.js";
import { done, holdLeft, worksOf, worksStep } from "./gates.js";
import { artsStep, softened } from "./arts.js";
import { climb, gadgetsStep, leave, ridesOf, useGadget } from "./gadgets.js";
import { burnStep, callStrike, drumHit, hurtDrum, pendingStep, scatter, takeGear } from "./gear.js";

export const STEP = 1 / 60;
export const R = 0.42; // a soldier's radius
export const TALL = { stand: 1.75, crouch: 1.1, peek: 1.6 };
export const MUZZLE = { stand: 1.4, crouch: 0.8, peek: 1.3 };
export const TORSO = { stand: 1.25, crouch: 0.7, peek: 1.2 };
const GRAVITY = 18;
const RISE = 0.16; // seconds to come up out of cover before the first shot
const PLATE = 260; // damage a riot shield takes before it breaks
const PEEK_HOLD = 0.4; // stay up this long after the trigger is let go
const COVER_LUCK = 0.45; // share of bullets the cover still takes while one peeks over it
const ROLL = { time: 0.42, speed: 8.5, cool: 0.9 };
const REGEN = { wait: 4, rate: 14 }; // our side heals after this many quiet seconds
const THROW = { most: 17, least: 2, cool: 1.0 };
const FLINCH = 0.22; // seconds a hit soldier staggers
const WHIZ = 1.4; // a bullet passing this close is heard going by
const CROUCH_SPEED = 0.45;
const WALK_SPEED = 0.45; // a patrol's unhurried pace
const SPRINT_SPEED = 1.75; // held sprint: away from a grenade, across open ground; no shooting meanwhile
export const FUSE = 2.1;

export const isVehicle = (u) => Boolean(u.def.vehicle);
/** One name out of {name: weight}, or undefined. */
const drawn = (sim, pool) => {
  const list = Object.entries(pool ?? {});
  let r = sim.fate() * list.reduce((s, [, w]) => s + w, 0);
  return (list.find(([, w]) => (r -= w) <= 0) ?? list.at(-1))?.[0];
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Shooter {
  constructor(game, seed = 1) {
    this.game = game;
    this.rnd = seeded(seed);
    this.fate = seeded(seed * 31 + 991); // who comes and what lies about: a stream of its own, so a game without them plays as ever
    this.pending = []; // what is set to go off: {at, t, r, damage, by, what} (gear.js)
    Object.assign(this, worksOf(game, R)); // solids, nav, reach, spots (not the far side of a wall round a closed block), works
    this.domes = []; // shields that stand on the ground: {x, y, r, until} (gadgets.js)
    this.rings = []; // where a boss's blow is about to land: {x, y, r, at, t}
    this.units = [];
    this.bullets = [];
    this.grenades = [];
    this.calls = []; // shouts on their way to friends
    this.drops = []; // magazines the dead leave behind
    this.time = 0;
    this.result = null;
    this.order = null; // where the squad was sent; null = follow the player
    this.stats = { kills: 0, shots: 0, hits: 0, hurt: 0, grenades: 0, damage: {}, intel: false };
    this.nextId = 1;
    this.events = [];
    this.player = this.spawn(game.player.unit ?? "player", "us", game.player.at);
    for (const a of game.allies ?? []) this.spawn(a.unit ?? "ally", "us", a.at);
    this.supplies = (game.supplies ?? []).map(([x, y]) => ({ x, y, taken: false }));
    this.arms = (game.pickups ?? []).map(({ at: [x, y], weapon }) => ({ x, y, weapon: drawn(this, game.arsenal?.[weapon]) ?? weapon, taken: false })); // guns found on the way
    this.intel = game.intel ? { x: game.intel[0], y: game.intel[1], taken: false } : null; // the case of papers off the way (operation mode)
    this.fights = (game.fights ?? []).map((f, i) => ({ ...f, i, state: f.trigger ? "held" : "waiting", since: 0, later: (f.later ?? []).map((l) => ({ ...l, done: false })) }));
    for (const f of this.fights) if (!f.trigger) for (const g of f.groups ?? []) this.spawnGroup(g, f, g.at);
    this.rides = ridesOf(this); // heavy guns and machines to climb into
    Object.assign(this, scatter(this)); // items, drums
  }

  unitDef(name) {
    const def = this.game.units[name];
    if (!def) throw new Error(`no unit ${name}`);
    return def;
  }

  /** The gun in the hands (or the vehicle's second gun). */
  weaponOf(u, which = "weapon") {
    return which === "weapon2" ? this.game.weapons[u.def.weapon2] : u.guns[u.gun]?.w;
  }

  /** Rounds in the magazine of the gun in the hands. */
  ammo(u) {
    return u.guns[u.gun]?.mag ?? 0;
  }

  spawn(name, side, [x, y], fight = null) {
    const def = this.unitDef(name);
    const r = def.radius ?? R;
    const [px, py] = def.fly ? [x, y] : pushOut(this.solids, x, y, r);
    const guns = (def.weapons ?? [def.weapon]).filter(Boolean).map((name) => {
      const w = this.game.weapons[name];
      return { name, w, mag: w.mag ?? 0, spare: w.ammo ?? Infinity };
    });
    const u = {
      id: this.nextId++, name, def, side, x: px, y: py, r, yaw: side === "us" ? 0 : Math.PI, aimYaw: side === "us" ? 0 : Math.PI,
      hp: def.hp, alive: true, crouching: false, manual: false, cover: null, up: 0, peek: 0, moving: false, vx: 0, vy: 0,
      guns, gun: 0, reload: 0, cool: 0, cool2: 0, bloom: 0, grenades: def.grenades ?? 0, throwCool: 0, roll: 0, rollCool: 0, rx: 0, ry: 0,
      hurtAt: -99, fight, alert: side === "us", aware: side === "us" ? 1 : 0, alertAt: -99, flinch: 0, fallYaw: 0, brain: {}, intent: {}, stride: 0, firedAt: -99, aimAt: null,
    };
    this.units.push(u);
    return u;
  }

  spawnGroup(g, fight, at) {
    const n = g.count ?? 1;
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.rnd();
      let d = n > 1 ? (g.spread ?? 2.5) * (0.5 + this.rnd() * 0.5) : 0;
      // never past a wall from the group's spot: closer in until one could walk there
      while (d > 0 && !walkable(this.solids, at[0], at[1], at[0] + Math.cos(a) * d, at[1] + Math.sin(a) * d, R)) d = d > 0.5 ? d - 0.5 : 0;
      const u = this.spawn(castUnit(this, g.unit, fight, Boolean(g.room)), "them", [at[0] + Math.cos(a) * d, at[1] + Math.sin(a) * d], fight);
      u.home = [u.x, u.y];
      u.patrol = g.patrol ? [[u.x, u.y], ...g.patrol.map(([x, y]) => [x + (u.x - at[0]), y + (u.y - at[1])])] : null;
      // a guard looks the way it was told, or towards where trouble comes from
      const start = this.game.player.at;
      u.face = g.face !== undefined ? (g.face * Math.PI) / 180 : Math.atan2(start[1] - u.y, start[0] - u.x);
      u.yaw = u.aimYaw = u.face;
      out.push(u);
    }
    return out;
  }

  get alive() {
    return this.units.filter((u) => u.alive);
  }

  foesOf(u) {
    return this.units.filter((o) => o.alive && o.side !== u.side);
  }

  /** How the soldier stands right now: up to shoot, down in cover, or simply standing. */
  stance(u) {
    if (isVehicle(u)) return "stand";
    if (!u.crouching) return "stand";
    return u.up > 0 ? "peek" : "crouch";
  }

  /** How tall u stands now, and where a shot at it is aimed. */
  tall(u) {
    return u.def.fly ? u.def.fly + 0.7 : u.def.height ?? TALL[this.stance(u)];
  }

  chest(u) {
    return u.def.fly ?? (u.def.height ? u.def.height * 0.55 : TORSO[this.stance(u)]);
  }

  /** Does a riot shield still stand before u? Enough bullets break it. */
  shielded(u) {
    return Boolean(u.def.shield) && (u.plate ?? 1) > 0;
  }

  /** How high u's gun is. */
  gunHeight(u) {
    return u.def.fly ?? u.def.muzzle ?? MUZZLE[this.stance(u)];
  }

  /** Can a soldier at a see b? Low cover hides only those crouching behind it. */
  sees(a, b) {
    const hit = blockedAt(this.solids, a.x, a.y, this.gunHeight(a) + 0.3, b.x, b.y, this.tall(b) - 0.1);
    return !hit;
  }

  /** Would a shot from u's gun reach o's chest, nothing solid in the way? (Crouched in cover u fires over it.) */
  canHit(u, o) {
    const st = this.stance(u);
    const inCover = st !== "stand" && u.cover;
    const z = st === "crouch" && u.cover ? MUZZLE.peek : this.gunHeight(u);
    return !blockedAt(this.solids, u.x, u.y, z, o.x, o.y, this.chest(o), inCover ? u.cover : null);
  }

  /** Where a laser from u's gun ends: [x, y, z] and what it touches. */
  laser(u) {
    const w = this.weaponOf(u);
    const len = w?.range ?? 25;
    const z = this.gunHeight(u);
    const [qx, qy] = [u.x + Math.cos(u.aimYaw) * len, u.y + Math.sin(u.aimYaw) * len];
    const sx = u.x + Math.cos(u.aimYaw) * (u.r + 0.25);
    const sy = u.y + Math.sin(u.aimYaw) * (u.r + 0.25);
    let t = 1;
    let on = null;
    const wall = blockedAt(this.solids, sx, sy, z, qx, qy, z, u.cover && this.stance(u) === "peek" ? u.cover : null);
    if (wall) t = wall.t;
    for (const o of this.units) {
      if (!o.alive || o === u) continue;
      const hit = segDistance(sx, sy, sx + (qx - sx) * t, sy + (qy - sy) * t, o.x, o.y);
      if (hit.d < o.r && this.tall(o) > z - 0.2 && hit.t * t < t) [t, on] = [hit.t * t, o];
    }
    return { from: [sx, sy, z], to: [sx + (qx - sx) * t, sy + (qy - sy) * t, z], on };
  }

  step(intent = {}) {
    const out = (this.events = []);
    if (this.result) return out;
    this.time += STEP;
    for (const u of this.units) {
      if (!u.alive) continue;
      u.intent = u === this.player ? intent : u.stun > 0 || u.dived ? {} : think(this, u);
      if (u.rooted > this.time) u.intent = { ...u.intent, mx: 0, my: 0 };
      this.act(u, u.intent);
    }
    kindsStep(this, STEP);
    artsStep(this, STEP);
    gadgetsStep(this, STEP);
    worksStep(this, STEP);
    this.freeTrapped();
    burnStep(this, STEP);
    pendingStep(this, STEP);
    hearCalls(this);
    callHelp(this);
    this.separate();
    this.moveBullets();
    this.moveGrenades();
    this.runFights();
    this.pickUp();
    this.units = this.units.filter((u) => u.alive || this.time - u.diedAt < 8); // the dead lie a while
    if (!this.player.alive) this.end("lose");
    else if (this.fights.every((f) => f.state === "clear") && this.atExit()) this.end("win");
    return out;
  }

  /** Walking over a supply crate fills grenades and every gun's spare rounds; over a fallen foe, a magazine. */
  pickUp() {
    const p = this.player;
    takeGear(this);
    for (const a of this.arms) {
      if (a.taken || !p.alive || Math.hypot(p.x - a.x, p.y - a.y) > 1.3) continue;
      a.taken = true;
      const w = this.game.weapons[a.weapon];
      let i = p.guns.findIndex((g) => g.name === a.weapon);
      if (i < 0) {
        p.guns.push({ name: a.weapon, w, mag: w.mag ?? 0, spare: w.ammo ?? Infinity });
        i = p.guns.length - 1;
      } else [p.guns[i].mag, p.guns[i].spare] = [w.mag ?? 0, w.ammo ?? Infinity]; // the same gun again: full
      this.swap(p, i);
      this.events.push({ type: "arm", at: [a.x, a.y], weapon: a.weapon, slot: i + 1 });
    }
    const i = this.intel;
    if (i && !i.taken && p.alive && Math.hypot(p.x - i.x, p.y - i.y) < 1.3) {
      i.taken = true;
      this.stats.intel = true;
      this.events.push({ type: "intel", at: [i.x, i.y] });
    }
    for (const d of this.drops) {
      if (d.taken || Math.hypot(p.x - d.x, p.y - d.y) > 1.2) continue;
      const g = p.guns.find((x) => x.w.ammo !== undefined && !x.w.splash && x.spare < x.w.ammo);
      if (!g) continue;
      d.taken = true;
      const got = Math.min(d.rounds, g.w.ammo - g.spare);
      g.spare += got;
      this.events.push({ type: "ammo", at: [d.x, d.y], rounds: got, gun: g.name, got: [`${g.w.name ?? g.name} +${got} rounds`] });
    }
    for (const c of this.supplies) {
      if (c.taken) continue;
      const u = this.units.find((o) => o.alive && o.side === "us" && !o.def.vehicle && Math.hypot(o.x - c.x, o.y - c.y) < 1.3);
      if (!u) continue;
      const p = this.player;
      const short = p.grenades < (p.def.grenades ?? 0) || p.guns.some((g) => g.w.ammo !== undefined && g.spare + g.mag < g.w.ammo + (g.w.mag ?? 0));
      if (!short) continue;
      c.taken = true;
      // what it gave, in words for the screen: "+2 grenades", "Rifle +50 rounds"
      const got = [];
      const nades = (p.def.grenades ?? 0) - p.grenades;
      if (nades > 0) got.push(`+${nades} grenade${nades > 1 ? "s" : ""}`);
      p.grenades = p.def.grenades ?? 0;
      for (const g of p.guns) {
        if (g.w.ammo === undefined) continue;
        const more = g.w.ammo + (g.w.mag ?? 0) - g.mag - g.spare;
        [g.mag, g.spare] = [g.w.mag ?? 0, g.w.ammo];
        if (more > 0) got.push(`${g.w.name ?? g.name} +${more} ${g.w.splash ? (more > 1 ? "rockets" : "rocket") : "rounds"}`);
      }
      this.events.push({ type: "supply", at: [c.x, c.y], got });
    }
  }

  atExit() {
    const exit = this.game.exit;
    return !exit || Math.hypot(this.player.x - exit[0], this.player.y - exit[1]) < (exit[2] ?? 3);
  }

  end(result) {
    this.result = result;
    this.events.push({ type: result });
  }

  act(u, it) {
    const dt = STEP;
    const def = u.def;
    for (const k of ["cool", "cool2", "throwCool", "rollCool", "reload"]) u[k] = Math.max(0, u[k] - dt);
    if (u.reloading && !u.reload) {
      const g = u.reloading;
      const take = Math.min(g.w.mag - g.mag, g.spare);
      g.mag += take;
      g.spare -= take;
      u.reloading = null;
    }
    if (it.order !== undefined && u === this.player) this.order = it.order && Math.hypot(it.order[0] - u.x, it.order[1] - u.y) > 2.5 ? [...it.order] : null;
    u.flinch = Math.max(0, u.flinch - dt);
    if (u.stim > 0) u.stim -= dt;
    if (it.strike && u === this.player && (it.auto || !climb(this, u))) callStrike(this, u, it.strike); // E: into the machine beside him, or out of it; else the radio
    if (it.gadget && u === this.player) useGadget(this, u, it.gadget);
    if (it.use && u === this.player) climb(this, u);
    // aim: the player turns at once, the computer's soldiers swing their guns round, turrets slowly
    if (it.ax !== undefined) {
      u.aimAt = [it.ax, it.ay];
      const want = Math.atan2(it.ay - u.y, it.ax - u.x);
      const most = (def.turn ?? (u === this.player ? 900 : u.alert ? 300 : 150)) * (Math.PI / 180) * dt;
      u.aimYaw += Math.max(-most, Math.min(most, wrap(want - u.aimYaw)));
    }
    // move
    let [mx, my] = [it.mx ?? 0, it.my ?? 0];
    const len = Math.hypot(mx, my);
    if (len > 1) [mx, my] = [mx / len, my / len];
    if (it.roll && !u.roll && !u.rollCool && !isVehicle(u)) {
      const [dx, dy] = len > 0.1 ? [mx / len, my / len] : [Math.cos(u.aimYaw), Math.sin(u.aimYaw)];
      Object.assign(u, { roll: ROLL.time, rollCool: ROLL.time + ROLL.cool, rx: dx, ry: dy, crouching: false, manual: false });
      this.events.push({ type: "roll", u });
    }
    // sprint: only on foot, moving, not rolling; it stands one up and lowers the gun
    u.sprinting = Boolean(it.sprint) && len > 0.1 && !u.roll && !isVehicle(u);
    if (u.sprinting) {
      [u.crouching, u.manual, u.up] = [false, false, 0];
      u.aimYaw = Math.atan2(my, mx); // the gun goes where one runs; the mouse takes it back on letting go
    }
    let speed = (u.sprinting ? SPRINT_SPEED : 1) * def.speed * (u.crouching && !u.roll ? CROUCH_SPEED : 1) * (u.cool > 0 ? 0.85 : 1) * (it.walk ? WALK_SPEED : 1) * (u.flinch > 0 ? 0.4 : 1) * (u.stim > 0 ? 1.3 : 1) * (u.angry ? 1.25 : 1);
    if (u.roll) {
      u.roll = Math.max(0, u.roll - dt);
      [mx, my, speed] = [u.rx, u.ry, ROLL.speed];
    }
    u.vx = mx * speed;
    u.vy = my * speed;
    u.moving = Math.hypot(u.vx, u.vy) > 0.3;
    if (isVehicle(u) && !def.nimble && u.moving) {
      const want = Math.atan2(my, mx);
      u.yaw += Math.max(-1.2 * dt, Math.min(1.2 * dt, wrap(want - u.yaw)));
      const ahead = Math.max(0, Math.cos(wrap(want - u.yaw)));
      [u.vx, u.vy] = [Math.cos(u.yaw) * speed * ahead, Math.sin(u.yaw) * speed * ahead];
    } else if (def.nimble) u.yaw = u.moving && !def.fly ? Math.atan2(u.vy, u.vx) : u.aimYaw;
    else if (!isVehicle(u)) u.yaw = u.moving && (u.sprinting || (!it.fire && u.alert)) ? Math.atan2(u.vy, u.vx) : u.aimYaw;
    if (def.fly) {
      const [x0, y0, x1, y1] = this.game.map.size;
      [u.x, u.y] = [Math.max(x0 + 2, Math.min(x1 - 2, u.x + u.vx * dt)), Math.max(y0 + 1, Math.min(y1 - 1, u.y + u.vy * dt))]; // over everything
    } else [u.x, u.y] = pushOut(this.solids, u.x + u.vx * dt, u.y + u.vy * dt, u.r);
    u.stride += Math.hypot(u.vx, u.vy) * dt * 1.6;
    // cover: low cover close by; standing still behind it is crouching in it
    u.cover = isVehicle(u) ? null : this.nearCover(u);
    // standing still behind low cover is crouching in it; C crouches anywhere, or stands up in cover until one moves on
    if (it.crouch) {
      if (u.crouching) [u.manual, u.hold] = [false, true];
      else [u.manual, u.hold] = [true, false];
    }
    if (u.moving) u.hold = false;
    if (it.down !== undefined) u.manual = it.down;
    const auto = (u === this.player || u.alert) && !u.hold; // a guard at ease stands tall by its wall
    const wasDown = u.crouching;
    u.crouching = !u.roll && !u.sprinting && !isVehicle(u) && (u.manual || (auto && u.cover !== null && !u.moving));
    if (!u.crouching) u.up = 0;
    // shooting from cover: come up first, stay up a moment after
    const wantsFire = it.fire && !u.roll && !u.sprinting;
    if (u.crouching && wantsFire) u.up = Math.min(u.up + dt, 1);
    else if (u.up > 0) {
      u.peek -= dt;
      if (u.peek <= 0) u.up = 0;
    }
    if (wantsFire) u.peek = PEEK_HOLD;
    const ready = (!u.crouching || u.up >= RISE || !u.cover) && (u.flinch <= 0 || u === this.player);
    if (wasDown !== u.crouching) this.events.push({ type: u.crouching ? "duck" : "rise", u });
    if (it.swap !== undefined && u.guns.length > 1) this.swap(u, it.swap);
    const w = this.weaponOf(u);
    const g = u.guns[u.gun];
    if (it.reload && g && g.mag < (w.mag ?? 0) && g.spare > 0 && !u.reload) this.startReload(u);
    if (wantsFire && ready && w) this.trigger(u, w, "cool");
    if (it.fire2 && def.weapon2 && !u.roll) this.trigger(u, this.weaponOf(u, "weapon2"), "cool2");
    u.bloom = Math.max(0, u.bloom - (w?.recover ?? 10) * dt);
    if (it.grenade && u.grenades > 0 && !u.throwCool && !u.roll) this.throwGrenade(u, it.grenade);
    if (u.side === "us" && !u.ride && this.time - u.hurtAt > REGEN.wait) u.hp = Math.min(def.hp, u.hp + REGEN.rate * dt);
  }

  nearCover(u) {
    let best = null;
    let bestD = R + THICK / 2 + 0.65; // a step from the wall still counts: you are in it
    for (const w of this.solids.walls) {
      if (!w.low || apart(w, u.x, u.y, u.x, u.y, bestD)) continue;
      const { d } = segDistance(w.ax, w.ay, w.bx, w.by, u.x, u.y);
      if (d < bestD) [best, bestD] = [w, d];
    }
    return best;
  }

  startReload(u) {
    const g = u.guns[u.gun];
    if (!g || g.spare <= 0) return this.events.push({ type: "dry", u });
    u.reload = g.w.reload;
    u.reloading = g;
    this.events.push({ type: "reload", u, weapon: g.name });
  }

  /** To gun `to` (index), or the next one when `to` is true. */
  swap(u, to) {
    const next = to === true ? (u.gun + 1) % u.guns.length : to;
    if (next === u.gun || !u.guns[next]) return;
    u.gun = next;
    u.reload = 0;
    u.reloading = null;
    u.cool = Math.max(u.cool, 0.35); // the time it takes to change guns
    this.events.push({ type: "swap", u, weapon: u.guns[next].name });
  }

  trigger(u, w, cool) {
    if ((u.reload && cool === "cool") || u[cool] > 0) return;
    const g = cool === "cool" ? u.guns[u.gun] : null;
    if (g && w.mag && g.mag <= 0) return u.reload ? null : this.startReload(u);
    u[cool] = 1 / (w.rate * (u.stim > 0 ? 1.3 : 1) * (u.angry ? 1.3 : 1));
    if (g && w.mag) g.mag -= 1;
    const stance = this.stance(u);
    const z = this.gunHeight(u);
    const spread = Math.min(w.spread[1], w.spread[0] + u.bloom) * (stance === "stand" ? (u.moving ? 1.35 : 1) : 0.7) * (Math.PI / 180);
    u.bloom += w.bloom ?? 0;
    // aim height: the chest of whoever stands at the aim point, else level
    const [ax, ay] = u.aimAt ?? [u.x + Math.cos(u.aimYaw) * 10, u.y + Math.sin(u.aimYaw) * 10];
    const target = this.units.find((o) => o.alive && o.side !== u.side && Math.hypot(o.x - ax, o.y - ay) < o.r + 0.9);
    const dist = Math.max(2, Math.hypot(ax - u.x, ay - u.y));
    const drum = !target && this.drums.some((d) => d.hp > 0 && Math.hypot(d.x - ax, d.y - ay) < 1);
    const aimZ = target ? this.chest(target) : drum ? 0.55 : Math.min(z, 1.1);
    const [sx, sy] = [u.x + Math.cos(u.aimYaw) * (u.r + 0.3), u.y + Math.sin(u.aimYaw) * (u.r + 0.3)];
    if (w.arc) this.lob(u, w, [ax, ay]);
    else for (let p = 0; p < (w.pellets ?? 1); p++) {
      const yaw = u.aimYaw + (this.rnd() - 0.5) * 2 * spread;
      this.bullets.push({ x: sx, y: sy, z, vx: Math.cos(yaw) * w.speed, vy: Math.sin(yaw) * w.speed, vz: ((aimZ - z) / dist) * w.speed, left: w.range, w, by: u, side: u.side, from: [sx, sy, z] });
    }
    u.firedAt = this.time;
    this.stats.shots += u === this.player ? 1 : 0;
    this.events.push({ type: "shot", u, weapon: g ? g.name : u.def.weapon2, at: [sx, sy, z], yaw: u.aimYaw });
    if (g && w.mag && g.mag <= 0) this.startReload(u);
  }

  /** An arc gun's charge jumps on from the one it hit to the next near him, weaker each time. */
  leap(from, b) {
    const struck = new Set([from.id]);
    let at = from;
    for (let i = 1; i < b.w.chain; i++) {
      const next = this.units.filter((o) => o.alive && o.side !== b.side && !struck.has(o.id) && Math.hypot(o.x - at.x, o.y - at.y) < 5.5 && this.sees(at, o)).sort((p, q) => Math.hypot(p.x - at.x, p.y - at.y) - Math.hypot(q.x - at.x, q.y - at.y))[0];
      if (!next) return;
      struck.add(next.id);
      this.events.push({ type: "arcs", from: [at.x, at.y, this.chest(at)], to: [next.x, next.y, this.chest(next)] });
      this.hurt(next, b.w.damage * 0.65 ** i, b.by, b.w);
      at = next;
    }
  }

  /** Rounds thrown in an arc over whatever stands between (a grenade launcher, a mortar): they burst where they strike. */
  lob(u, w, [tx, ty]) {
    const n = w.pellets ?? 1;
    for (let i = 0; i < n; i++) {
      const wide = n > 1 ? 2.6 : (w.spread[0] ?? 0) * 0.35;
      const g = this.launch(u, [tx + (this.rnd() - 0.5) * 2 * wide, ty + (this.rnd() - 0.5) * 2 * wide], w.range);
      g.z = this.gunHeight(u);
      const lands = { ...g };
      while (lands.fuse > 0 && !flyStep(this.solids, lands).length); // where it will strike, for the warning ring
      this.grenades.push({ ...g, w, pop: true, lands: [lands.x, lands.y, lands.z] });
    }
  }

  moveBullets() {
    const keep = [];
    for (const b of this.bullets) {
      const [px, py, pz] = [b.x, b.y, b.z];
      const [qx, qy, qz] = [px + b.vx * STEP, py + b.vy * STEP, pz + b.vz * STEP];
      b.left -= Math.hypot(qx - px, qy - py);
      let t = 1;
      let what = null;
      const wall = blockedAt(this.solids, px, py, pz, qx, qy, qz, null);
      if (wall) [t, what] = [wall.t, "wall"];
      if (qz < 0) {
        const tg = pz / (pz - qz);
        if (tg < t) [t, what] = [tg, "ground"];
      }
      let victim = null;
      const p = this.player;
      if (!b.whiz && b.side !== p.side && p.alive) {
        const pass = segDistance(px, py, qx, qy, p.x, p.y);
        if (pass.d < WHIZ && pass.d > p.r * 0.6 && pass.t <= t) {
          b.whiz = true;
          this.events.push({ type: "whiz", at: [px + (qx - px) * pass.t, py + (qy - py) * pass.t], d: pass.d });
        }
      }
      for (const o of this.units) {
        if (!o.alive || o.side === b.side) continue;
        const hit = segDistance(px, py, qx, qy, o.x, o.y);
        if (hit.d > o.r + 0.06 || hit.t > t) continue;
        const z = pz + (qz - pz) * hit.t;
        if (z > this.tall(o) || z < (o.def.fly ? o.def.fly - 0.9 : -0.1)) continue;
        // a riot shield: nothing goes through its front but what pierces
        if (this.shielded(o) && !b.w.pierce && !b.w.through && Math.abs(wrap(Math.atan2(-b.vy, -b.vx) - o.aimYaw)) < (o.def.shield * Math.PI) / 360) {
          [t, what] = [hit.t, "shield"];
          b.on = o; // it takes what the bullet had
          victim = null;
          continue;
        }
        if (b.w.through) {
          if (!(b.struck ??= new Set()).has(o.id)) (b.struck.add(o.id), this.events.push({ type: "impact", at: [px + (qx - px) * hit.t, py + (qy - py) * hit.t, z], what: "body", weapon: b.w, side: b.side, yaw: Math.atan2(b.vy, b.vx) }), this.hurt(o, b.w.damage * (1 - (o.def.armor ?? 0) * 0.35), b.by, b.w, Math.atan2(b.vy, b.vx)));
          continue;
        }
        // one peeking over low cover is half hidden by it
        if (o.cover && this.stance(o) === "peek" && crossAt(b.from[0], b.from[1], o.x, o.y, o.cover.ax, o.cover.ay, o.cover.bx, o.cover.by, THICK / 2) !== null && this.rnd() < COVER_LUCK) {
          [t, what] = [hit.t, "wall"];
          victim = null;
          break;
        }
        [t, victim, what] = [hit.t, o, "body"];
      }
      const red = this.drums.length ? drumHit(this, px, py, qx, qy, pz, t) : null;
      if (red) {
        [t, what, victim] = [red.t, "drum", null];
        hurtDrum(this, red.drum, Math.max(b.w.damage, 6), b.by);
      }
      const at = [px + (qx - px) * t, py + (qy - py) * t, Math.max(0, pz + (qz - pz) * t)];
      if (what === "shield") {
        b.on.plate = (b.on.plate ?? b.on.def.plate ?? PLATE) - b.w.damage;
        if (b.on.plate <= 0) this.events.push({ type: "shattered", u: b.on });
      }
      if (what) {
        this.events.push({ type: "impact", at, what, weapon: b.w, side: b.side, yaw: Math.atan2(b.vy, b.vx) });
        if (b.w.splash && what === "wall") {
          // the blast is on the near face, the side it came from: what hides behind the wall is sheltered
          const v = Math.hypot(b.vx, b.vy) || 1;
          at[0] -= (b.vx / v) * 0.45;
          at[1] -= (b.vy / v) * 0.45;
        }
        if (b.w.splash) this.explode(at, b.w.splash, b.w.blast ?? b.w.damage, b.by, b.w.pierce, "shell"); // a shell: the blast is the damage
        else if (victim && b.w.burn) victim.burn = { left: 2.2, rate: b.w.burn, owed: victim.burn?.owed ?? 0, by: b.by };
        if (victim && !b.w.splash) this.hurt(victim, b.w.damage * (1 - (victim.def.armor ?? 0)), b.by, b.w, Math.atan2(b.vy, b.vx));
        if (victim && b.w.chain) this.leap(victim, b);
        continue;
      }
      [b.x, b.y, b.z] = [qx, qy, qz];
      if (b.left > 0) keep.push(b);
    }
    this.bullets = keep;
  }

  hurt(o, damage, by, w, yaw = by ? Math.atan2(o.y - by.y, o.x - by.x) : 0) {
    if (!o.alive || damage <= 0) return;
    damage = softened(this, o, damage) * (this.time - (o.saved ?? -9) < 1.2 ? 0 : 1);
    if (damage <= 0) return;
    if (o.vest > 0) { // body armour takes most of it while it lasts
      const taken = Math.min(o.vest, damage * 0.75);
      o.vest -= taken;
      damage -= taken;
    }
    o.hp -= damage;
    o.hurtAt = this.time;
    o.fallYaw = yaw; // the way the hit pushed
    if (!isVehicle(o) && !o.def.boss && w?.name !== "fire") {
      o.flinch = FLINCH;
      o.bloom += 3;
    }
    if (by && !o.alert) spot(this, o, by, [by.x, by.y]);
    const key = by?.name ?? "?";
    this.stats.damage[key] = (this.stats.damage[key] ?? 0) + damage;
    if (by === this.player) this.stats.hits += 1;
    if (o === this.player) this.stats.hurt += damage;
    if (o.hp <= 0 && o.ride) { // the machine is gone, the one in it is thrown clear
      const at = [o.x, o.y, 0.8];
      leave(this, o, true);
      this.pending.push({ at, t: 0.05, r: 3, damage: 60, by: o, what: "bomb" });
      return;
    }
    const kill = o.hp <= 0;
    if (kill) {
      o.alive = false;
      o.diedAt = this.time;
      const bomb = o.def.bomb; // a charge it carried, or the fuel on its back
      if (bomb) this.pending.push({ at: [o.x, o.y, 0.5], t: 0.05, r: bomb.r, damage: bomb.damage, by: by && by.side !== o.side ? by : o, what: "bomb" });
      if (o.side === "them") this.stats.kills += 1;
      const g = o.guns[0];
      if (o.side === "them" && !isVehicle(o) && g) this.drops.push({ x: o.x, y: o.y, rounds: Math.max(10, g.w.mag ?? 20), taken: false });
    }
    this.events.push({ type: "hit", u: o, by, damage, kill, weapon: w });
  }

  /** A grenade leaving u's hand towards [tx, ty]: where it starts and how fast. */
  launch(u, [tx, ty], most = THROW.most) {
    const d = Math.max(THROW.least, Math.min(most, Math.hypot(tx - u.x, ty - u.y)));
    const a = Math.atan2(ty - u.y, tx - u.x);
    const T = 0.55 + d / 22;
    const z0 = 1.6;
    return { x: u.x + Math.cos(a) * 0.5, y: u.y + Math.sin(a) * 0.5, z: z0, vx: (Math.cos(a) * d) / T, vy: (Math.sin(a) * d) / T, vz: (GRAVITY * T * T * 0.5 - z0) / T, fuse: FUSE, by: u, side: u.side, target: [u.x + Math.cos(a) * d, u.y + Math.sin(a) * d] };
  }

  /** Where a grenade thrown by u towards the target would burst, bounces included: [x, y, z, walls and ruins hit]. */
  landing(u, target) {
    const g = this.launch(u, target);
    let walls = 0;
    while (g.fuse > 0) for (const at of flyStep(this.solids, g)) if (at[3] === "high") walls += 1; // over low cover is fine
    return [g.x, g.y, g.z, walls];
  }

  throwGrenade(u, target) {
    const g = this.launch(u, target);
    g.lands = this.landing(u, target).slice(0, 3); // everyone sees the grenade fly: where it will stop is no secret
    this.grenades.push(g);
    u.grenades -= 1;
    u.throwCool = THROW.cool;
    if (u === this.player) this.stats.grenades += 1;
    this.events.push({ type: "throw", u });
  }

  moveGrenades() {
    const keep = [];
    for (const g of this.grenades) {
      const struck = flyStep(this.solids, g);
      if (g.pop) {
        const on = this.units.some((o) => o.alive && o.side !== g.side && g.z < this.tall(o) && Math.hypot(o.x - g.x, o.y - g.y) < o.r + 0.25);
        if (struck.length || on || g.fuse <= -1.5) this.explode([g.x, g.y, Math.max(0.3, g.z)], g.w.splash, g.w.blast ?? g.w.damage, g.by, Boolean(g.w.pierce), "shell");
        else keep.push(g);
        continue;
      }
      for (const at of struck) this.events.push({ type: "bounce", at: at.slice(0, 3) });
      if (g.fuse <= 0) this.explode([g.x, g.y, g.z], this.game.grenade?.radius ?? 5, this.game.grenade?.damage ?? 130, g.by);
      else keep.push(g);
    }
    this.grenades = keep;
  }

  /** A blast at [x, y, z]: what = "grenade" (thrown) or "shell" (a gun's round); a rocket pierces armour. */
  explode([x, y, z], r, damage, by, pierce = false, what = "grenade") {
    this.events.push({ type: "boom", at: [x, y, z], r, what });
    for (const d of this.drums) if (d.hp > 0 && Math.hypot(d.x - x, d.y - y) < r) hurtDrum(this, d, 999, by, 0.12 + this.fate() * 0.1); // one sets off the next
    for (const o of this.units) {
      if (!o.alive) continue;
      const d = Math.max(0, Math.hypot(o.x - x, o.y - y) - o.r);
      if (d > r) continue;
      const block = blockedAt(this.solids, x, y, Math.max(z, 0.3), o.x, o.y, this.chest(o));
      if (block && !block.wall?.low) continue; // walls and ruins take it all
      const shelter = block ? 0.35 : 1; // low cover between: much less
      const friendly = o.side === by?.side ? 0.5 : 1;
      this.hurt(o, damage * Math.pow(1 - d / r, 0.8) * shelter * friendly * (pierce ? 1 : 1 - (o.def.armor ?? 0) * 0.4), by, { name: pierce ? "rocket" : what });
    }
    hearBlast(this, [x, y], by);
  }

  wake(f) {
    if (f.state !== "waiting") return;
    f.state = "on";
    f.since = this.time;
    this.events.push({ type: "fight", fight: f, on: true });
  }

  runFights() {
    const p = this.player;
    for (const f of this.fights) {
      if (f.state === "clear" || f.state === "held") continue;
      const [x0, y0, x1, y1] = f.zone;
      if (f.state === "waiting" && p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1) f.entered = true; // they do not know yet
      if (f.state !== "on") continue;
      for (const l of f.later) {
        if (l.done || this.time - f.since < l.after) continue;
        l.done = true;
        for (const g of l.groups)
          for (const u of this.spawnGroup(g, f, l.from ?? g.at)) {
            Object.assign(u, { alert: true, aware: 1, alertAt: this.time });
            if (f.intel) u.brain.last = { ...f.intel };
          }
        this.events.push({ type: "more", fight: f, at: l.from });
      }
      const left = this.units.some((u) => u.alive && u.fight === f);
      if (!left && f.later.every((l) => l.done) && !holdLeft(this, f)) {
        f.state = "clear";
        if (f.room) done(this, `clear:${f.room}`);
        this.events.push({ type: "fight", fight: f, on: false });
      }
    }
  }

  /** One shoved into a pocket nobody can walk to (between a wall and a wreck) could never be found, nor get out: after
   *  three seconds he stands at the nearest place that can be reached. */
  freeTrapped() {
    if (Math.floor(this.time / 0.5) === Math.floor((this.time - STEP) / 0.5)) return; // twice a second will do
    // pressed against his cover one stands in a square too narrow to walk in: that is no trap, the next one is open
    const free = (u) => this.reach(u.x, u.y) || [0, 1, 2, 3, 4, 5, 6, 7].some((k) => this.reach(u.x + Math.cos((k * Math.PI) / 4) * 0.7, u.y + Math.sin((k * Math.PI) / 4) * 0.7) && walkable(this.solids, u.x, u.y, u.x + Math.cos((k * Math.PI) / 4) * 0.7, u.y + Math.sin((k * Math.PI) / 4) * 0.7, 0.1));
    for (const u of this.units) {
      if (!u.alive || isVehicle(u) || u.roll || free(u)) u.trapped = 0;
      else if ((u.trapped = (u.trapped ?? 0) + 0.5) >= 3 && this.spots.length) {
        const s = this.spots.reduce((a, b) => (Math.hypot(b.x - u.x, b.y - u.y) < Math.hypot(a.x - u.x, a.y - u.y) ? b : a));
        Object.assign(u, { x: s.x, y: s.y, trapped: 0 });
        u.brain.move = null;
      }
    }
  }

  /** A friend standing still steps sideways out of a walking friend's way, not along it (against a wall that is a deadlock). */
  yield(a, b, overlap) {
    if (a.side !== b.side || isVehicle(a) || isVehicle(b) || a.moving === b.moving) return false;
    const [m, s] = a.moving ? [a, b] : [b, a];
    const v = Math.hypot(m.vx, m.vy);
    let [px, py] = [-m.vy / v, m.vx / v];
    if ((s.x - m.x) * px + (s.y - m.y) * py < 0) [px, py] = [-px, -py];
    const tries = [1, -1].map((k) => pushOut(this.solids, s.x + px * k * (overlap + 0.02), s.y + py * k * (overlap + 0.02), s.r));
    const [x, y] = tries.find(([x, y]) => Math.hypot(x - s.x, y - s.y) > overlap * 0.5) ?? tries[0];
    [s.x, s.y] = [x, y];
    return true;
  }

  // soldiers do not stand inside each other
  separate() {
    const live = this.alive;
    for (let i = 0; i < live.length; i++)
      for (let j = i + 1; j < live.length; j++) {
        const [a, b] = [live[i], live[j]];
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        const need = a.r + b.r;
        if (d >= need || d < 1e-6) continue;
        const mate = a.side === b.side && (a === this.player || b === this.player) && !isVehicle(a) && !isVehicle(b);
        if (this.yield(a, b, need - d) && !mate) continue;
        const push = (need - d) / 2;
        const [nx, ny] = [(b.x - a.x) / d, (b.y - a.y) / d];
        // the squad gives way to the player; where it cannot, he squeezes past: two of them must never wall him in
        const [wa, wb] = mate ? (a === this.player ? [0, 1] : [1, 0]) : isVehicle(a) ? [0, 2] : isVehicle(b) ? [2, 0] : [1, 1];
        [a.x, a.y] = pushOut(this.solids, a.x - nx * push * wa, a.y - ny * push * wa, a.r);
        [b.x, b.y] = pushOut(this.solids, b.x + nx * push * wb, b.y + ny * push * wb, b.r);
      }
  }
}

export { LOW };

/** One step of a grenade's flight, in place: falls, bounces off walls and the ground, rolls to a stop. Returns
 * where it bounced hard enough to be heard: [x, y, z, "high" | "low" | "ground"] (a wall or ruin, low cover, the floor). The same for the real grenade and for the guess before a throw. */
export function flyStep(solids, g) {
  const heard = [];
  g.fuse -= STEP;
  g.vz -= GRAVITY * STEP;
  const [qx, qy] = [g.x + g.vx * STEP, g.y + g.vy * STEP];
  const wall = blockedAt(solids, g.x, g.y, g.z, qx, qy, g.z + g.vz * STEP);
  if (wall) {
    // bounce back off what it hit
    let [nx, ny] = wall.wall ? [-(wall.wall.by - wall.wall.ay), wall.wall.bx - wall.wall.ax] : [g.x - wall.round.x, g.y - wall.round.y];
    const n = Math.hypot(nx, ny) || 1;
    [nx, ny] = [nx / n, ny / n];
    const dot = g.vx * nx + g.vy * ny;
    g.vx = (g.vx - 2 * dot * nx) * 0.4;
    g.vy = (g.vy - 2 * dot * ny) * 0.4;
    heard.push([g.x, g.y, g.z, wall.wall?.low ? "low" : "high"]);
  } else [g.x, g.y] = [qx, qy];
  g.z += g.vz * STEP;
  if (g.z <= 0.08) {
    g.z = 0.08;
    const hard = Math.abs(g.vz) > 2;
    if (hard) heard.push([g.x, g.y, 0, "ground"]);
    g.vz = hard ? -g.vz * 0.25 : 0;
    // the ground eats most of its run on landing, then it rolls to a stop
    const keep = hard ? 0.35 : Math.max(0, 1 - (7 * STEP) / (Math.hypot(g.vx, g.vy) || 1));
    g.vx *= keep;
    g.vy *= keep;
  }
  return heard;
}
