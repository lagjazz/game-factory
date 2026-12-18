// Tower defence rules without pictures: fixed 60 Hz, deterministic. Do not edit: change game.json instead.
import { seeded } from "../core/sim.js";
import { Route, routesOf } from "./route.js";
import { bossOf, bossTurn, speedOf, withBoss } from "./boss.js";

export const STEP = 1 / 60;
export const REFUND = 0.7;
export const EARLY_PAY = 2; // money per second of rest given up
const AIR_HEIGHT = 5;
const ROAD_HALF = 2;
export const RIVER_HALF = 2;
const POST_HALF = 4; // the command post at the end of a road
const AIMED = 0.14; // radians
const MIN_DAMAGE = 0.15; // the part of a hit that armour can never stop

export const AIMS = ["first", "strong", "near"];

// A tower's numbers at a level: the upgrades replace what they mention.
const cache = new WeakMap();
export function levelOf(def, level) {
  if (!cache.has(def)) {
    const all = [{ turn: 4, pierce: 0, splash: 0, minRange: 0, muzzle: 1.1, ...def }];
    for (const { cost: _cost, name: _name, ...change } of def.upgrades ?? []) all.push({ ...all.at(-1), ...change });
    cache.set(def, all);
  }
  return cache.get(def)[level];
}

export function damageTo(enemyDef, damage, pierce) {
  return Math.max(damage * MIN_DAMAGE, damage - Math.max(0, (enemyDef.armor ?? 0) - pierce));
}

export const canHit = (stats, enemyDef) => stats.targets.includes(enemyDef.air ? "air" : "ground");

