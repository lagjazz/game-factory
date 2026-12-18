// The whole game without pictures: fixed 60 Hz, deterministic, runs in Node for tests and in the browser for play.
import { bladeAt, sweepHits } from "./hit.js";
import { think } from "./ai.js";

export const STEP = 1 / 60;
const BUFFER_S = 0.22;
const COYOTE_S = 0.1;
const IFRAMES = [0.03, 0.38];
const JUMP_SPEED = 11.5;

// Small seeded random, so a test run can be repeated exactly.
export function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function angleTo(a, b) {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

function turn(from, to, most) {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return from + Math.max(-most, Math.min(most, d));
}

export class Sim {
  // game: the checked game.json; chars: {name: baked character JSON}; world: SideWorld or FlatWorld
  constructor(game, chars, world, seed = 1) {
    this.game = game;
    this.chars = chars;
    this.world = world;
    this.random = seeded(seed);
    this.time = 0;
    this.events = [];
    this.fighters = [];
    this.wave = -1;
    this.result = null;
    this.buffer = { action: null, until: 0 };
    this.stats = { hits: 0, hurt: 0, kills: 0, swings: 0, enemyAttackers: new Set() };
    const [x, y = 0] = game.level.start;
    this.player = this.spawn(game.player, x, y, "player");
    if (world.side) for (const e of game.level.enemies) this.spawn(e.fighter, e.x, 0, "enemy");
    else this.nextWave();
    this.total = world.side ? game.level.enemies.length : game.level.waves.flat().length;
  }

  spawn(type, x, y, team) {
    const def = this.game.fighters[type];
    const char = this.chars[def.char];
    const f = {
      id: this.fighters.length, type, team, def, char, x, y, z: 0, vx: 0, vy: 0, vz: 0,
      yaw: team === "player" ? 0 : Math.PI, radius: 0.38, height: char.height * (def.scale ?? 1),
      hp: def.hp, state: "idle", clip: "idle", t: 0, stop: 0, hitIds: new Set(), combo: 0, blade: null,
      onGround: true, air: 0, safe: { x, z: 0 }, push: [0, 0], invuln: 0, cooldown: 0.4 + this.random() * 0.8, flash: 0, brain: {},
    };
    if (this.world.side) f.z = Math.max(0, this.world.groundAt(x));
    if (this.world.side) f.safe.z = f.z;
    this.fighters.push(f);
    this.events.push({ type: "spawn", f });
    return f;
  }

  nextWave() {
    this.wave += 1;
    const wave = this.game.level.waves[this.wave];
    if (!wave) return false;
    for (const e of wave) this.spawn(e.fighter, e.at[0], e.at[1], "enemy");
    this.events.push({ type: "wave", n: this.wave });
    return true;
  }

  alive(team) {
    return this.fighters.filter((f) => f.team === team && f.hp > 0);
  }

  play(f, state, clip) {
    f.state = state;
    f.clip = f.char.clips[clip] ? clip : "idle";
    f.t = 0;
    f.hitIds.clear();
    f.blade = null;
  }

  attack(f, move) {
    f.move = move;
    f.whooshed = false;
    this.play(f, "attack", move.clip);
    const foes = this.alive(f.team === "player" ? "enemy" : "player");
    const aim = foes.map((e) => ({ e, d: Math.hypot(e.x - f.x, e.y - f.y) })).filter((o) => o.d < 3.6).sort((a, b) => a.d - b.d)[0];
    if (aim) f.yaw = this.world.side ? (aim.e.x >= f.x ? 0 : Math.PI) : angleTo(f, aim.e);
    if (f.team === "player") this.stats.swings += 1;
    else this.stats.enemyAttackers.add(f.id);
    this.events.push({ type: f.team === "player" ? "swing" : "telegraph", f, move });
  }

  // input: {mx, my, attack, heavy, dodge, jump}; mx,my is a world direction of length <= 1, the rest true on the press
  step(input) {
    this.events = [];
    if (this.result) input = {};
    this.time += STEP;
    for (const action of ["attack", "heavy", "dodge", "jump"]) if (input[action]) this.buffer = { action, until: this.time + BUFFER_S };
    for (const f of this.fighters) {
      if (f.gone) continue;
      f.flash = Math.max(0, f.flash - STEP);
      f.invuln = Math.max(0, f.invuln - STEP);
      if (f.stop > 0) {
        f.stop -= STEP;
        continue;
      }
      this.stepFighter(f, f === this.player ? input : think(this, f));
    }
    if (!this.world.side) this.separate();
    this.checkEnd();
    return this.events;
  }

  wants(f, action) {
    if (f !== this.player) return f.brain.press === action;
    return this.buffer.action === action && this.buffer.until >= this.time;
  }

  used() {
    this.buffer = { action: null, until: 0 };
  }

  stepFighter(f, input) {
    const clip = f.char.clips[f.clip];
    const before = f.t;
    f.t += STEP;
    f.cooldown -= STEP;
    const busy = f.state === "attack" || f.state === "hurt" || f.state === "dodge" || f.state === "dead";
    if (f.state === "dead") {
      f.vx = f.vy = 0;
      if (f.team === "enemy" && f.t > clip.duration + 2) f.gone = true;
    } else if (!busy || this.canCancel(f, clip)) this.act(f, input, busy);
    if (f.state === "idle" || f.state === "run" || f.state === "jump") this.walk(f, input);
    else this.follow(f, f.char.clips[f.clip], before);
    if (f.state === "attack") this.cut(f, f.char.clips[f.clip]);
    if (busy && f.state !== "dead" && f.t >= f.char.clips[f.clip].duration) this.play(f, "idle", "idle");
    if (this.world.move(f, STEP) === "fell") this.fall(f);
    if (f.onGround) f.air = 0;
    else f.air += STEP;
  }

  canCancel(f, clip) {
    if (f !== this.player || f.state === "hurt") return false;
    if (f.state === "dodge") return f.t > IFRAMES[1];
    const [, end] = clip.window ?? [0, 0];
    return f.state === "attack" && f.t > end + 0.04;
  }

  act(f, input, cancelling) {
    if (this.wants(f, "dodge") && f.onGround) {
      const moving = Math.hypot(input.mx ?? 0, input.my ?? 0) > 0.2;
      if (moving) f.yaw = this.world.side ? (input.mx > 0 ? 0 : Math.PI) : Math.atan2(input.my, input.mx);
      this.play(f, "dodge", "dodge");
      this.events.push({ type: "dodge", f });
      return f === this.player && this.used();
    }
    const heavy = this.wants(f, "heavy") && f.def.heavy;
    if (heavy || this.wants(f, "attack")) {
      const chain = cancelling && f.state === "attack" && f.move !== f.def.heavy ? f.combo + 1 : 0;
      f.combo = chain % f.def.attacks.length;
      const move = heavy ? f.def.heavy : f === this.player ? f.def.attacks[f.combo] : f.brain.move;
      this.attack(f, move);
      return f === this.player && this.used();
    }
    if (this.world.side && f.state !== "attack" && this.wants(f, "jump") && (f.onGround || f.air < COYOTE_S)) {
      f.vz = JUMP_SPEED;
      f.onGround = false;
      f.air = COYOTE_S;
      this.play(f, "jump", "jump");
      this.events.push({ type: "jump", f });
      return f === this.player && this.used();
    }
  }

  walk(f, input) {
    const speed = f.def.speed * (f.brain.pace ?? 1);
    const mx = input.mx ?? 0;
    const my = this.world.side ? 0 : (input.my ?? 0);
    const grip = f.onGround ? 14 : 6;
    const blend = Math.min(1, grip * STEP);
    f.vx += (mx * speed - f.vx) * blend;
    f.vy += (my * speed - f.vy) * blend;
    const moving = Math.hypot(mx, my) > 0.1;
    const face = f.brain.face ?? (moving ? Math.atan2(my, mx) : null);
    if (face !== null) f.yaw = this.world.side ? (Math.cos(face) >= 0 ? 0 : Math.PI) : turn(f.yaw, face, 14 * STEP);
    const want = !f.onGround && f.air > COYOTE_S ? "jump" : moving ? "run" : "idle";
    if (want !== f.state) this.play(f, want, want);
    const clip = f.char.clips[f.clip];
    if (f.t >= clip.duration) f.t = clip.loop ? f.t % clip.duration : clip.duration - 1e-4;
    if (want === "run" && Math.floor(f.t / (clip.duration / 2)) !== Math.floor((f.t - STEP) / (clip.duration / 2))) this.events.push({ type: "step", f });
  }

  // Attacks, rolls and falls travel as far as the animation does.
  follow(f, clip, before) {
    let fx = 0;
    if (clip.root) {
      const i = (t) => clip.root[Math.max(0, Math.min(clip.root.length - 1, Math.round(t * clip.fps)))][0];
      fx = (i(f.t) - i(before)) / STEP;
    }
    if (f.state === "dodge") fx = Math.max(fx, f.t < 0.4 ? f.def.speed * 1.5 : 0);
    if (f.state === "hurt" || f.state === "dead") fx = 0;
    if (f.state === "attack") fx = this.holdBack(f, fx);
    const drag = Math.exp(-7 * STEP);
    f.push = [f.push[0] * drag, f.push[1] * drag];
    f.vx = Math.cos(f.yaw) * fx + f.push[0];
    f.vy = Math.sin(f.yaw) * fx + f.push[1];
  }

  // Do not slide through the person being attacked.
  holdBack(f, fx) {
    for (const e of this.alive(f.team === "player" ? "enemy" : "player")) {
      const dx = e.x - f.x;
      const dy = e.y - f.y;
      const ahead = dx * Math.cos(f.yaw) + dy * Math.sin(f.yaw);
      if (ahead > 0 && Math.hypot(dx, dy) < 1.05) return Math.min(fx, 0);
    }
    return fx;
  }

  // directional flinch: a fighter with hurtClips reacts toward the side it was hit from
  hurtClip(f, incoming) {
    const map = f.def.hurtClips;
    if (!map || this.world.side) return "hurt";
    const rel = Math.atan2(Math.sin(incoming - f.yaw), Math.cos(incoming - f.yaw));
    const pick = Math.abs(rel) > 2.3 ? "back" : rel > 0.7 ? "left" : rel < -0.7 ? "right" : "front";
    const clip = map[pick];
    return clip && f.char.clips[clip] ? clip : "hurt";
  }

  cut(f, clip) {
    if (!clip.window) return;
    const now = bladeAt(f, clip, f.t, this.world.side);
    const [a, b] = clip.window;
    if (!f.whooshed && f.t >= a) {
      f.whooshed = true;
      this.events.push({ type: "whoosh", f, move: f.move });
    }
    if (f.blade && f.t >= a && f.t <= b) {
      for (const e of this.alive(f.team === "player" ? "enemy" : "player")) {
        if (f.hitIds.has(e.id)) continue;
        const point = sweepHits(f.blade, now, e);
        if (!point) continue;
        f.hitIds.add(e.id);
        const dodging = e.state === "dodge" && e.t >= IFRAMES[0] && e.t <= IFRAMES[1];
        if (dodging || e.invuln > 0) this.events.push({ type: "evade", f: e });
        else this.land(f, e, point);
      }
    }
    f.blade = now;
  }

  land(f, e, point) {
    const move = f.move;
    e.hp = Math.max(0, e.hp - move.damage);
    const kill = e.hp <= 0;
    const pause = (move.hitstop ?? 0.07) * (kill ? 1.6 : 1);
    // punch-through freeze: the player never fully stalls in a hitstop, the victim does
    f.stop = f === this.player ? pause * 0.35 : pause;
    e.stop = e === this.player ? pause * 0.35 : pause;
    e.flash = 0.12;
    const angle = this.world.side ? (e.x >= f.x ? 0 : Math.PI) : angleTo(f, e);
    const force = move.knock ?? 4;
    e.push = [Math.cos(angle) * force, Math.sin(angle) * force];
    const tough = e.def.armor && e.state === "attack" && !kill && move !== f.def.heavy;
    if (!tough) {
      const clip = kill ? "death" : this.hurtClip(e, angle + Math.PI);
      e.yaw = angle + Math.PI;
      if (this.world.side) e.yaw = Math.cos(e.yaw) >= 0 ? 0 : Math.PI;
      this.play(e, kill ? "dead" : "hurt", clip);
    }
    if (e === this.player) {
      e.invuln = 0.7;
      this.stats.hurt += 1;
    } else this.stats.hits += 1;
    if (kill && e.team === "enemy") {
      this.stats.kills += 1;
      this.player.hp = Math.min(this.player.def.hp, this.player.hp + (this.game.level.healOnKill ?? 0));
    }
    this.events.push({ type: "hit", f, e, point, angle, move, kill, damage: move.damage });
    if (kill) this.events.push({ type: "death", f: e });
  }

  fall(f) {
    if (f !== this.player) {
      f.hp = 0;
      f.gone = true;
      this.stats.kills += 1;
      return;
    }
    f.hp = Math.max(0, f.hp - 20);
    const back = f.safe;
    Object.assign(f, { x: back.x - Math.sign(Math.cos(f.yaw)) * 0.8, z: back.z, vx: 0, vz: 0, invuln: 1 });
    if (this.world.groundAt(f.x) === -Infinity) f.x = back.x;
    this.play(f, f.hp > 0 ? "hurt" : "dead", f.hp > 0 ? "hurt" : "death");
    this.stats.hurt += 1;
    this.events.push({ type: "fell", f });
  }

  separate() {
    const up = this.fighters.filter((f) => f.hp > 0);
    for (let i = 0; i < up.length; i++)
      for (let j = i + 1; j < up.length; j++) {
        const a = up[i];
        const b = up[j];
        if (a.state === "dodge" || b.state === "dodge") continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1e-3;
        const over = a.radius + b.radius + 0.1 - d;
        if (over <= 0) continue;
        a.x -= (dx / d) * over * 0.5;
        a.y -= (dy / d) * over * 0.5;
        b.x += (dx / d) * over * 0.5;
        b.y += (dy / d) * over * 0.5;
      }
  }

  checkEnd() {
    if (this.result) return;
    if (this.player.hp <= 0) this.finish("lose");
    else if (this.world.side) {
      if (this.player.x >= this.game.level.goal && this.alive("enemy").length === 0) this.finish("win");
    } else if (this.alive("enemy").length === 0 && !this.nextWave()) this.finish("win");
  }

  finish(result) {
    this.result = result;
    this.events.push({ type: result });
  }
}
