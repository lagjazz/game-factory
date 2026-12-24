// The fight without pictures: fixed 60 Hz, repeatable, runs in Node for tests and in the browser for play. Built on the
// shared rules (core/sim.js): blows land where the blade really passes; here are spells, foes with minds, gifts and waves.
// x right, y away from the viewer (the pictures' -z).
import { think } from "../../../core/ai.js";
import { angleTo, Sim, STEP } from "../../../core/sim.js";
import { CASTS, FLASK, FOES, GIFTS, HERO, ORB, SPELLS } from "./rules.js";

export { STEP };
const OWN = new Set(["cast", "rise", "roar"]);           // states only this game has
const ACTIONS = ["attack", "heavy", "dodge", "fire", "frost", "venom", "whirl"];
const KEEP = 0.25;                                       // seconds a press waits for its turn
const RISE = 1.75;                                       // how much faster than its clip a skeleton gets up
const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Fight extends Sim {
  /** carry: what comes along from the area before: {hp, gifts, flasks, kills, seconds} */
  constructor(area, chars, world, start, seed = 1, carry = {}) {
    const fighters = Object.fromEntries([["hero", HERO], ...Object.entries(FOES)]);
    super({ player: "hero", fighters, level: { start, waves: [], maxAttackers: area.attackers } }, chars, world, seed);
    this.area = area;
    this.gifts = { ...carry.gifts };
    this.most = HERO.hp + 25 * (this.gifts.bone ?? 0);
    const p = this.player;
    p.def = { ...HERO, hp: this.most };
    p.hp = Math.min(this.most, carry.hp ?? this.most);
    p.radius = HERO.radius;
    p.mana = HERO.mana;
    p.yaw = Math.PI / 2;
    p.waits = {};
    Object.assign(this, { flasks: carry.flasks ?? FLASK.start, killed: carry.kills ?? 0, before: carry.seconds ?? 0, shots: [], hazards: [], orbs: [], coming: [], phase: "calm", calm: 1.6, wave: -1, foesLeft: 0, combo: { n: 0, until: 0 }, share: { sword: 0, spell: 0 } });
    this.total = area.waves.length;
  }

  has(gift) { return this.gifts?.[gift] ?? 0; }
  // the shared constructor asks for a first wave before this fight is set up
  nextWave() { return true; }
  alive(team) { return this.fighters.filter((f) => f.team === team && f.hp > 0 && f.state !== "rise"); }

  // ------------------------------------------------------------ waves
  startWave() {
    this.wave += 1;
    const wave = this.area.waves[this.wave];
    this.phase = "fight";
    let t = 0;
    for (const [type, n] of Object.entries(wave)) for (let i = 0; i < n; i++) this.coming.push({ type, at: (t += FOES[type].boss ? 1 : 0.35 + 0.5 * this.random()) });
    this.coming.sort((a, b) => a.at - b.at);
    this.foesLeft = this.coming.length;
    this.events.push({ type: "wave", n: this.wave, boss: Object.keys(wave).some((k) => FOES[k].boss) });
  }

  /** A free place some steps from the hero, in the arena. */
  spot(radius, least = 4.5, most = 8.5) {
    const [x0, y0, x1, y1] = this.world.arena;
    let best = null;
    for (let i = 0; i < 40; i++) {
      const a = this.random() * 6.283, r = least + (most - least) * this.random(), q = { x: this.player.x + Math.cos(a) * r, y: this.player.y + Math.sin(a) * r };
      if (q.x < x0 + 1 || q.x > x1 - 1 || q.y < y0 + 1 || q.y > y1 - 1) continue;
      const free = Math.min(9, ...this.world.circles.map(([x, y, c]) => Math.hypot(q.x - x, q.y - y) - c - radius), ...this.fighters.filter((f) => f.hp > 0).map((f) => near(f, q) - f.radius - radius));
      if (!best || free > best.free) best = { ...q, free };
      if (free > 0.6) break;
    }
    return best ?? { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  }

  arrive(type) {
    const def = FOES[type], q = this.spot(def.radius, def.boss ? 7 : 4.5, def.boss ? 9 : 8.5), f = this.spawn(type, q.x, q.y, "enemy");
    f.def = { ...def, hp: Math.round(def.hp * (def.boss ? 1 : this.area.tough)) };
    f.hp = f.def.hp;
    f.radius = def.radius;
    f.poise = def.poise ?? 0;
    f.yaw = angleTo(f, this.player);
    f.wait = 1.5 + this.random() * 2;
    if (f.char.clips.rise) { this.play(f, "rise", "rise"); f.t = 0.5; } else { this.play(f, "roar", f.char.clips.roar ? "roar" : "idle"); f.pause = f.char.clips.roar ? 2.2 : 0.7; }
    this.events.push({ type: "arrive", f });
    return f;
  }

  // ------------------------------------------------------------ one step
  step(input) {
    this.events = [];
    if (this.result || this.phase === "gift") input = {};
    this.time += STEP;
    for (const a of ACTIONS) if (input[a]) this.buffer = { action: a, until: this.time + KEEP };
    if (input.flask) this.drink();
    const p = this.player;
    p.mana = Math.min(HERO.mana, p.mana + 3.2 * (1 + 0.6 * this.has("calm")) * STEP);
    for (const k of Object.keys(p.waits)) p.waits[k] = Math.max(0, p.waits[k] - STEP);
    if (this.phase === "calm" && !this.result && (this.calm -= STEP) <= 0) this.startWave();
    for (const c of this.coming) c.at -= STEP;
    while (this.coming[0]?.at <= 0 && this.alive("enemy").length < 9) this.arrive(this.coming.shift().type);
    for (const f of [...this.fighters]) {
      if (f.gone) continue;
      f.flash = Math.max(0, f.flash - STEP);
      f.invuln = Math.max(0, f.invuln - STEP);
      this.suffer(f);
      if (f.stop > 0) { f.stop -= STEP; continue; }
      if (f.slow > 0) {                                  // frozen: two steps of five
        f.slow -= STEP;
        f.beat = (f.beat ?? 0) + (f.def.boss ? 0.75 : 0.4);
        if (f.beat < 1) continue;
        f.beat -= 1;
      }
      this.stepFighter(f, f === p ? input : this.mind(f));
    }
    this.fly();
    this.burn();
    this.collect();
    this.separate();
    this.fighters = this.fighters.filter((f) => !f.gone || f === p);
    this.checkEnd();
    return this.events;
  }

  stepFighter(f, input) {
    if (!OWN.has(f.state)) return super.stepFighter(f, input);
    const drag = Math.exp(-7 * STEP), cast = f.state === "cast" && CASTS[f.def.char];
    f.push = [f.push[0] * drag, f.push[1] * drag];
    [f.vx, f.vy] = f.push;
    if (f === this.player && this.wants(f, "dodge")) return super.act(f, input, false);
    const before = f.t;
    f.t += STEP * (f.state === "rise" ? RISE : 1);
    if (cast) {
      if (before < cast.release && f.t >= cast.release) this.release(f);
      if (f.t >= cast.end) this.play(f, "idle", "idle");
    } else if (f.state === "rise" ? f.t >= f.char.clips.rise.duration - 0.5 : f.t >= f.pause) this.play(f, "idle", "idle");
    const clip = f.char.clips[f.clip];
    if (f.state === "roar" && clip.loop) f.t = Math.min(f.t, clip.duration - 1e-3);
    this.world.move(f, STEP);
  }

  canCancel(f, clip) { return f.state === "cast" ? false : super.canCancel(f, clip); }

  act(f, input, cancelling) {
    if (f !== this.player) return super.act(f, input, cancelling);
    const spell = Object.keys(SPELLS).find((k) => this.wants(f, k));
    if (!spell) return super.act(f, input, cancelling);
    this.used();
    const cost = this.costOf(spell);
    if (f.mana < cost || f.waits[spell] > 0) return this.events.push({ type: "deny", spell });
    f.mana -= cost;
    f.waits[spell] = SPELLS[spell].wait;
    f.combo = 0;
    const foe = this.aim(f);
    if (foe) f.yaw = angleTo(f, foe);
    else if (Math.hypot(input.mx ?? 0, input.my ?? 0) > 0.2) f.yaw = Math.atan2(input.my, input.mx);
    if (spell === "whirl") {
      f.move = { clip: "spin", damage: 0, whirl: true };
      this.play(f, "attack", "spin");
      f.whooshed = false;
      return this.events.push({ type: "swing", f, move: f.move });
    }
    f.spell = spell;
    this.play(f, "cast", "cast");
    f.t = CASTS[f.def.char].begin;
    this.events.push({ type: "cast", f, spell });
  }

  costOf(spell) { return SPELLS[spell].cost - (spell === "whirl" ? 8 * Math.min(2, this.has("dance")) : 0); }

  /** The foe a spell is meant for: in front of the hero first, then the nearest. */
  aim(f, far = 13) {
    let best = null;
    for (const e of this.alive("enemy")) {
      const d = near(f, e);
      if (d > far) continue;
      const worth = d + 5 * Math.abs(wrap(angleTo(f, e) - f.yaw));
      if (!best || worth < best.worth) best = { e, worth };
    }
    return best?.e;
  }

  attack(f, move) {
    const yaw = f.yaw;
    super.attack(f, move);
    if (f !== this.player) return;
    // the nearest one, unless the stick clearly points at another
    const foes = this.alive("enemy").filter((e) => near(f, e) < 3.4).sort((a, b) => near(f, a) + 1.6 * Math.abs(wrap(angleTo(f, a) - yaw)) - near(f, b) - 1.6 * Math.abs(wrap(angleTo(f, b) - yaw)));
    f.yaw = foes[0] ? angleTo(f, foes[0]) : yaw;
  }

  // ------------------------------------------------------------ blows
  cut(f, clip) {
    if (f.move?.whirl) {
      const at = (clip.window[0] + clip.window[1]) / 2;
      if (!f.whooshed && f.t >= at) {
        f.whooshed = true;
        const reach = SPELLS.whirl.reach * (1 + 0.25 * this.has("dance"));
        this.events.push({ type: "whirl", f, reach });
        for (const e of this.alive("enemy")) if (near(f, e) < reach + e.radius) this.harm(e, { damage: SPELLS.whirl.damage * this.sword(), angle: angleTo(f, e), force: 7, by: f, big: true, stop: 0.1, kind: "sword" });
        f.stop = 0.04;
      }
      return;
    }
    super.cut(f, clip);
    const w = clip.window;
    if (f === this.player && w && f.t >= w[0] && f.t <= w[1]) {      // a bolt met by the blade flies back
      for (const s of this.shots) if (s.team === "enemy" && s.kind === "soul" && Math.hypot(s.x - f.x, s.y - f.y) < 2.1 && Math.abs(wrap(Math.atan2(s.y - f.y, s.x - f.x) - f.yaw)) < 1.5) {
        const home = s.by.hp > 0 ? angleTo(s, s.by) : f.yaw;
        Object.assign(s, { team: "player", vx: Math.cos(home) * 16, vy: Math.sin(home) * 16, damage: 45, left: 1.5, by: f });
        this.events.push({ type: "parry", x: s.x, y: s.y, f });
      }
    }
    if (f.move?.slam && w && !f.slammed && f.t >= w[1]) {             // the hammer reaches the ground
      f.slammed = true;
      const x = f.x + Math.cos(f.yaw) * 2.6, y = f.y + Math.sin(f.yaw) * 2.6;
      this.events.push({ type: "slam", x, y, f });
      if (Math.hypot(this.player.x - x, this.player.y - y) < 2.5) this.harm(this.player, { damage: 22, angle: Math.atan2(this.player.y - y, this.player.x - x), force: 9, by: f, big: true, stop: 0.1 });
      for (const a of f.hp < f.def.hp / 2 ? [-0.5, -0.17, 0.17, 0.5] : [-0.35, 0, 0.35]) this.shots.push({ kind: "crack", team: "enemy", x, y, vx: Math.cos(f.yaw + a) * 8.5, vy: Math.sin(f.yaw + a) * 8.5, left: 1.15, radius: 0.55, damage: 15, by: f, hit: new Set() });
    }
  }

  play(f, state, clip) {
    super.play(f, state, clip);
    f.slammed = false;
  }

  sword() { return 1 + 0.2 * this.has("blade"); }

  land(f, e, point) {
    const m = f.move, mine = f === this.player;
    let damage = m.damage * (mine ? this.sword() : this.area.tough) * (0.92 + 0.16 * this.random());
    const crit = mine && this.random() < 0.06 + 0.15 * this.has("hunter");
    if (crit) damage *= 1.8;
    if (mine) f.mana = Math.min(HERO.mana, f.mana + (m.big ? 11 : 7));
    this.harm(e, { damage, angle: angleTo(f, e), force: m.knock ?? 4, by: f, point, big: m.big, crit, stop: m.hitstop ?? 0.07, kind: "sword" });
  }

  /** Whatever hurts goes through here. h: {damage, angle, force, by, point, big, crit, stop, kind, soft} */
  harm(e, h) {
    if (e.hp <= 0 || e.state === "rise") return false;
    const hero = e === this.player;
    if (hero && (e.invuln > 0 || (e.state === "dodge" && e.t < 0.5))) { this.events.push({ type: "evade", f: e }); return false; }
    const damage = Math.max(1, Math.round(h.damage));
    if (!hero) this.share[h.kind === "sword" ? "sword" : "spell"] += Math.min(e.hp, damage);
    e.hp = Math.max(0, e.hp - damage);
    const kill = e.hp <= 0, pause = (h.stop ?? 0) * (kill ? 1.5 : 1);
    if (h.by && pause) h.by.stop = Math.max(h.by.stop, h.by === this.player ? pause * 0.4 : pause * 0.7);
    if (pause) e.stop = Math.max(e.stop, hero ? pause * 0.4 : pause);
    e.flash = 0.12;
    e.awake = true;
    const heavyFoe = e.def.poise && !kill;
    let flinch = !h.soft && !(hero && e.move?.whirl && e.state === "attack");
    if (heavyFoe) {
      e.poise -= damage * (h.big ? 1.5 : 1);
      flinch = flinch && e.poise <= 0;
      if (flinch) { e.poise = e.def.poise; this.events.push({ type: "broken", f: e }); }
    }
    if (kill || flinch) {
      e.push = [Math.cos(h.angle) * (h.force ?? 3), Math.sin(h.angle) * (h.force ?? 3)].map((v) => v / (e.def.poise ? 3 : 1));
      const from = h.angle + Math.PI, clip = kill ? "death" : this.hurtClip(e, from);
      if (!hero || kill) e.yaw = from;
      this.play(e, kill ? "dead" : "hurt", clip);
    }
    if (hero) { e.invuln = 0.75; this.stats.hurt += 1; this.combo.n = 0; } else {
      this.stats.hits += 1;
      if (!h.soft) this.combo = { n: this.time < this.combo.until ? this.combo.n + 1 : 1, until: this.time + 2.5 };
    }
    this.events.push({ type: "hit", f: h.by, e, point: h.point ?? [e.x, e.y, e.height * 0.6], angle: h.angle, move: h.by?.move, kill, damage, crit: h.crit, big: h.big, soft: h.soft, kind: h.kind });
    if (kill) this.fell(e);
    return true;
  }

  fell(e) {
    this.events.push({ type: "death", f: e });
    if (e === this.player) return;
    this.stats.kills += 1;
    this.killed += 1;
    this.foesLeft -= 1;
    this.heal(5 * this.has("blood"), true);
    if (e.venom > 0 && this.has("plague")) for (const o of this.alive("enemy")) if (near(o, e) < 3.2) this.poison(o);
    const lucky = this.random();
    if (e.def.poise || lucky < 0.26) this.orbs.push({ kind: "heal", x: e.x, y: e.y, age: 0 });
    if (e.def.poise || lucky > 0.62) this.orbs.push({ kind: "mana", x: e.x + 0.4, y: e.y + 0.3, age: 0 });
    if (e.def.boss) for (const o of this.alive("enemy")) this.harm(o, { damage: 999, angle: angleTo(e, o), force: 5, soft: true });
  }

  heal(points, quiet = false) {
    const p = this.player, was = p.hp;
    if (points <= 0 || p.hp <= 0) return;
    p.hp = Math.min(this.most, p.hp + points);
    if (!quiet) this.events.push({ type: "heal", points: Math.round(p.hp - was) });
  }

  drink() {
    if (this.flasks < 1 || this.player.hp <= 0 || this.player.hp >= this.most) return;
    this.flasks -= 1;
    this.heal(FLASK.heal);
  }

  poison(e) { e.venom = SPELLS.venom.seconds; e.sting ??= 0; }

  suffer(f) {
    if (!(f.venom > 0) || f.hp <= 0) return;
    f.venom -= STEP;
    f.sting = (f.sting ?? 0) + STEP;
    if (f.sting >= 0.5) { f.sting -= 0.5; this.harm(f, { damage: SPELLS.venom.each / 2 + 1, angle: f.yaw + Math.PI, soft: true, kind: "venom", by: null }); }
  }

  // ------------------------------------------------------------ spells
  release(f) {
    if (f !== this.player) return f.def.boss ? this.rain(f) : this.soul(f);
    const s = f.spell, foe = this.aim(f), a = foe ? angleTo(f, foe) : f.yaw;
    f.yaw = a;
    this.events.push({ type: "release", f, spell: s });
    if (s === "fire") {
      const n = 5 + 2 * this.has("ember"), set = new Map(), damage = SPELLS.fire.damage * (1 + 0.15 * this.has("ember"));
      for (let i = 0; i < n; i++) { const b = a + (i - (n - 1) / 2) * 0.15; this.shots.push({ kind: "fire", team: "player", x: f.x + Math.cos(b) * 0.7, y: f.y + Math.sin(b) * 0.7, vx: Math.cos(b) * 15, vy: Math.sin(b) * 15, left: foe ? Math.min(0.75, Math.max(0.22, near(f, foe) / 15 + 0.05)) : 0.55, radius: 0.3, damage, by: f, set }); }
    }
    if (s === "frost") this.hazards.push({ kind: "frost", x: f.x, y: f.y, yaw: a, t: 0, hit: new Set() });
    if (s === "venom") this.shots.push({ kind: "venom", team: "player", x: f.x, y: f.y, vx: Math.cos(a) * 24, vy: Math.sin(a) * 24, left: 0.6, radius: 0.55, damage: SPELLS.venom.damage, by: f, hit: new Set() });
  }

  soul(f) {
    if (this.player.hp <= 0) return;
    const a = angleTo(f, this.player);
    this.events.push({ type: "release", f, spell: "soul" });
    this.shots.push({ kind: "soul", team: "enemy", x: f.x + Math.cos(a) * 0.8, y: f.y + Math.sin(a) * 0.8, vx: Math.cos(a) * 7, vy: Math.sin(a) * 7, left: 2.6, radius: 0.32, damage: f.def.bolt, by: f });
  }

  /** The ground begins to glow where fire will break out: around the hero, one of them where he is heading. */
  rain(f) {
    const p = this.player, n = f.hp < f.def.hp / 2 ? 7 : 5;
    this.events.push({ type: "release", f, spell: "rain" });
    for (let i = 0; i < n; i++) {
      const a = this.random() * 6.283, r = i === 0 ? 0 : 1.5 + 4 * this.random();
      this.hazards.push({ kind: "ember", x: p.x + (i === 0 ? p.vx * 0.5 : Math.cos(a) * r), y: p.y + (i === 0 ? p.vy * 0.5 : Math.sin(a) * r), t: -0.12 * i, at: 1.25, r: 1.6, by: f });
    }
  }

  blast(x, y, r, h, team) {
    this.events.push({ type: "blast", x, y, r });
    for (const e of this.alive(team === "player" ? "enemy" : "player")) {
      if (Math.hypot(e.x - x, e.y - y) > r + e.radius) continue;
      const again = h.set?.get(e.id) ?? 0;
      if (again > 2) continue;
      h.set?.set(e.id, again + 1);
      this.harm(e, { damage: h.damage * (again ? 0.4 : 1), angle: Math.atan2(e.y - y, e.x - x), force: h.force ?? 4, by: h.by, big: !again, stop: again ? 0 : 0.04, kind: "fire" });
    }
  }

  fly() {
    const p = this.player;
    for (const s of this.shots) {
      s.left -= STEP;
      s.x += s.vx * STEP;
      s.y += s.vy * STEP;
      const wall = this.world.circles.some(([x, y, r, low]) => !low && Math.hypot(s.x - x, s.y - y) < r + 0.1);
      const met = this.alive(s.team === "player" ? "enemy" : "player").filter((e) => Math.hypot(e.x - s.x, e.y - s.y) < e.radius + s.radius && !s.hit?.has(e.id));
      if (s.kind === "fire" && (met.length || wall || s.left <= 0)) { s.left = -1; this.blast(s.x, s.y, 1.35, s, "player"); }
      if (s.kind === "venom") {
        for (const e of met) { s.hit.add(e.id); this.poison(e); this.harm(e, { damage: s.damage, angle: Math.atan2(s.vy, s.vx), force: 3, by: s.by, stop: 0.05, kind: "venom" }); }
      }
      if (s.kind === "soul") {
        if (met.length) { s.left = -1; this.harm(met[0], { damage: s.damage, angle: Math.atan2(s.vy, s.vx), force: 4, by: s.by, stop: 0.06, kind: "soul", big: s.team === "player" }); }
        if (s.left <= 0 || wall) { s.left = -1; this.events.push({ type: "fizzle", x: s.x, y: s.y }); }
      }
      if (s.kind === "crack") for (const e of met) { s.hit.add(e.id); this.harm(e, { damage: s.damage, angle: Math.atan2(s.vy, s.vx), force: 5, by: s.by, stop: 0.05 }); }
    }
    this.shots = this.shots.filter((s) => s.left > 0);
    return p;
  }

  burn() {
    for (const z of this.hazards) {
      z.t += STEP;
      if (z.kind === "frost") {
        z.far = 0.8 + z.t * 14;
        for (const e of this.alive("enemy")) {
          const d = Math.hypot(e.x - z.x, e.y - z.y);
          if (z.hit.has(e.id) || d > z.far + e.radius || d > 9 || Math.abs(wrap(Math.atan2(e.y - z.y, e.x - z.x) - z.yaw)) > 0.42 + e.radius / Math.max(0.6, d)) continue;
          z.hit.add(e.id);
          e.slow = (SPELLS.frost.slow + 1.5 * this.has("winter")) * (e.def.boss ? 0.6 : 1);
          this.harm(e, { damage: SPELLS.frost.damage * (1 + 0.6 * this.has("winter")), angle: z.yaw, force: 2.5, by: this.player, stop: 0.04, kind: "frost" });
        }
        if (z.t > 0.62) z.done = true;
      }
      if (z.kind === "ember" && z.t >= z.at) {
        z.done = true;
        this.blast(z.x, z.y, z.r, { damage: 20, by: null, force: 6 }, "enemy");
      }
    }
    this.hazards = this.hazards.filter((z) => !z.done);
  }

  collect() {
    const p = this.player;
    for (const o of this.orbs) {
      o.age += STEP;
      const d = near(o, p);
      if (o.age < 0.45 || p.hp <= 0) continue;
      if (d < ORB.pull) { const v = (4 + 10 * (1 - d / ORB.pull)) * STEP; o.x += ((p.x - o.x) / (d || 1)) * v; o.y += ((p.y - o.y) / (d || 1)) * v; }
      if (d < 0.6) {
        o.taken = true;
        if (o.kind === "heal") this.heal(ORB.heal); else { p.mana = Math.min(HERO.mana, p.mana + ORB.mana); this.events.push({ type: "mana" }); }
      }
    }
    this.orbs = this.orbs.filter((o) => !o.taken && o.age < ORB.life);
  }

  // ------------------------------------------------------------ minds
  mind(f) {
    if (f.hp <= 0 || OWN.has(f.state)) return {};
    const go = f.def.mind === "mage" ? this.mage(f) : f.def.mind === "demon" ? this.demon(f) : think(this, f);
    return this.around(f, go);
  }

  /** Straight at the hero; when a wall stops that, sideways for a moment. */
  around(f, go) {
    const b = f.brain;
    if (!go.mx && !go.my) return go;
    if (b.seen === undefined || this.time - b.seen.t > 0.45) {
      if (b.seen && f.state === "run" && Math.hypot(f.x - b.seen.x, f.y - b.seen.y) < 0.2 * f.def.speed * (b.pace ?? 1)) { b.detour = this.time + 0.8; b.side = -(b.side ?? 1); }
      b.seen = { t: this.time, x: f.x, y: f.y };
    }
    if (!(b.detour > this.time)) return go;
    const a = Math.atan2(go.my, go.mx) + 1.35 * b.side;
    return { mx: Math.cos(a), my: Math.sin(a) };
  }

  mage(f) {
    const p = this.player, b = f.brain, d = near(f, p), a = angleTo(f, p);
    Object.assign(b, { press: null, face: a, pace: 1 });
    if (p.hp <= 0 || (f.state !== "idle" && f.state !== "run")) return {};
    f.wait -= STEP;
    const busy = this.alive("enemy").filter((e) => e !== f && e.state === "cast").length;
    if (f.wait <= 0 && busy < 1 && d < 12 && d > 2.5) {
      f.wait = f.def.wait * (0.8 + 0.5 * this.random());
      f.yaw = a;
      this.play(f, "cast", "cast");
      f.t = CASTS[f.def.char].begin;
      this.events.push({ type: "cast", f, spell: "soul" });
      return {};
    }
    if (d < 5) return { mx: -Math.cos(a), my: -Math.sin(a) };
    if (d > 9) return { mx: Math.cos(a), my: Math.sin(a) };
    b.pace = 0.5;
    b.turn ??= this.random() < 0.5 ? 1 : -1;
    return { mx: -Math.sin(a) * b.turn, my: Math.cos(a) * b.turn };
  }

  demon(f) {
    const p = this.player, b = f.brain, d = near(f, p), a = angleTo(f, p), low = f.hp / f.def.hp;
    Object.assign(b, { press: null, face: a, pace: low < 0.5 ? 1.25 : 1 });
    if (p.hp <= 0 || (f.state !== "idle" && f.state !== "run")) return {};
    f.wait -= STEP;
    b.calls ??= 0;
    if (low < [0.68, 0.34, -1][b.calls]) {                  // calls for help twice in the fight
      b.calls += 1;
      this.play(f, "roar", "roar");
      f.pause = 2.3;
      for (let i = 0; i < 2 + b.calls; i++) this.coming.push({ type: "skeleton", at: 0.7 + 0.5 * i });
      this.foesLeft += 2 + b.calls;
      this.events.push({ type: "roar", f });
      return {};
    }
    if (f.wait > 0) {                                        // a breath after each blow: the hero's turn
      b.pace = 0.45;
      return d > 3.2 ? { mx: Math.cos(a), my: Math.sin(a) } : {};
    }
    b.rains ??= 0;
    if (d > 5.5 ? this.random() < 0.02 : b.rains > 2 && this.random() < 0.05) {
      b.rains = 0;
      f.yaw = a;
      f.wait = 1.6;
      this.play(f, "cast", "cast");
      f.t = CASTS[f.def.char].begin;
      this.events.push({ type: "cast", f, spell: "rain" });
      return {};
    }
    if (d < 3.1) {
      b.rains += 1;
      f.wait = (low < 0.5 ? 0.9 : 1.35) + 0.5 * this.random();
      this.attack(f, f.def.attacks[this.random() < 0.55 ? 0 : 1]);
      return {};
    }
    return { mx: Math.cos(a), my: Math.sin(a) };
  }

  // ------------------------------------------------------------ between waves, and the end
  checkEnd() {
    if (this.result || !this.area) return;
    if (this.player.hp <= 0) { this.over ??= 1.8; if ((this.over -= STEP) <= 0) this.finish("lose"); return; }
    if (this.phase !== "fight" || this.coming.length || this.fighters.some((f) => f.team === "enemy" && f.hp > 0)) return;
    this.rest = (this.rest ?? 1.7) - STEP;
    if (this.rest > 0) return;
    this.rest = undefined;
    if (this.wave + 1 >= this.area.waves.length) return this.finish("win");
    this.phase = "gift";
    this.offers = this.offer();
    this.events.push({ type: "gift", offers: this.offers });
  }

  offer() {
    const pool = Object.keys(GIFTS), out = [];
    while (out.length < 3) out.push(pool.splice(Math.floor(this.random() * pool.length), 1)[0]);
    return out;
  }

  take(gift) {
    this.gifts[gift] = this.has(gift) + 1;
    if (gift === "bone") { this.most += 25; this.player.def = { ...this.player.def, hp: this.most }; this.heal(25); }
    if (gift === "flask") this.flasks += 2;
    this.heal(12);
    if (this.phase === "gift") { this.phase = "calm"; this.calm = 1.2; }
  }

  carry() { return { hp: Math.min(this.most, this.player.hp + 45), gifts: this.gifts, flasks: Math.max(2, this.flasks), kills: this.killed, seconds: this.before + this.time }; }
}

/** Plays like a decent player: for tests, and to see how hard an area is. skill 0 to 1. */
export function bot(sim, skill = 0.6) {
  const p = sim.player, b = (p.auto ??= { next: 0 });
  if (sim.phase === "gift") return {};
  const foes = sim.alive("enemy").map((e) => ({ e, d: near(p, e) })).sort((x, y) => x.d - y.d), first = foes[0], out = {};
  if (p.hp < sim.most * 0.38 && sim.time > (b.sip ?? 0)) { b.sip = sim.time + 1; out.flask = true; }
  const danger = foes.find(({ e, d }) => e.state === "attack" && d < e.char.clips[e.clip].reach + 0.9 && e.char.clips[e.clip].window && e.char.clips[e.clip].window[0] - e.t < 0.2 && e.t < e.char.clips[e.clip].window[1]);
  const shot = sim.shots.find((s) => s.team === "enemy" && Math.hypot(s.x - p.x, s.y - p.y) < 2.2), ground = sim.hazards.find((z) => z.kind === "ember" && z.t > 0.5 && Math.hypot(z.x - p.x, z.y - p.y) < z.r + 0.5);
  const from = danger?.e ?? shot ?? ground;
  if (from && from !== b.met) { b.met = from; if (sim.random() < skill) { const a = Math.atan2(p.y - from.y, p.x - from.x) + (danger ? 0.8 : shot ? 1.5 : 0); return { ...out, mx: Math.cos(a), my: Math.sin(a), dodge: true }; } }
  if (!first) { const o = sim.orbs[0]; return o ? { ...out, mx: Math.sign(o.x - p.x) * 0.7, my: Math.sign(o.y - p.y) * 0.7 } : out; }
  if (sim.time > b.next) {
    b.next = sim.time + 0.22 + 0.25 * (1 - skill);
    const close = foes.filter((o) => o.d < 2.6).length, ready = (k) => p.mana >= sim.costOf(k) && !(p.waits[k] > 0);
    if (close >= 2 && ready("whirl")) return { ...out, whirl: true };
    if (foes.length >= 3 && first.d > 2 && first.d < 8) { const k = ["frost", "fire", "venom"].find(ready); if (k) return { ...out, [k]: true }; }
    if (first.d < 2) return { ...out, [first.e.state === "hurt" && sim.random() < 0.3 ? "heavy" : "attack"]: true };
  }
  if (first.d > 1.6) { const go = sim.around(p, { mx: Math.cos(angleTo(p, first.e)), my: Math.sin(angleTo(p, first.e)) }); return { ...out, ...go }; }
  return out;
}