const no = (why) => ({ ok: false, why });
const spin = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export class Td {
  constructor(game, seed = 1) {
    Object.assign(this, { game, random: seeded(seed), routes: routesOf(game.map), time: 0, money: game.money, lives: game.lives });
    Object.assign(this, { wave: -1, rest: null, queue: [], enemies: [], towers: [], shots: [], strikes: [], strikeReady: 0, result: null, events: [], ids: 0, waveSize: 0 });
    this.stats = { kills: 0, leaked: 0, damage: Object.fromEntries(Object.keys(game.towers).map((k) => [k, 0])), built: {} };
    this.roads = Object.entries(this.routes).filter(([k]) => !k.endsWith("/air")).map(([, r]) => r);
    this.ends = this.roads.map((r) => r.at(r.length));
    this.river = game.map.river ? new Route(game.map.river) : null;
  }

  // ---- what the player can do ----

  // enemies of this wave still on the road or still to come
  get remaining() {
    return this.queue.length + this.enemies.length;
  }
  cellAt(x, y) {
    const c = this.game.map.cell;
    return [(Math.floor(x / c) + 0.5) * c, (Math.floor(y / c) + 0.5) * c];
  }

  whyNot(x, y) {
    const { size: [x0, y0, x1, y1], blocked = [], woods = [], ruins = [], cell } = this.game.map;
    if (x < x0 || x > x1 || y < y0 || y > y1) return "outside";
    if (this.ends.some((e) => Math.hypot(e.x - x, e.y - y) < POST_HALF)) return "blocked"; // the command post and the ground around it
    if (this.roads.some((r) => r.distance(x, y) < ROAD_HALF + cell / 2)) return "road";
    if (this.river && this.river.distance(x, y) < RIVER_HALF + cell / 2) return "water";
    if (woods.some(([wx, wy, r]) => Math.hypot(x - wx, y - wy) < r)) return "trees";
    if (ruins.some(([rx, ry, r]) => Math.hypot(x - rx, y - ry) < r)) return "ruins";
    const h = cell / 2 - 0.01;
    if (blocked.some((b) => x + h > b[0] && x - h < b[2] && y + h > b[1] && y - h < b[3])) return "blocked";
    if (this.towers.some((t) => t.x === x && t.y === y)) return "taken";
    return null;
  }

  build(type, px, py) {
    const def = this.game.towers[type];
    const [x, y] = this.cellAt(px, py);
    const why = this.whyNot(x, y);
    if (why) return no(why);
    if (this.money < def.cost) return no("money");
    this.money -= def.cost;
    const tower = { id: ++this.ids, type, def, x, y, level: 0, yaw: this.yawToRoad(x, y), aim: "first", wait: 0, recoil: 0, spent: def.cost, kills: 0, target: null };
    this.towers.push(tower);
    this.stats.built[type] = (this.stats.built[type] ?? 0) + 1;
    this.events.push({ type: "build", tower });
    return { ok: true, tower };
  }

  yawToRoad(x, y) {
    let best = [Infinity, 0];
    for (const r of this.roads)
      for (let d = 0; d <= r.length; d += 1) {
        const p = r.at(d);
        const far = Math.hypot(p.x - x, p.y - y);
        if (far < best[0]) best = [far, Math.atan2(p.y - y, p.x - x)];
      }
    return best[1];
  }

  tower(id) {
    return this.towers.find((t) => t.id === id);
  }

  upgrade(id) {
    const t = this.tower(id);
    const next = t?.def.upgrades?.[t.level];
    if (!next) return no("top");
    if (this.money < next.cost) return no("money");
    this.money -= next.cost;
    t.spent += next.cost;
    t.level += 1;
    this.events.push({ type: "upgrade", tower: t });
    return { ok: true };
  }

  sell(id) {
    const t = this.tower(id);
    if (!t) return no("gone");
    const refund = Math.round(t.spent * REFUND);
    this.money += refund;
    this.towers = this.towers.filter((o) => o !== t);
    this.events.push({ type: "sell", tower: t });
    return { ok: true, refund };
  }

  nextAim(id) {
    const t = this.tower(id);
    if (t) t.aim = AIMS[(AIMS.indexOf(t.aim) + 1) % AIMS.length];
  }

  get canCall() {
    return !this.result && this.wave + 1 < this.game.waves.length && (this.wave < 0 || this.rest !== null);
  }

  callWave() {
    if (!this.canCall) return no("busy");
    const pay = Math.floor((this.rest ?? 0) * EARLY_PAY);
    this.money += pay;
    this.startWave();
    return { ok: true, pay };
  }

  callStrike(x, y) {
    const s = this.game.strike;
    if (!s || this.result) return no("none");
    if (this.strikeReady > 0) return no("cooldown");
    this.strikeReady = s.cooldown;
    this.strikes.push({ x, y, left: s.delay });
    this.events.push({ type: "strike", x, y });
    return { ok: true };
  }

  // ---- the world moves ----

  startWave() {
    this.wave += 1;
    this.rest = null;
    const first = Object.keys(this.game.map.roads)[0];
    let list = [];
    for (const g of this.game.waves[this.wave].groups)
      for (let i = 0; i < g.count; i++) list.push({ at: this.time + (g.delay ?? 0) + i * g.every, g, road: g.road ?? first });
    const boss = bossOf(this.game, this.wave);
    list = withBoss(list, boss, boss && this.game.enemies[boss.enemy], first);
    this.queue.push(...list);
    this.queue.sort((a, b) => a.at - b.at);
    this.waveSize = this.remaining;
    this.events.push({ type: "wave", n: this.wave });
  }

  spawn({ g, road }) {
    const def = this.game.enemies[g.enemy];
    const hp = Math.round(def.hp * (g.hp ?? 1));
    const route = this.routes[def.air ? `${road}/air` : road];
    const side = (def.lane ?? 0) + (this.random() * 2 - 1) * (def.spread ?? 0.4);
    const e = { id: ++this.ids, type: g.enemy, def, hp, max: hp, route, road, boss: !!g.boss, d: 0, side, z: def.air ? AIR_HEIGHT : 0, phase: this.random(), ...route.at(0, side) };
    e.model = Array.isArray(def.model) ? def.model[e.id % def.model.length] : def.model; // looks only: no dice, same game
    this.enemies.push(e);
    if (e.boss) this.events.push({ type: "boss", e });
    return e;
  }

  step() {
    if (this.result) return [];
    this.time += STEP;
    this.strikeReady = Math.max(0, this.strikeReady - STEP);
    while (this.queue.length && this.queue[0].at <= this.time) this.spawn(this.queue.shift());
    const bosses = this.enemies.filter((e) => e.boss && e.hp > 0);
    for (const b of bosses) bossTurn(this, b, STEP);
    for (const e of this.enemies) this.drive(e, bosses);
    for (const t of this.towers) this.man(t);
    for (const s of this.shots) this.fly(s);
    for (const s of this.strikes) if ((s.left -= STEP) <= 0) this.bomb(s);
    this.shots = this.shots.filter((s) => !s.done);
    this.strikes = this.strikes.filter((s) => s.left > 0);
    this.enemies = this.enemies.filter((e) => e.hp > 0 && !e.left);
    this.referee();
    const out = this.events; // commands given between two steps are reported by the next one
    this.events = [];
    return out;
  }

  drive(e, bosses = []) {
    e.d += speedOf(e, bosses) * STEP;
    Object.assign(e, e.route.at(e.d, e.side));
    if (e.d < e.route.length) return;
    e.left = true;
    this.lives = Math.max(0, this.lives - (e.def.leak ?? 1));
    this.stats.leaked += 1;
    this.events.push({ type: "leak", e });
  }

  pick(t, s) {
    let best = null;
    let top = -Infinity;
    for (const e of this.enemies) {
      if (e.left || e.hp <= 0 || !canHit(s, e.def)) continue;
      const far = Math.hypot(e.x - t.x, e.y - t.y);
      if (far > s.range || far < s.minRange) continue;
      const score = t.aim === "strong" ? e.hp * 1000 - (e.route.length - e.d) : t.aim === "near" ? -far : -(e.route.length - e.d); // first: whoever is furthest along the road, fast or slow
      if (score > top) [best, top] = [e, score];
    }
    return best;
  }

  man(t) {
    const s = levelOf(t.def, t.level);
    t.wait -= STEP;
    t.recoil = Math.max(0, t.recoil - STEP * 4);
    const e = (t.target = this.pick(t, s));
    if (!e) return;
    // a shell is slow: aim where the target will be
    const flight = s.weapon === "shell" ? Math.hypot(e.x - t.x, e.y - t.y) / s.speed : 0;
    const p = flight ? e.route.at(e.d + e.def.speed * flight, e.side) : e;
    const off = spin(t.yaw, Math.atan2(p.y - t.y, p.x - t.x));
    t.yaw += Math.max(-s.turn * STEP, Math.min(s.turn * STEP, off));
    if (t.wait > 0 || Math.abs(off) > AIMED) return;
    t.wait = 1 / s.rate;
    t.recoil = 1;
    this.shoot(t, s, e, [p.x, p.y, e.z], flight);
  }

  shoot(t, s, e, to, flight) {
    const from = [t.x + Math.cos(t.yaw) * s.muzzle, t.y + Math.sin(t.yaw) * s.muzzle, 1.5];
    this.events.push({ type: "shot", tower: t, weapon: s.weapon, from, to, flight });
    if (s.weapon === "bullet") this.hurt(e, s, t);
    else if (s.weapon === "flak") this.blast(to, s, t);
    else this.shots.push({ id: ++this.ids, weapon: s.weapon, s, t, e, from, to, x: from[0], y: from[1], z: from[2], age: 0, flight, yaw: t.yaw });
  }

  fly(p) {
    p.age += STEP;
    if (p.weapon === "shell") {
      const k = Math.min(1, p.age / p.flight);
      p.x = p.from[0] + (p.to[0] - p.from[0]) * k;
      p.y = p.from[1] + (p.to[1] - p.from[1]) * k;
      p.z = p.from[2] * (1 - k) + 4 * k * (1 - k) * 4;
      if (k >= 1) this.land(p);
      return;
    }
    // a missile follows its target, or goes on to where the target was last seen
    if (p.e.hp > 0 && !p.e.left) p.to = [p.e.x, p.e.y, p.e.z + 0.5];
    const d = p.to.map((v, i) => v - [p.x, p.y, p.z][i]);
    const far = Math.hypot(...d);
    const go = p.s.speed * Math.min(1, 0.35 + p.age * 1.5) * STEP;
    if (far <= go) return this.land(p);
    p.x += (d[0] / far) * go;
    p.y += (d[1] / far) * go;
    p.z += (d[2] / far) * go;
    p.yaw = Math.atan2(d[1], d[0]);
  }

  land(p) {
    p.done = true;
    if (p.s.splash) return this.blast(p.to, p.s, p.t);
    this.events.push({ type: "boom", at: p.to, r: 1, weapon: p.weapon });
    if (p.e.hp > 0 && !p.e.left) this.hurt(p.e, p.s, p.t);
  }

  blast(at, s, t) {
    this.events.push({ type: "boom", at, r: s.splash, weapon: s.weapon });
    for (const e of this.enemies) if (e.hp > 0 && canHit(s, e.def) && Math.hypot(e.x - at[0], e.y - at[1]) <= s.splash + (e.def.size ?? 0.4)) this.hurt(e, s, t);
  }

  bomb(b) {
    const { radius, damage } = this.game.strike;
    this.blast([b.x, b.y, 0], { splash: radius, damage, pierce: 999, targets: ["ground"], weapon: "strike" }, null);
  }

  hurt(e, s, t) {
    if (e.hp <= 0) return;
    const real = Math.min(e.hp, damageTo(e.def, s.damage, s.pierce));
    e.hp -= real;
    if (t) this.stats.damage[t.type] += real;
    if (e.hp > 0) return;
    this.stats.kills += 1;
    if (t) t.kills += 1;
    this.money += e.def.bounty;
    this.events.push({ type: "kill", e });
  }

  referee() {
    if (this.lives <= 0) return this.finish("lose");
    if (this.wave < 0 || this.queue.length || this.enemies.length) return;
    const last = this.wave + 1 >= this.game.waves.length;
    if (this.rest === null) {
      const bonus = this.game.waves[this.wave].bonus ?? 0;
      this.money += bonus;
      if (last) return this.finish("win");
      this.rest = this.game.rest;
      this.events.push({ type: "clear", n: this.wave, bonus });
    } else if ((this.rest -= STEP) <= 0) this.startWave();
  }

  finish(result) {
    this.result = result;
    this.events.push({ type: result });
  }
}
