// The fight without pictures: fixed 60 Hz, repeatable, runs in Node for tests and in the browser for play. Built on the
// shared rules (core/sim.js): blows land where the blade really passes; here are spells, foes with minds, gifts and waves.
// x right, y away from the viewer (the pictures' -z).
import { think } from "../../../core/ai.js";
import { angleTo, Sim, STEP } from "../../../core/sim.js";
import { CASTS, ELEMENT, FIRST, FLASK, FOES, GIFTS, GREAT, HERO, ORB, SPELLS } from "./rules.js";

export { STEP };
const OWN = new Set(["cast", "rise", "roar"]);           // states only this game has
const ACTIONS = ["attack", "heavy", "dodge", "s1", "s2", "s3", "s4", "great"];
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
    this.known = [...(carry.known ?? FIRST)];
    this.slots = [...(carry.slots ?? FIRST)];
    this.charge = carry.charge ?? 0;
    this.still = 0;
    this.hot = () => false;                                // and where the melt is
    this.wet = () => false;                                // play.js knows where the puddles are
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
      if (q.x < x0 + 1 || q.x > x1 - 1 || q.y < y0 + 1 || q.y > y1 - 1 || this.hot(q.x, q.y)) continue;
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
    f.height = f.char.height * (def.scale ?? 1);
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
    this.still = Math.max(0, this.still - STEP);
    if (!this.still) for (const c of this.coming) c.at -= STEP;
    while (this.coming[0]?.at <= 0 && this.alive("enemy").length < 9) this.arrive(this.coming.shift().type);
    for (const f of [...this.fighters]) {
      if (f.gone) continue;
      f.flash = Math.max(0, f.flash - STEP);
      f.invuln = Math.max(0, f.invuln - STEP);
      this.suffer(f);
      if (f.stop > 0) { f.stop -= STEP; continue; }
      if (this.still && f !== p) continue;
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
    if (f.state === "roar" && f.let && f.t >= f.let) { f.let = 0; this.wield(f); }
    const clip = f.char.clips[f.clip];
    if (f.state === "roar" && clip.loop) f.t = Math.min(f.t, clip.duration - 1e-3);
    this.world.move(f, STEP);
  }

  canCancel(f, clip) { return f.state === "cast" ? false : super.canCancel(f, clip); }

  act(f, input, cancelling) {
    if (f !== this.player) return super.act(f, input, cancelling);
    if (this.wants(f, "great")) {
      this.used();
      if (this.charge < GREAT.full) return this.events.push({ type: "deny", spell: "great" });
      this.charge = 0;
      f.invuln = 4;
      return this.begin(f, "great");
    }
    const spell = this.slots.find((k, i) => k && this.wants(f, `s${i + 1}`));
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
    this.begin(f, spell);
  }

  begin(f, spell) {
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
      for (const s of this.shots) if (s.team === "enemy" && (s.kind === "soul" || (s.kind === "blade" && !(s.wait > 0))) && Math.hypot(s.x - f.x, s.y - f.y) < 2.1 && Math.abs(wrap(Math.atan2(s.y - f.y, s.x - f.x) - f.yaw)) < 1.5) {
        const home = s.by.hp > 0 ? angleTo(s, s.by) : f.yaw;
        Object.assign(s, { team: "player", vx: Math.cos(home) * 16, vy: Math.sin(home) * 16, damage: 45, left: 1.5, by: f });
        this.events.push({ type: "parry", x: s.x, y: s.y, f });
      }
    }
    if (f.move?.slam && w && !f.slammed && f.t >= w[1]) this.slam(f);
  }

  /** What a heavy blow does when it reaches the ground. */
  slam(f) {
    f.slammed = true;
    const how = f.move.slam, reach = Math.min(2.8, (f.char.clips[f.clip].reach ?? 2) * 0.75), x = f.x + Math.cos(f.yaw) * reach, y = f.y + Math.sin(f.yaw) * reach, p = this.player, low = f.hp < f.def.hp / 2;
    this.events.push({ type: "slam", x, y, f, how });
    if (Math.hypot(p.x - x, p.y - y) < 2.5) this.harm(p, { damage: f.move.damage * 0.7, angle: Math.atan2(p.y - y, p.x - x), force: 9, by: f, big: true, stop: 0.1 });
    if (how === "cracks") for (const a of low ? [-0.5, -0.17, 0.17, 0.5] : [-0.35, 0, 0.35]) this.crack(f, x, y, f.yaw + a);
    if (how === "spikes") for (const a of low ? [-0.6, 0, 0.6] : [0]) this.hazards.push({ kind: "spikes", team: "enemy", by: f, x, y, yaw: f.yaw + a, t: 0, row: 0, hit: new Set() });
    if (how === "ring" && low) for (let i = 0; i < 6; i++) this.crack(f, x, y, (i / 6) * 6.283);
  }

  crack(f, x, y, yaw) { this.shots.push({ kind: "crack", team: "enemy", x, y, vx: Math.cos(yaw) * 8.5, vy: Math.sin(yaw) * 8.5, left: 1.15, radius: 0.55, damage: 15, by: f, hit: new Set() }); }

  play(f, state, clip) {
    super.play(f, state, clip);
    f.slammed = false;
    if (state !== "roar") f.let = 0;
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
    const damage = Math.max(1, Math.round(h.damage * (hero || h.echo ? 1 : this.react(e, h))));
    if (!hero) this.share[h.kind === "sword" ? "sword" : "spell"] += Math.min(e.hp, damage);
    e.hp = Math.max(0, e.hp - damage);
    const kill = e.hp <= 0, pause = (h.stop ?? 0) * (kill ? 1.5 : 1);
    if (h.by && pause) h.by.stop = Math.max(h.by.stop, h.by === this.player ? pause * 0.4 : pause * 0.7);
    if (pause) e.stop = Math.max(e.stop, hero ? pause * 0.4 : pause);
    e.flash = 0.12;
    e.awake = true;
    if (!hero && h.by === this.player) this.charge = Math.min(GREAT.full, this.charge + (h.kind === "great" ? 0 : damage * 0.1));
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
    if (hero && h.soft) this.stats.hurt += 0; else if (hero) { e.invuln = 0.75; this.stats.hurt += 1; this.combo.n = 0; } else {
      this.stats.hits += 1;
      if (!h.soft) this.combo = { n: this.time < this.combo.until ? this.combo.n + 1 : 1, until: this.time + 2.5 };
    }
    this.events.push({ type: "hit", f: h.by, e, point: h.point ?? [e.x, e.y, e.height * 0.6], angle: h.angle, move: h.by?.move, kill, damage, crit: h.crit, big: h.big, soft: h.soft, kind: h.kind });
    if (kill) this.fell(e);
    return true;
  }

  /** Two elements on one body do more than each alone. -> how much harder this blow is */
  react(e, h) {
    const now = ELEMENT[h.kind], cold = e.slow > 0, sick = e.venom > 0;
    const spread = (r, damage, kind, more) => { for (const o of this.alive("enemy")) if (o !== e && near(o, e) < r + o.radius) { more?.(o); this.harm(o, { damage, angle: angleTo(e, o), force: 5, by: this.player, kind, echo: true, stop: 0.03 }); } };
    if (now === "volt" && cold) { e.slow = 0; this.events.push({ type: "react", how: "shatter", x: e.x, y: e.y }); spread(2.8, 24, "spikes"); return 1.7; }
    if (now === "fire" && sick) { e.venom = 0; this.events.push({ type: "react", how: "toxic", x: e.x, y: e.y }); spread(3, 22, "venom", (o) => this.poison(o)); return 1.6; }
    if (now === "fire" && cold) { e.slow = 0; this.events.push({ type: "react", how: "steam", x: e.x, y: e.y }); spread(2.6, 12, "fire"); return 1.5; }
    return 1;
  }

  fell(e) {
    this.events.push({ type: "death", f: e });
    if (e === this.player) return;
    this.stats.kills += 1;
    this.killed += 1;
    this.foesLeft -= 1;
    this.heal(5 * this.has("blood"), true);
    if (e.def.leaves === "pool") for (let i = 0; i < 3; i++) this.hazards.push({ kind: "pool", team: "enemy", x: e.x + 0.9 * Math.cos(e.yaw + i * 2.1), y: e.y + 0.9 * Math.sin(e.yaw + i * 2.1), t: 0, due: 0.7 });
    if (e.def.leaves === "ember") this.hazards.push({ kind: "ember", x: e.x, y: e.y, t: 0, at: 1.5, r: 2, by: e });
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
    if (f.hp > 0 && (f === this.player ? !(f.state === "dodge" && f.t < 0.6) : f.state === "hurt" && !f.def.boss) && this.hot(f.x, f.y)) {      // foes know their way: only one knocked into it burns
      f.burn = (f.burn ?? 0.3) + STEP;
      if (f.burn >= 0.4) { f.burn -= 0.4; const e = f.invuln; f.invuln = 0; this.harm(f, { damage: f === this.player ? 6 : 9, angle: 0, soft: true, kind: "melt", by: null }); f.invuln = e; }
    }
    if (!(f.venom > 0) || f.hp <= 0) return;
    f.venom -= STEP;
    f.sting = (f.sting ?? 0) + STEP;
    if (f.sting >= 0.5) { f.sting -= 0.5; this.harm(f, { damage: SPELLS.venom.each / 2 + 1, angle: f.yaw + Math.PI, soft: true, kind: "venom", by: null }); }
  }

  // ------------------------------------------------------------ spells
  release(f) {
    if (f !== this.player) return this.wield(f);
    const s = f.spell, foe = this.aim(f), a = foe ? angleTo(f, foe) : f.yaw;
    f.yaw = a;
    this.events.push({ type: "release", f, spell: s });
    if (s === "fire") {
      const n = 5 + 2 * this.has("ember"), set = new Map(), damage = SPELLS.fire.damage * (1 + 0.15 * this.has("ember"));
      for (let i = 0; i < n; i++) { const b = a + (i - (n - 1) / 2) * 0.15; this.shots.push({ kind: "fire", team: "player", x: f.x + Math.cos(b) * 0.7, y: f.y + Math.sin(b) * 0.7, vx: Math.cos(b) * 15, vy: Math.sin(b) * 15, left: foe ? Math.min(0.75, Math.max(0.22, near(f, foe) / 15 + 0.05)) : 0.55, radius: 0.3, damage, by: f, set }); }
    }
    const to = foe ?? { x: f.x + Math.cos(a) * 5, y: f.y + Math.sin(a) * 5 };
    if (s === "chain") this.leap(f, foe, a);
    if (s === "spikes") this.hazards.push({ kind: "spikes", x: f.x, y: f.y, yaw: a, t: 0, row: 0, hit: new Set() });
    if (s === "blades") for (let i = 0; i < SPELLS.blades.many; i++) this.shots.push({ kind: "blade", team: "player", x: f.x, y: f.y, vx: 0, vy: 0, i, wait: 0.5 + 0.08 * i, left: 1.6, radius: 0.35, damage: SPELLS.blades.damage * this.sword(), by: f });
    if (s === "hole") this.hazards.push({ kind: "hole", x: f.x + Math.cos(a) * Math.min(6, near(f, to)), y: f.y + Math.sin(a) * Math.min(6, near(f, to)), t: 0, due: 0 });
    if (s === "phoenix") this.shots.push({ kind: "phoenix", team: "player", x: f.x - Math.cos(a) * 3, y: f.y - Math.sin(a) * 3, vx: Math.cos(a) * 10.5, vy: Math.sin(a) * 10.5, left: 1.9, radius: 1.75, damage: SPELLS.phoenix.damage, by: f, hit: new Set() });
    if (s === "star") for (let i = 0; i < 4; i++) { const b = this.random() * 6.283, r = i ? 2 + 2 * this.random() : 0; this.hazards.push({ kind: "star", x: to.x + Math.cos(b) * r, y: to.y + Math.sin(b) * r, t: -0.17 * i, at: 0.95, big: i ? 0.45 : 1, by: f }); }
    if (s === "still") { this.still = SPELLS.still.seconds; this.events.push({ type: "still", x: f.x, y: f.y, seconds: this.still }); }
    if (s === "great") this.hazards.push({ kind: "bell", x: f.x, y: f.y, t: 0, n: 0 });
    if (s === "frost") this.hazards.push({ kind: "frost", x: f.x, y: f.y, yaw: a, t: 0, hit: new Set() });
    if (s === "venom") this.shots.push({ kind: "venom", team: "player", x: f.x, y: f.y, vx: Math.cos(a) * 24, vy: Math.sin(a) * 24, left: 0.6, radius: 0.55, damage: SPELLS.venom.damage, by: f, hit: new Set() });
  }

  /** Lightning from body to body; standing water carries it further. */
  leap(f, first, a) {
    const S = SPELLS.chain, path = [{ x: f.x, y: f.y }], met = new Set();
    let at = first && near(f, first) < 9 ? first : null, left = S.hops, from = f, wetly = false;
    if (!at) path.push({ x: f.x + Math.cos(a) * 5, y: f.y + Math.sin(a) * 5 });
    while (at && left-- > 0) {
      met.add(at.id);
      path.push({ x: at.x, y: at.y, high: at.height });
      if (!wetly && this.wet(at.x, at.y)) { wetly = true; left += 2; }
      this.harm(at, { damage: S.damage * (path.length < 3 ? 1.25 : 1), angle: angleTo(from, at), force: 3, by: f, stop: 0.05, kind: "chain", big: path.length < 3 });
      from = at;
      at = this.alive("enemy").filter((e) => !met.has(e.id) && near(e, from) < S.far * (wetly ? 1.5 : 1)).sort((p, q) => near(p, from) - near(q, from))[0];
    }
    this.events.push({ type: "chain", path, wet: wetly });
  }

  soul(f, turn = 0, speed = 7) {
    if (this.player.hp <= 0) return;
    const a = angleTo(f, this.player) + turn;
    this.shots.push({ kind: "soul", team: "enemy", x: f.x + Math.cos(a) * 0.8, y: f.y + Math.sin(a) * 0.8, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, left: 2.6, radius: 0.32, damage: f.def.bolt ?? 16, by: f });
  }

  /** What a foe's raised hands let go: the same magic as the hero's, slower, and seen coming. */
  wield(f) {
    const p = this.player, a = angleTo(f, p), low = f.hp < f.def.hp / 2, s = f.spell ?? "soul", E = { team: "enemy", by: f };
    if (p.hp <= 0) return;
    this.events.push({ type: "release", f, spell: s });
    if (s === "soul") { const n = f.def.volley ?? 1; for (let i = 0; i < n; i++) this.soul(f, (i - (n - 1) / 2) * 0.24); }
    if (s === "souls") { const n = low ? 16 : 11; for (let i = 0; i < n; i++) this.soul(f, (i / n) * 6.283, 5.6); }
    if (s === "rain") this.rain(f);
    if (s === "spit") for (let i = 0; i < (low ? 7 : 5); i++) { const b = a + (i - (low ? 3 : 2)) * 0.26; this.shots.push({ kind: "spit", ...E, x: f.x + Math.cos(b) * 1.8, y: f.y + Math.sin(b) * 1.8, vx: Math.cos(b) * 8, vy: Math.sin(b) * 8, left: 1.6, radius: 0.45, damage: 15 }); }
    if (s === "spears") for (let i = 0; i < (low ? 7 : 5); i++) this.crack(f, f.x + Math.cos(a) * 1.4, f.y + Math.sin(a) * 1.4, a + (i - (low ? 3 : 2)) * 0.3);
    if (s === "frost") this.hazards.push({ kind: "frost", ...E, x: f.x, y: f.y, yaw: a, t: 0, hit: new Set() });
    if (s === "spikes") for (const b of low ? [-0.5, 0, 0.5] : [-0.22, 0.22]) this.hazards.push({ kind: "spikes", ...E, x: f.x, y: f.y, yaw: a + b, t: 0, row: 0, hit: new Set() });
    if (s === "blades") for (let i = 0; i < 8; i++) this.shots.push({ kind: "blade", ...E, x: f.x, y: f.y, vx: 0, vy: 0, i, wait: 0.7 + 0.22 * i, left: 1.5, radius: 0.3, damage: 13 });
    if (s === "phoenix") for (const b of low ? [-0.35, 0.35] : [0]) this.shots.push({ kind: "phoenix", ...E, x: f.x + Math.cos(a + b) * 1.5, y: f.y + Math.sin(a + b) * 1.5, vx: Math.cos(a + b) * 8.5, vy: Math.sin(a + b) * 8.5, left: 1.9, radius: 1.5, damage: 28, hit: new Set() });
    if (s === "stars") for (let i = 0; i < (low ? 8 : 6); i++) { const b = this.random() * 6.283, r = i ? 1.5 + 4.5 * this.random() : 0; this.hazards.push({ kind: "star", ...E, x: p.x + Math.cos(b) * r, y: p.y + Math.sin(b) * r, t: -0.28 * i, at: 1.35, big: 0.45 }); }
  }

  /** The ground begins to glow where fire will break out: around the hero, one of them where he is heading. */
  rain(f) {
    const p = this.player, n = f.hp < f.def.hp / 2 ? 7 : 5;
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
      if (this.still && s.team === "enemy") continue;
      if (s.wait > 0) {                                    // a sword of light still circling
        s.wait -= STEP;
        const a = this.time * 5 + (s.i / SPELLS.blades.many) * 6.283, o = s.by, wide = o === p ? 1.15 : 2.1;
        if (o.hp <= 0) { s.left = -1; s.wait = 0; continue; }
        s.x = o.x + Math.cos(a) * wide; s.y = o.y + Math.sin(a) * wide;
        if (s.wait <= 0 && o !== p) { const b = angleTo(s, p); s.vx = Math.cos(b) * 13; s.vy = Math.sin(b) * 13; this.events.push({ type: "fling", x: s.x, y: s.y }); }
        else if (s.wait <= 0) { const foes = this.alive("enemy").filter((e) => near(e, p) < 12).sort((x, y) => near(x, p) - near(y, p)); s.aim = foes[s.i % Math.max(1, Math.min(4, foes.length))]; const b = s.aim ? angleTo(s, s.aim) : p.yaw + (s.i - 3.5) * 0.12; s.vx = Math.cos(b) * 21; s.vy = Math.sin(b) * 21; this.events.push({ type: "fling", x: s.x, y: s.y }); }
        continue;
      }
      if (s.kind === "blade" && s.aim?.hp > 0) { const b = angleTo(s, s.aim); s.vx = Math.cos(b) * 23; s.vy = Math.sin(b) * 23; }
      s.left -= STEP;
      s.x += s.vx * STEP;
      s.y += s.vy * STEP;
      const wall = this.world.circles.some(([x, y, r, low]) => !low && Math.hypot(s.x - x, s.y - y) < r + 0.1);
      const met = this.alive(s.team === "player" ? "enemy" : "player").filter((e) => Math.hypot(e.x - s.x, e.y - s.y) < e.radius + s.radius && !s.hit?.has(e.id));
      if (s.kind === "fire" && (met.length || wall || s.left <= 0)) { s.left = -1; this.blast(s.x, s.y, 1.35, s, "player"); }
      if (s.kind === "venom") {
        for (const e of met) { s.hit.add(e.id); this.poison(e); this.harm(e, { damage: s.damage, angle: Math.atan2(s.vy, s.vx), force: 3, by: s.by, stop: 0.05, kind: "venom" }); }
      }
      if (s.kind === "blade" && (met.length || wall)) { s.left = -1; this.events.push({ type: "stab", x: s.x, y: s.y }); if (met[0]) this.harm(met[0], { damage: s.damage, angle: Math.atan2(s.vy, s.vx), force: 2.5, by: s.by, stop: 0.03, kind: "blades" }); }
      if (s.kind === "phoenix") for (const e of met) { s.hit.add(e.id); this.harm(e, { damage: s.damage, angle: Math.atan2(e.y - s.y, e.x - s.x), force: 7, by: s.by, stop: 0.06, kind: "phoenix", big: true }); }
      if (s.kind === "spit") {
        if (met.length) { s.left = -1; this.harm(met[0], { damage: s.damage, angle: Math.atan2(s.vy, s.vx), force: 3, by: s.by, stop: 0.04, kind: "venom" }); }
        if (s.left <= 0 || wall) { s.left = -1; this.events.push({ type: "splash", x: s.x, y: s.y }); this.hazards.push({ kind: "pool", team: "enemy", x: s.x, y: s.y, t: 0, due: 0.4 }); }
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
      if (this.still && (z.kind === "ember" || z.team === "enemy")) continue;
      z.t += STEP;
      this.greater(z);
      if (z.kind === "frost") {
        const bad = z.team === "enemy";
        z.far = 0.8 + z.t * (bad ? 10 : 14);
        for (const e of this.alive(bad ? "player" : "enemy")) {
          const d = Math.hypot(e.x - z.x, e.y - z.y);
          if (z.hit.has(e.id) || d > z.far + e.radius || d > 9 || Math.abs(wrap(Math.atan2(e.y - z.y, e.x - z.x) - z.yaw)) > 0.42 + e.radius / Math.max(0.6, d)) continue;
          z.hit.add(e.id);
          if (this.harm(e, { damage: bad ? 20 : SPELLS.frost.damage * (1 + 0.6 * this.has("winter")), angle: z.yaw, force: 2.5, by: bad ? z.by : this.player, stop: 0.04, kind: "frost" })) e.slow = bad ? 1.4 : (SPELLS.frost.slow + 1.5 * this.has("winter")) * (e.def.boss ? 0.6 : 1);
        }
        if (z.t > (bad ? 0.85 : 0.62)) z.done = true;
      }
      if (z.kind === "ember" && z.t >= z.at) {
        z.done = true;
        this.blast(z.x, z.y, z.r, { damage: 20, by: null, force: 6 }, "enemy");
      }
    }
    this.hazards = this.hazards.filter((z) => !z.done);
  }

  /** The new ones that last: spikes, the hole, falling stars, the bell. */
  greater(z) {
    const p = this.player, bad = z.team === "enemy", foes = () => this.alive(bad ? "player" : "enemy");
    if (z.kind === "pool") {                               // slime that lies a while and bites whoever stands in it
      if ((z.due -= STEP) <= 0) { z.due = 0.5; for (const e of foes()) if (Math.hypot(e.x - z.x, e.y - z.y) < 1.25 && !(e.state === "dodge" && e.t < 0.5)) this.harm(e, { damage: 4, angle: 0, soft: true, kind: "venom", by: null }); }
      z.done = z.t > 3.5;
    }
    if (z.kind === "spikes") {
      while (z.row < 11 && z.t >= z.row * (bad ? 0.075 : 0.045)) {
        const far = 1.2 + z.row * 0.78, x = z.x + Math.cos(z.yaw) * far, y = z.y + Math.sin(z.yaw) * far, wide = 0.65 + z.row * 0.1;
        z.row += 1;
        this.events.push({ type: "spike", x, y, yaw: z.yaw, wide, row: z.row, bad });
        for (const e of foes()) if (!z.hit.has(e.id) && Math.hypot(e.x - x, e.y - y) < wide + e.radius) { z.hit.add(e.id); if (!bad) e.slow = Math.max(e.slow ?? 0, SPELLS.spikes.slow * (e.def.boss ? 0.6 : 1)); this.harm(e, { damage: bad ? 24 : SPELLS.spikes.damage * (1 + 0.3 * this.has("winter")), angle: z.yaw, force: 4, by: bad ? z.by : p, stop: 0.07, kind: "spikes", big: true }); }
      }
      z.done = z.row >= 11;
    }
    if (z.kind === "hole") {
      const S = SPELLS.hole, k = Math.min(1, z.t / 0.4);
      for (const e of foes()) {
        const d = Math.hypot(e.x - z.x, e.y - z.y);
        if (d > S.reach || d < 0.35) continue;
        const v = ((k * 5.2 * (1 - d / S.reach) + 1.2) / (e.def.boss ? 6 : e.def.poise ? 2.2 : 1)) * STEP;
        e.x += ((z.x - e.x) / d) * v; e.y += ((z.y - e.y) / d) * v;
      }
      if ((z.due -= STEP) <= 0) { z.due = 0.3; for (const e of foes()) if (Math.hypot(e.x - z.x, e.y - z.y) < 1.9 + e.radius) this.harm(e, { damage: S.damage, angle: Math.atan2(z.y - e.y, z.x - e.x), by: p, force: 1, kind: "hole", stop: 0 }); }
      if (z.t >= S.seconds) { z.done = true; this.events.push({ type: "collapse", x: z.x, y: z.y }); for (const e of foes()) if (Math.hypot(e.x - z.x, e.y - z.y) < 3.6 + e.radius) this.harm(e, { damage: S.end, angle: Math.atan2(e.y - z.y, e.x - z.x), force: 9, by: p, stop: 0.12, kind: "hole", big: true }); }
    }
    if (z.kind === "star" && z.t >= z.at) {
      z.done = true;
      this.events.push({ type: "star", x: z.x, y: z.y, big: z.big });
      const r = bad ? 1.7 : 1.3 + 2.1 * z.big;
      for (const e of foes()) if (Math.hypot(e.x - z.x, e.y - z.y) < r + e.radius) this.harm(e, { damage: bad ? 24 : SPELLS.star.damage * z.big, angle: Math.atan2(e.y - z.y, e.x - z.x), force: 8, by: bad ? null : p, stop: 0.1 * z.big, kind: "star", big: true });
    }
    if (z.kind === "bell") {
      z.x = p.x; z.y = p.y;
      if (z.n < GREAT.tolls && z.t >= 0.75 + z.n * 0.85) {
        z.n += 1;
        this.events.push({ type: "toll", x: z.x, y: z.y, n: z.n });
        this.shots = this.shots.filter((s) => s.team === "player");
        this.hazards = this.hazards.filter((q) => q.kind !== "ember" && q.team !== "enemy");
        for (const e of foes()) if (near(e, p) < 15) this.harm(e, { damage: GREAT.damage * (0.8 + 0.2 * z.n), angle: angleTo(p, e), force: 6, by: p, stop: 0.08, kind: "great", big: true });
      }
      z.done = z.t > 0.75 + GREAT.tolls * 0.85;
    }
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
    const go = f.def.mind === "mage" ? this.mage(f) : f.def.mind === "master" ? this.master(f) : this.pack(f);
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

  /** The shared mind of the common ones; those that can leap do it from further off. */
  pack(f) {
    const b = f.brain, d = near(f, this.player), leap = f.def.attacks.find((m) => m.far);
    if (leap && f.cooldown <= 0 && (f.state === "idle" || f.state === "run") && d > 2.6 && d < leap.far + 0.6 && this.player.hp > 0 && this.alive("enemy").filter((e) => e !== f && e.state === "attack").length < this.game.level.maxAttackers && this.random() < 0.02) {
      f.cooldown = f.def.cooldown * (1 + 0.6 * this.random());
      f.yaw = angleTo(f, this.player);
      this.attack(f, leap);
      return {};
    }
    if (b.move?.far) b.move = f.def.attacks[0];
    return think(this, f);
  }

  /** Begins a foe's own spell: with its casting clip, or with whatever it roars with. */
  send(f, spell) {
    const cast = CASTS[f.def.char];
    f.spell = spell;
    if (cast) { this.play(f, "cast", "cast"); f.t = cast.begin; } else { this.play(f, "roar", f.char.clips.cast ? "cast" : "roar"); f.t = 0; f.pause = 1.7; f.let = 0.95; }
    this.events.push({ type: "cast", f, spell });
  }

  /** A master: closes in, strikes, leaves a breath for the answer; from afar his magic; calls for help twice. */
  master(f) {
    const p = this.player, b = f.brain, D = f.def, d = near(f, p) - 0.4, a = angleTo(f, p), low = f.hp / D.hp;
    Object.assign(b, { press: null, face: a, pace: low < 0.5 ? 1.25 : 1 });
    if (p.hp <= 0 || (f.state !== "idle" && f.state !== "run")) return {};
    f.wait -= STEP;
    b.calls ??= 0;
    if (low < [0.68, 0.34, -1][b.calls]) {
      b.calls += 1;
      this.play(f, "roar", f.char.clips.roar ? "roar" : "idle");
      f.pause = Math.min(2.4, f.char.clips.roar?.duration ?? 1.2);
      const [type, n] = D.calls, many = n + b.calls - 1;
      for (let i = 0; i < many; i++) this.coming.push({ type, at: 0.7 + 0.5 * i });
      this.foesLeft += many;
      this.events.push({ type: "roar", f });
      return {};
    }
    if (f.wait > 0) {                                        // a breath after each blow: the hero's turn
      b.pace = 0.45;
      return d > D.near ? { mx: Math.cos(a), my: Math.sin(a) } : {};
    }
    b.blows ??= 0;
    if (d > D.near + 2 ? this.random() < 0.022 : b.blows > 2 && this.random() < 0.05) {
      b.blows = 0;
      b.turn = ((b.turn ?? -1) + 1) % D.far.length;
      const s = D.far[b.turn];
      f.yaw = a;
      f.wait = D.breath + 0.3;
      if (s === "leap") { if (d < 7) this.attack(f, D.attacks.find((m) => m.far)); return {}; }
      this.send(f, s);
      return {};
    }
    if (d < D.near) {
      b.blows += 1;
      f.wait = (low < 0.5 ? 0.68 : 1) * D.breath + 0.5 * this.random();
      const near_ = D.attacks.filter((m) => !m.far);
      this.attack(f, near_[Math.floor(this.random() * near_.length)]);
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
    if (this.wave + 1 >= this.area.waves.length) {
      const s = this.area.shard;
      if (s && !this.known.includes(s)) { this.known.push(s); this.learned = s; }
      return this.finish("win");
    }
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

  carry() { return { known: this.known, slots: this.slots, charge: this.charge, hp: Math.min(this.most, this.player.hp + 45), gifts: this.gifts, flasks: Math.max(2, this.flasks), kills: this.killed, seconds: this.before + this.time }; }
}

/** Plays like a decent player: for tests, and to see how hard an area is. skill 0 to 1. */
export function bot(sim, skill = 0.6) {
  const p = sim.player, b = (p.auto ??= { next: 0 });
  if (sim.phase === "gift") return {};
  const foes = sim.alive("enemy").map((e) => ({ e, d: near(p, e) })).sort((x, y) => x.d - y.d), first = foes[0], out = {};
  if (p.hp < sim.most * 0.38 && sim.time > (b.sip ?? 0)) { b.sip = sim.time + 1; out.flask = true; }
  const danger = foes.find(({ e, d }) => e.state === "attack" && d < e.char.clips[e.clip].reach + 0.9 && e.char.clips[e.clip].window && e.char.clips[e.clip].window[0] - e.t < 0.2 && e.t < e.char.clips[e.clip].window[1]);
  const shot = sim.shots.find((s) => s.team === "enemy" && Math.hypot(s.x - p.x, s.y - p.y) < 2.2), ground = sim.hazards.find((z) => (z.kind === "ember" || (z.kind === "star" && z.team === "enemy")) && z.t > 0.6 && Math.hypot(z.x - p.x, z.y - p.y) < (z.r ?? 1.7) + 0.5) ?? sim.hazards.find((z) => z.kind === "pool" && Math.hypot(z.x - p.x, z.y - p.y) < 1.2);
  const from = danger?.e ?? shot ?? ground;
  if (from && from !== b.met) { b.met = from; if (sim.random() < skill) { const a = Math.atan2(p.y - from.y, p.x - from.x) + (danger ? 0.8 : shot ? 1.5 : 0); return { ...out, mx: Math.cos(a), my: Math.sin(a), dodge: true }; } }
  if (!first) { const o = sim.orbs[0]; return o ? { ...out, mx: Math.sign(o.x - p.x) * 0.7, my: Math.sign(o.y - p.y) * 0.7 } : out; }
  if (sim.time > b.next) {
    b.next = sim.time + 0.22 + 0.25 * (1 - skill);
    const close = foes.filter((o) => o.d < 2.6).length, ready = (k) => sim.slots.includes(k) && p.mana >= sim.costOf(k) && !(p.waits[k] > 0), slot = (k) => `s${sim.slots.indexOf(k) + 1}`;
    if (sim.charge >= GREAT.full && (foes.length > 3 || first.e.def.boss)) return { ...out, great: true };
    if (close >= 2 && ready("whirl")) return { ...out, [slot("whirl")]: true };
    if ((foes.length >= 3 || first.e.def.boss) && first.d > 1.4 && first.d < 8) { const k = ["hole", "star", "still", "spikes", "chain", "frost", "phoenix", "blades", "fire", "venom"].find(ready); if (k) return { ...out, [slot(k)]: true }; }
    if (first.d < 2) return { ...out, [first.e.state === "hurt" && sim.random() < 0.3 ? "heavy" : "attack"]: true };
  }
  if (first.d > 1.6) { const go = sim.around(p, { mx: Math.cos(angleTo(p, first.e)), my: Math.sin(angleTo(p, first.e)) }); return { ...out, ...go }; }
  return out;
}
