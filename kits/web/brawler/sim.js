// The fight, 60 steps a second, the same every time for the same seed (kits/web/brawler). Pure: no DOM, no three.
// Blows land where the baked clip's fist or foot really is (char.clips[clip].limbs), on a body as tall as its head is
// in that frame (char.clips[clip].head): a crouch ducks a high punch, a jump clears a sweep.
import { arenaShape, clampInto, isOutside, reachOfArena, spawnAt } from "./arena.js";
import { InputLog, doubleTap, octant, ordered, relDigit, wanted } from "./inputs.js";
import {
  BODY_R, CANCEL_AFTER, DASH, DIZZY, GRAVITY, HURT_R, JUGGLES, JUMP, KNOCKDOWN_LIE, DOWN, LAUNCH, LENIENCY, METER_MAX,
  STEP, STRIKE_R, tempoAt, travelOf, stepIn, CHASE, FOE_STEP, CORE, STUN_DECAY_AFTER, SUPER_FREEZE, TIERS, FOE_PACE, MOST, rng, scaled, toCapsule, toWorld, wrap,
  PUNISH, MERCY,
} from "./rules.js";
import { decide, started } from "./ai.js";
import { chapterFlow, enterSection } from "./chapter.js";
import { walkOf } from "./level.js";
import { beginScene, sceneStep, holdActs } from "./scenes.js";
import { BUMP, WALL, flying, splat, struckBy } from "./bump.js";
import { ARMS, PICK, setOf, armedClip, armedMoves, canArm, letsGo, scatter, within } from "./arms.js";
import { SPLASH, goOver, heightOf, plunge, sink } from "./water.js";
import { breakablesOf, bumpInto, damage, dropOf, eat, pushOut, struck, underFoot } from "./breakables.js";
import { SIGN, covers, falls, hazardFor, phaseOf, soak, tick , DRAGON, gored } from "./umbrella.js";
import { carry, graspOf, isLunge, isOpen, leaveOpen, letGo, OPEN, riseFrom, strikeDown, takeHold, throwable } from "./grapple.js";
import { COUNTER_STUN, EX, JUMP_IN, PUNISH_STUN, RUSH, THEN_AFTER, canRush, exOf, lateEx, startRush } from "./combo.js";

const RECOVER = 0.35; // share of health back between trials (game.json "recover")
const RANK = { light: 0, medium: 1, heavy: 2 }; // a normal chains into a higher rank
const TARGET_BONUS = 1.1; // a named target combo's last blow hits this much harder
const LIGHT_CHAIN = 3; // light blows chained into themselves, at most
const STICK_DEAD = 0.35; // a stick pushed less than this aims nowhere: the lock-on decides
const STICK_CONE = Math.PI / 3; // a foe within 60 degrees of the stick is the one it points at
const STICK_REACH = 6;
const FREE = new Set(["idle", "walk", "run", "crouch", "block"]);
const LOOPS = new Set(["idle", "arm_idle", "dual_idle", "crouch", "block", "block_low", "dizzy"]);
const STEPS = new Set(["walk", "walk_back", "run", "arm_walk", "arm_run", "dual_walk", "dual_run"]); // clips the body plays by ground covered (three/fighters.js)
const AIRBORNE = new Set(["jump", "launched"]);

const LEG = 0.15; // metres above the top of a stilt that still count as the leg
const SWAY = 0.55; // a blow at the body of one on stilts does this much of its damage
// seconds into its clip a struck body starts: the hit freezes the picture for an eighth of a second, and what one looks
// at then must be a body already bent by the blow, not one still standing on guard
const REEL = 0.13;
const AIR_TOP = 0.9; // metres a tumbling body reaches above its lowest point, whatever its head does

/**
 * Where a move's blow lands, in the fighter's own space when the clip starts: {aim, reach}. aim is the angle from the
 * way the fighter faces (a spinning back kick lands behind, aim near pi); reach is how far out. From the baked limb
 * track at the furthest frame of the first blow. Cached on the clip.
 */
export function contactOf(row) {
  if (row._contact) return row._contact;
  let best = { aim: 0, reach: 0.8, z: 1.2 };
  const h = row.hits?.[0];
  const tr = h && row.limbs?.[h.limb];
  if (tr) {
    const fps = row.fps ?? 30;
    let far = -Infinity;
    const window = tr.slice(Math.floor(h.window[0] * fps), Math.min(tr.length - 1, Math.ceil(h.window[1] * fps)) + 1);
    const ahead = window.some((p) => p[0] > 0.5); // a leg that sweeps round lands where it passes the front, not where it is out to the side
    for (let i = Math.floor(h.window[0] * fps); i <= Math.min(tr.length - 1, Math.ceil(h.window[1] * fps)); i++) {
      const r = Math.hypot(tr[i][0], tr[i][1]);
      const how = ahead ? tr[i][0] : r;
      if (how > far) ((far = how), (best = { aim: Math.atan2(tr[i][1], tr[i][0]), reach: r, z: tr[i][2] }));
    }
  } else if (h) best = { aim: 0, reach: h.reach ?? 0.8, z: 1.2 };
  Object.defineProperty(row, "_contact", { value: best, enumerable: false });
  return best;
}

export class BrawlSim {
  /** game: game.json; chars: {name: baked character json}; opts.autoplay: the player fights by itself (the gate). */
  constructor(game, chars, seed = 1, opts = {}) {
    this.game = game;
    this.chars = chars;
    this.seed = seed;
    this.rand = rng(seed);
    this.opts = opts;
    this.frame = 0;
    this.events = [];
    this.fighters = [];
    this.projectiles = [];
    this.freeze = 0;
    this.nextId = 1;
    this.mods = { punch_damage: 0, start_meter: 0, armor: 0, special_cancel: false, dash: 0 };
    this.taken = [];
    this.stats = { hits: 0, blocks: 0, throws: 0, used: {}, maxCombo: 0, cleared: 0, ko: 0, supers: 0, clashes: 0 };
    this.level = game.level ?? null; // a long chapter (chapter.js) instead of waves on one floor
    this.shape = this.level ? walkOf(this.level) : arenaShape(game.arena);
    this.phase = this.level ? "explore" : null;
    this.radius = reachOfArena(this.shape);
    this.state = "title";
    this.wave = 0;
    this.props = breakablesOf(game.arena);
    this.hazards = []; // signs a boss called down, not yet landed (umbrella.js) // crates and stools that break (breakables.js)
    this.items = []; // what broken props left: buns
    this.arms = scatter(game.arena?.arms, rng(seed * 31 + 7)); // poles and benches lying about (arms.js)
    this.armId = 1000;
  }

  // ---------- flow ----------

  start() {
    const [px, py] = this.level ? this.level.start : clampInto(this.shape, 0, -4, 1.2);
    this.player = this.spawn(this.game.player, "player", px, py);
    this.player.meter = this.mods.start_meter;
    this.beginWave(0);
    if (this.level) beginScene(this, "start");
  }

  beginWave(i) {
    if (this.level) return enterSection(this, i);
    this.wave = i;
    this.fighters = this.fighters.filter((f) => f.team === "player");
    this.projectiles = [];
    const w = this.game.waves[i];
    const keys = [...(w.enemies ?? []).flatMap((e) => Array(e.count ?? 1).fill(e.fighter)), ...(w.boss ? [w.boss] : [])];
    keys.forEach((k, n) => {
      const [x, y] = spawnAt(this.shape, n, keys.length);
      this.spawn(k, "enemy", x, y);
    });
    this.player.target = null;
    this.state = "intro";
    this.stateT = w.boss ? 110 : 60;
    this.events.push({ type: "wave", wave: i, name: w.name, boss: w.boss ? this.game.fighters[w.boss] : null, frame: this.frame });
  }

  chooseBoon(id) {
    if (this.state !== "boon") return;
    const b = this.game.boons.find((x) => x.id === id);
    if (b) {
      this.taken.push(id);
      for (const k of ["punch_damage", "start_meter", "armor", "dash"]) if (b[k]) this.mods[k] += b[k];
      if (b.special_cancel) this.mods.special_cancel = true;
      if (b.heal) this.player.hp = Math.min(this.player.hpMax, this.player.hp + Math.round(this.player.hpMax * b.heal));
      if (b.start_meter) this.player.meter = Math.min(METER_MAX, Math.max(this.player.meter, b.start_meter));
      this.events.push({ type: "boon", boon: b, frame: this.frame });
    }
    if (this.level) this.state = "fight"; // the walk goes on (chapter.js moved past the encounter already)
    else this.beginWave(this.wave + 1);
  }

  /** Up to three boons not taken yet, the same for the same seed. */
  offer() {
    const left = (this.game.boons ?? []).filter((b) => !this.taken.includes(b.id) || b.heal);
    const out = [];
    while (out.length < 3 && left.length) out.push(left.splice(Math.floor(this.rand() * left.length), 1)[0]);
    return out;
  }

  /** After a loss: the same wave again, full health. */
  retry() {
    const p = this.player;
    Object.assign(p, { hp: p.hpMax, state: "idle", clip: "idle", t: 0, z: 0, vz: 0, stun: 0, meter: Math.max(p.meter, this.mods.start_meter) });
    this.beginWave(this.wave);
  }

  // ---------- fighters ----------

  spawn(key, team, x, y) {
    const def = this.game.fighters[key];
    const char = this.chars[def.char];
    const moves = this.game.movesets[def.moves];
    const f = {
      id: this.nextId++, key, def, char, team, name: def.name, moves, list: ordered(moves),
      height: char.height * (def.size ?? 1), scale: def.size ?? 1, x, y, z: 0, vx: 0, vy: 0, vz: 0, px: 0, py: 0, yaw: Math.atan2(-y, -x),
      hp: def.hp, hpMax: def.hp, meter: 0, stun: 0, stunIdle: 0, state: "idle", st: 0, clip: "idle", t: 0,
      move: null, moveKey: null, mt: 0, row: null, hitDone: [], connected: false, blocked: false, lastContact: 0,
      hitstop: 0, stunFrames: 0, juggle: 0, comboHits: 0, comboDamage: 0, onGround: true, crouch: false, guarding: false,
      flash: 0, target: null, stick: null, aimAt: null, chain: 0, linked: false, invuln: 0, air: false, input: new InputLog(), tapUsed: -Infinity, memory: {},
    };
    f.stilts = def.stilts ?? 0; // metres of stilt under its feet, till a leg is swept from under it (hit)
    f.bare = moves; // its moves with nothing in its hands
    f.arm = null;
    if (def.arm && canArm(f, def.arm)) this.take(f, { id: ++this.armId, kind: def.arm, uses: Infinity }, true);
    f.clip = armedClip(f, "idle");
    this.fighters.push(f);
    return f;
  }

  foes(f) {
    return this.fighters.filter((o) => o.team !== f.team && o.state !== "ko");
  }

  nearestFoe(f) {
    let best = null;
    let bd = Infinity;
    for (const o of this.foes(f)) {
      const d = Math.hypot(o.x - f.x, o.y - f.y);
      if (d < bd) ((bd = d), (best = o));
    }
    return best;
  }

  /** The foe the stick points at (radians on the ground): within 60 degrees of it and 6 m, the nearest and most
   * squarely in line; null when none is. The stick wins over the lock-on, so a foe a metre away can be hit while the
   * lock is on one five metres off. */
  stickFoe(f, dir) {
    let best = null;
    let bs = Infinity;
    for (const o of this.foes(f)) {
      const d = Math.hypot(o.x - f.x, o.y - f.y);
      const a = Math.abs(wrap(Math.atan2(o.y - f.y, o.x - f.x) - dir));
      if (a > STICK_CONE || d > STICK_REACH) continue;
      const score = d * (1 + 1.5 * a);
      if (score < bs) ((bs = score), (best = o));
    }
    return best;
  }

  targetOf(f) {
    const t = f.target && this.fighters.find((o) => o.id === f.target && o.state !== "ko");
    if (t) return t;
    const n = this.nearestFoe(f);
    f.target = n?.id ?? null;
    return n;
  }

  setClip(f, clip) {
    const mine = armedClip(f, clip);
    const want = f.char.clips[mine] ? mine : armedClip(f, "idle");
    if (f.clip !== want) ((f.clip = want), (f.t = 0));
  }

  setState(f, state, clip) {
    f.state = state;
    f.st = 0;
    if (clip) this.setClip(f, clip);
  }

  /** How tall the body is this frame (its head), scaled. */
  headAt(f) {
    const row = f.char.clips[f.clip];
    const head = row?.head;
    if (!head) return 1.6;
    return head[Math.min(head.length - 1, Math.max(0, Math.floor(f.t * (row.fps ?? 30))))] * f.scale + (f.stilts ?? 0);
  }

  // ---------- moves ----------

  throwVictim(f, move) {
    let best = null;
    for (const o of this.foes(f)) {
      const d = Math.hypot(o.x - f.x, o.y - f.y);
      const a = Math.abs(wrap(Math.atan2(o.y - f.y, o.x - f.x) - f.yaw));
      if (d > graspOf(f, o, move, FREE) || a > 1.2) continue;
      if (!best || (isOpen(o) && !isOpen(best))) best = o; // a man left open first
    }
    return best;
  }

  canStart(f, move, key) {
    if (move.kind === "throw" && !this.throwVictim(f, move)) return false;
    const air = AIRBORNE.has(f.state) || (f.state === "attack" && f.air);
    if (FREE.has(f.state) || (f.state === "dash" && f.st > (f.rush ? RUSH.open - 1 : DASH.frames - 4))) return !/^j\./.test(move.input ?? "");
    if (f.state === "jump") return /^j\./.test(move.input ?? "") && f.st > 3;
    if (f.state !== "attack" || air) return false;
    if (!(f.connected || f.blocked) || f.mt > f.lastContact + CANCEL_AFTER + 10) return false;
    const cancel = f.move.cancel ?? [];
    // a light blow chains into itself, as in fighting games, but three in a row at most: then the foe gets a breath
    // and any normal chains into a heavier one (light, medium, heavy): LP LP HP, LK HK, 2LP 2LP 2HK
    if (move.kind === "normal" && f.move.kind === "normal" && !move.air && (RANK[move.tier] ?? 0) > (RANK[f.move.tier] ?? 9)) return true;
    if (move.kind === "normal") return cancel.includes("normal") && (key !== f.moveKey || (move.tier === "light" && f.chain < LIGHT_CHAIN - 1));
    if (move.kind === "super") return cancel.includes("super") || (f.move.kind === "special" && f === this.player && this.mods.special_cancel);
    return cancel.includes(move.kind);
  }

  startMove(f, key, move, ex = false) {
    f.starts = (f.starts ?? 0) + 1; // moves begun: tells a chained jab from the jab before it (demo.js)
    const chain = f.state === "attack" && key === f.moveKey ? f.chain + 1 : 0;
    if (move.clips) move = { ...move, clip: move.clips[chain % move.clips.length] }; // the same button again: the next motion of the string
    const row = f.char.clips[move.clip];
    const exMove = ex && f.meter >= EX.cost ? exOf(move) : null;
    if (exMove) move = exMove;
    // a fighter always turns square to its target as a move starts, as fighting games auto-face
    // and so that the blow lands on it: a spinning back kick starts with the back to the foe
    // the stick, when held, says where: the foe it points at, or that way if it points at none
    let tgt;
    f.aimAt = null;
    if (f.stick != null) {
      tgt = this.stickFoe(f, f.stick);
      if (tgt) f.target = tgt.id;
      else f.aimAt = f.stick;
    } else tgt = this.targetOf(f);
    const toward = tgt ? Math.atan2(tgt.y - f.y, tgt.x - f.x) : f.aimAt ?? f.yaw;
    if (f.state !== "jump") {
      const { aim } = contactOf(row);
      f.yaw = wrap(toward - (Math.abs(aim) > 0.3 && move.kind !== "throw" ? aim : 0));
    }
    f.chain = chain;
    f.rushed = f.state === "dash" && !!f.rush && move.kind === "normal"; // thrown out of a rush: holds the foe longer
    f.rush = false;
    const landed = move.kind === "normal" && f.state !== "jump" && this.frame - (f.jumpHitAt ?? -1e9) <= JUMP_IN.link;
    f.linked = (f.state === "attack" && !!f.connected && move.kind === "normal") || f.rushed || landed;
    f.startId = (f.startId ?? 0) + 1;
    f.heading = toward; // where travel carries it and fireballs fly
    f.air = f.state === "jump";
    f.state = "attack";
    f.st = 0;
    f.move = move;
    f.moveKey = key;
    f.row = row;
    f.mt = 0;
    f.hitDone = row.hits.map(() => new Set());
    f.struck = new Set(); // whom this move has touched: it has room for so many (MOST)
    f.connected = false;
    f.blocked = false;
    f.spawned = false;
    f.swung = 0;
    f.startX = f.x;
    f.startY = f.y;
    // how far this one steps in: so that it ends on the foe it is thrown at (stepIn)
    const { reach } = contactOf(row);
    f.carry = f.air ? move.travel ?? 0 : stepIn(move, reach * f.scale + (move.tip ? move.tip - 1 : 0), tgt ? Math.hypot(tgt.x - f.x, tgt.y - f.y) : null, f.team === "player" ? 1 : FOE_STEP);
    f.clip = move.clip;
    f.t = 0;
    this.stats.used[key] = (this.stats.used[key] ?? 0) + (f === this.player ? 1 : 0);
    started(f, key, this.frame);
    if (move.kind === "super") {
      f.meter -= move.meter ?? 100;
      this.freeze = SUPER_FREEZE;
      if (f === this.player) this.stats.supers++;
      this.events.push({ type: "super", f, key, move, frame: this.frame });
    } else if (move.kind === "special") this.events.push({ type: "special", f, key, move, frame: this.frame });
    if (exMove) {
      f.meter -= EX.cost;
      this.events.push({ type: "ex", f, key, move, frame: this.frame });
    }
    this.events.push({ type: "startup", f, key, move, frame: this.frame });
    if (move.kind === "throw") takeHold(this, f, this.throwVictim(f, move));
  }

  /** Strike-invulnerable now? (getting up, a move's invincible start, a dash with the boon) */
  untouchable(o) {
    if (o.invuln > 0 || o.state === "getup" || o.state === "ko" || o.state === "held" || o.holding) return true;
    if (o.state === "knockdown" && o.st > 6) return true;
    const iv = o.state === "attack" && o.move.invuln;
    return !!iv && o.mt * STEP >= iv[0] && o.mt * STEP <= iv[1];
  }

  // ---------- the step ----------

  /** One 60th of a second. controls: the player's {sx, sy, pressed, held, crouch, run, jump, guard, lock}. */
  step(controls = {}) {
    this.frame++;
    if (this.state === "title" || this.state === "boon") return;
    for (const f of this.fighters) Object.assign(f, { was: [f.x, f.y, f.z], wasT: f.t, wasClip: f.clip, wasYaw: f.yaw }); // where the view draws from until the next step
    if (this.freeze > 0) {
      this.freeze--;
      return;
    }
    if (this.state === "scene") {
      // a cutscene: everyone stands and breathes, nobody acts (scenes.js)
      sceneStep(this, controls, !!this.opts.autoplay);
      for (const f of this.fighters) if (f.hitstop <= 0) this.update(f, {});
      holdActs(this);
      this.separate();
      return;
    }
    if (this.state === "intro" && --this.stateT <= 0) this.state = "fight";
    const fighting = this.state === "fight";
    const human = !this.opts.autoplay;
    // the hands are read every frame, hitstop or not, so a motion typed during a hit's freeze still counts
    if (human && fighting) this.log(this.player, controls);
    for (const f of this.fighters) {
      if (f.hitstop > 0) {
        f.hitstop--;
        f.flash = Math.max(0, f.flash - STEP);
        continue;
      }
      const intent = !fighting || f.state === "ko" ? {} : f === this.player && human ? this.playerIntent(f, controls) : decide(this, f);
      this.update(f, intent);
    }
    if (fighting) {
      for (const f of this.fighters) if (f.state === "attack" && f.hitstop === 0) this.strike(f);
      this.moveShots();
      this.bosses();
    }
    this.separate();
    this.armsStep();
    this.propsAndItems();
    this.flow();
  }

  log(f, c) {
    if (c.lock) {
      const foes = this.foes(f).sort((a, b) => a.id - b.id);
      const i = foes.findIndex((o) => o.id === f.target);
      f.target = foes.length ? foes[(i + 1) % foes.length].id : null;
    }
    f.stick = Math.hypot(c.sx ?? 0, c.sy ?? 0) > STICK_DEAD ? Math.atan2(c.sy, c.sx) : null;
    // mid-strike the body may be turned to land the blow (a bladed punch); "forward" stays toward the foe
    const facing = f.state === "attack" && f.heading != null ? f.heading : f.yaw;
    f.input.push(this.frame, relDigit(c.sx ?? 0, c.sy ?? 0, facing), c.pressed ?? [], c.held ?? [], octant(c.sx ?? 0, c.sy ?? 0));
  }

  playerIntent(f, c) {
    const digit = f.input.now?.d ?? 5;
    const intent = { sx: c.sx ?? 0, sy: c.sy ?? 0, run: !!c.run, crouch: !!c.crouch, jump: !!c.jump, hover: !!c.hover, guard: !!c.guard || [4, 1, 7].includes(digit),
      guardButton: !!c.guard,
      rise: !!(c.pressed?.length || c.jump) }; // any button while down: quick rise
    // a double tap is a dash: forward, back or to a side
    const tap = doubleTap(f.input, f.tapUsed);
    if (tap) ((intent.dash = tap.d), (intent.tapAt = tap.f));
    const want = wanted(f.input, f.list, {
      air: f.state === "jump", crouch: !!c.crouch, meter: f.meter, allowed: (m, k) => this.canStart(f, m, k),
    });
    // the throw made easy: guard + light punch up close, or just light punch at a man left open by a blocked rush
    const punch = f.input.pressedAt("LP");
    if (punch >= 0 && !want?.move.kind.match(/super|throw/)) {
      const grip = throwable(this, f);
      if (grip && (grip.open || c.guard) && this.canStart(f, f.moves[grip.key], grip.key)) {
        for (const fr of f.input.frames) fr.pressed.clear();
        if (f.stick != null) f.stick = Math.atan2(grip.o.y - f.y, grip.o.x - f.x);
        f.target = grip.o.id;
        return { ...intent, move: grip.key, button: "LP" };
      }
    }
    // a light punch beside something to swing picks it up
    if (want?.button === "LP" && !f.arm && f.onGround && FREE.has(f.state) && canArm(f)) {
      const it = within(this.arms, f, PICK.reach);
      if (it) {
        for (const fr of f.input.frames) fr.pressed.clear();
        return { ...intent, take: it };
      }
    }
    if (!want) lateEx(this, f);
    if (want) {
      intent.move = want.key;
      intent.button = want.button;
      intent.ex = !!want.ex;
      if (want.dir != null) f.stick = (want.dir * Math.PI) / 4; // a motion drawn toward a foe sends the move at it
      for (let i = want.at; i < f.input.frames.length; i++) f.input.frames[i].pressed.clear(); // used up
    }
    return intent;
  }

  face(f, yaw, rate) {
    const d = wrap(yaw - f.yaw);
    f.yaw = wrap(f.yaw + Math.max(-rate * STEP, Math.min(rate * STEP, d)));
  }

  update(f, it) {
    f.st++;
    if (f.open > 0) f.open--;
    if (f.state === "held") return; // its thrower moves it (grapple.js)
    f.gliding = false;
    f.flash = Math.max(0, f.flash - STEP);
    f.invuln = Math.max(0, f.invuln - 1);
    if (++f.stunIdle > STUN_DECAY_AFTER) f.stun = Math.max(0, f.stun - 0.5);
    const tgt = this.targetOf(f);
    const toT = f.state === "attack" && f.aimAt != null ? f.aimAt : tgt ? Math.atan2(tgt.y - f.y, tgt.x - f.x) : f.yaw;
    const row = f.char.clips[f.clip];
    const dur = row?.duration ?? 1;
    // push from blows fades out
    f.x += f.px * STEP;
    f.y += f.py * STEP;
    f.px *= 0.86;
    f.py *= 0.86;
    // a rush out of a blow that landed (66), a cancel out of one, or a kick out of a jump
    if (it.dash === 6 && canRush(f)) {
      if (it.tapAt != null) f.tapUsed = it.tapAt;
      return startRush(this, f);
    }
    if (it.move && (f.state === "attack" || f.state === "jump" || f.state === "dash") && this.canStart(f, f.moves[it.move], it.move)) {
      f.button = it.button ?? null;
      this.startMove(f, it.move, f.moves[it.move], it.ex);
      return;
    }
    switch (f.state) {
      case "idle": case "walk": case "run": case "crouch": case "block":
        this.free(f, it, toT, tgt);
        break;
      case "dash": {
        const k = f.dash;
        f.x += k.vx * STEP;
        f.y += k.vy * STEP;
        if (f.st >= (f.rush ? RUSH.frames : DASH.frames)) this.setState(f, "idle", "idle");
        break;
      }
      case "jump": case "launched":
        this.fly(f, it);
        break;
      case "attack":
        this.attack(f, toT);
        return;
      case "hitstun": case "blockstun":
        if (--f.stunFrames <= 0) this.recover(f);
        break;
      case "knockdown": {
        if (it.rise) f.quick = true;
        const down = f.t >= (row?.duration ?? 1.5) * 0.75; // the fall is over: lying
        f.lie = down ? (f.lie ?? 0) + 1 : 0;
        if (down && (f.lie > (f === this.player ? DOWN.lie : KNOCKDOWN_LIE) || f.quick)) (riseFrom(f), this.setState(f, "getup", "getup"));
        break;
      }
      case "getup":
        if (f.t >= (f.char.clips.getup?.duration ?? 1) - 0.05) {
          f.invuln = f === this.player ? DOWN.wake : DOWN.foeWake;
          f.quick = false;
          this.setState(f, "idle", "idle");
        }
        break;
      case "pickup":
        if (f.st === Math.floor(PICK.frames / 2)) this.grab(f);
        if (f.st >= PICK.frames) this.setState(f, "idle", "idle");
        break;
      case "dizzy":
        if (f.st > DIZZY) ((f.stun = 0), this.setState(f, "idle", "idle"));
        break;
      default:
        break;
    }
    const hero = f === this.player;
    const rate = !hero ? 1 : f.state === "knockdown" ? DOWN.fall : f.state === "getup" ? (f.quick ? DOWN.quick : DOWN.rise) : 1;
    if (!STEPS.has(f.clip)) f.t = LOOPS.has(f.clip) ? (f.t + STEP) % dur : Math.min(f.t + STEP * rate, dur);
  }

  free(f, it, toT, tgt) {
    if (it.take && !f.arm && f.onGround) return this.stoop(f, it.take);
    if (it.move) {
      f.button = it.button ?? null; // the button that asked for it (a fireball's look can depend on it)
      return this.startMove(f, it.move, f.moves[it.move], it.ex);
    }
    if (it.dash && f.onGround) {
      if (it.tapAt != null) f.tapUsed = it.tapAt; // one double tap, one dash
      const ahead = { 6: 0, 4: Math.PI, 2: -Math.PI / 2, 8: Math.PI / 2 }[it.dash] ?? 0;
      const sp = (it.dash === 4 ? DASH.back : DASH.speed) * (f === this.player ? 1 + this.mods.dash : 1);
      f.dash = { vx: Math.cos(f.yaw + ahead) * sp, vy: Math.sin(f.yaw + ahead) * sp };
      if (f === this.player && this.mods.dash) f.invuln = DASH.frames;
      this.setState(f, "dash", it.dash === 4 ? "walk_back" : it.dash === 6 ? "run" : "dodge");
      this.events.push({ type: "dash", f, frame: this.frame });
      return;
    }
    if (it.jump) {
      const along = Math.hypot(it.sx, it.sy) > 0.3 ? Math.cos(Math.atan2(it.sy, it.sx) - f.yaw) : 0;
      f.vz = JUMP.up;
      f.vx = Math.cos(f.yaw) * along * JUMP.forward;
      f.vy = Math.sin(f.yaw) * along * JUMP.forward;
      f.onGround = false;
      this.setState(f, "jump", "jump");
      return;
    }
    f.crouch = !!it.crouch;
    f.guarding = !!it.guard;
    const len = Math.min(1, Math.hypot(it.sx ?? 0, it.sy ?? 0));
    if (f.crouch) {
      const threat = f.guarding && this.threatened(f);
      this.setState(f, f.state === "crouch" ? "crouch" : "crouch", threat ? "block_low" : "crouch");
      if (tgt) this.face(f, toT, 16);
      return;
    }
    if (len > 0.3 && it.run) {
      const dir = Math.atan2(it.sy, it.sx);
      this.face(f, dir, 12);
      f.x += Math.cos(dir) * f.def.run * len * STEP;
      f.y += Math.sin(dir) * f.def.run * len * STEP;
      if (f.state !== "run") this.setState(f, "run", "run");
      return;
    }
    if (tgt) this.face(f, toT, 14);
    // the guard button raises the guard at once and holds it; holding away from the foe guards only as a blow comes
    if (f.guarding && (it.guardButton || this.threatened(f))) {
      if (f.state !== "block") this.setState(f, "block", "block");
      return;
    }
    if (len > 0.3) {
      const dir = Math.atan2(it.sy, it.sx);
      const back = Math.cos(dir - f.yaw) < -0.3;
      const sp = f.def.walk * (back ? 0.85 : 1) * len;
      f.x += Math.cos(dir) * sp * STEP;
      f.y += Math.sin(dir) * sp * STEP;
      if (f.state !== "walk" || f.clip !== (back ? "walk_back" : "walk")) this.setState(f, "walk", back ? "walk_back" : "walk");
      return;
    }
    if (f.state !== "idle") this.setState(f, "idle", "idle");
  }

  /** Is a foe close and about to hit (or hitting)? Then a held guard shows as a block. */
  threatened(f) {
    return this.foes(f).some((o) => (o.state === "attack" && Math.hypot(o.x - f.x, o.y - f.y) < 3.2) || this.projectiles.some((p) => p.owner.team !== f.team && Math.hypot(p.x - f.x, p.y - f.y) < 4));
  }

  fly(f, it = {}) {
    f.vz -= GRAVITY * STEP;
    const arm = ARMS[f.arm?.kind];
    f.gliding = !!(arm?.glide && it.hover && f.state === "jump" && f.vz < 0);
    if (f.gliding) {
      // the umbrella open overhead: down slowly, wherever the stick leads
      f.vz = Math.max(f.vz, -arm.glide);
      f.vx += ((it.sx ?? 0) * arm.drift - f.vx) * 0.12;
      f.vy += ((it.sy ?? 0) * arm.drift - f.vy) * 0.12;
    }
    f.z += f.vz * STEP;
    f.x += f.vx * STEP;
    f.y += f.vy * STEP;
    f.onGround = false;
    if (f.z <= 0 && f.vz < 0) {
      f.z = 0;
      f.vz = 0;
      f.vx = f.vy = 0;
      f.onGround = true;
      if (f.state === "launched") {
        f.juggle = 0;
        this.setState(f, "knockdown", "knockdown");
        f.t = Math.min(0.6, (f.char.clips.knockdown?.duration ?? 1) * 0.5); // already falling: the clip's end
        this.events.push({ type: "land", f, heavy: true, frame: this.frame });
      } else {
        this.setState(f, "idle", "idle");
        this.events.push({ type: "land", f, heavy: false, frame: this.frame });
      }
    }
  }

  recover(f) {
    f.comboHits = 0;
    f.comboDamage = 0;
    if (f.stun >= (f.def.stun ?? 100) && f.state === "hitstun") {
      this.setState(f, "dizzy", "dizzy");
      this.events.push({ type: "dizzy", f, frame: this.frame });
      return;
    }
    this.setState(f, f.crouch ? "crouch" : "idle", f.crouch ? "crouch" : "idle");
  }

  attack(f, toT) {
    const row = f.row;
    const move = f.move;
    const fps = row.fps ?? 30;
    f.mt++;
    const first = row.hits[0].window;
    const last = row.hits.at(-1).window;
    f.t = Math.min((f.mt === 1 ? 0 : f.t) + STEP * (row.rate ?? 1) * tempoAt(move, f.t, first, last, f.linked) * (f.team === "enemy" && move.kind === "normal" ? FOE_PACE : 1), row.duration);
    if (f.holding) carry(this, f);
    if (f.t < first[0] && !f.air && !f.holding) {
      // a little homing in the start-up, keeping the move's own aim
      const { aim } = contactOf(row);
      this.face(f, wrap(toT - (Math.abs(aim) > 0.3 && move.kind !== "throw" ? aim : 0)), 5);
      f.heading = toT;
    }
    // travel: the move carries the body forward up to the last blow
    const prey = (move.kind === "super" || move.kind === "follow") && !move.projectile ? this.targetOf(f) : null;
    const chasing = prey && prey.state !== "ko" && Math.hypot(prey.x - f.x, prey.y - f.y) < CHASE.far;
    if (chasing && f.t < last[1]) {
      const [dx, dy] = [prey.x - f.x, prey.y - f.y];
      const gap = Math.hypot(dx, dy);
      const go = Math.min(CHASE.speed * STEP, gap - Math.max(BODY_R * 2 + 0.08, contactOf(row).reach * f.scale + 0.1));
      if (go > 0) ((f.x += (dx / gap) * go), (f.y += (dy / gap) * go));
      f.heading = Math.atan2(dy, dx);
      this.face(f, f.heading, 6);
    }
    const travel = chasing ? 0 : f.carry ?? travelOf(move);
    if (travel) {
      // there as the blow goes out, not as it is over: a normal steps, then strikes from where it stands
      const k = Math.min(1, f.t / Math.max(0.05, move.kind === "normal" && !f.air ? first[0] + (first[1] - first[0]) * 0.35 : last[1]));
      const ease = k * (2 - k);
      const h = f.heading ?? f.yaw;
      const nx = f.startX + Math.cos(h) * travel * ease;
      const ny = f.startY + Math.sin(h) * travel * ease;
      // up to the foe's body, not through it
      const o = this.targetOf(f);
      const blocked = o && Math.abs(o.z - f.z) < 1 && Math.hypot(o.x - nx, o.y - ny) < BODY_R * 2 + 0.08 &&
        Math.hypot(o.x - nx, o.y - ny) < Math.hypot(o.x - f.x, o.y - f.y);
      if (!blocked) ((f.x = nx), (f.y = ny));
      else ((f.startX = f.x - Math.cos(h) * travel * ease), (f.startY = f.y - Math.sin(h) * travel * ease));
    }
    if (move.rise && !f.air) {
      // the blow lands from the ground; the body rises after it, as a rising uppercut does
      const k = Math.max(0, (f.t - first[0]) / Math.max(0.1, row.duration - first[0]));
      f.z = Math.max(0, move.rise * Math.sin(Math.PI * Math.min(1, k * 1.15)));
      f.onGround = f.z < 0.02;
    }
    if (f.air) this.flyAttack(f);
    if (move.projectile && !f.spawned && f.t >= first[0]) this.shoot(f, move, row, fps);
    // each strike leaving: its swish (main.js), one per blow of a rush
    while (f.swung < row.hits.length && f.t >= row.hits[f.swung].window[0]) {
      f.swung++;
      this.events.push({ type: "swing", f, move, frame: this.frame });
    }
    if (move.then && f.connected && f.t >= last[1] + THEN_AFTER && f.moves[move.then]) return this.startMove(f, move.then, f.moves[move.then]);
    if (f.t >= row.duration - 1e-6 || (f.air && f.onGround)) {
      if (move.then && f.connected && f.moves[move.then]) return this.startMove(f, move.then, f.moves[move.then]);
      f.move = null;
      if (f.holding) letGo(this, f);
      if (f.air && !f.onGround) {
        // the kick is out; the body still falls the rest of its jump
        f.air = false;
        this.setState(f, "jump", "jump");
        f.st = 8;
        f.t = Math.min(0.7, f.char.clips.jump?.duration ?? 1);
        return;
      }
      f.air = false;
      if (!f.onGround) ((f.z = 0), (f.onGround = true));
      this.setState(f, "idle", "idle");
    }
  }

  flyAttack(f) {
    f.vz -= GRAVITY * STEP;
    f.z += f.vz * STEP;
    f.x += f.vx * STEP;
    f.y += f.vy * STEP;
    if (f.z <= 0 && f.vz < 0) ((f.z = 0), (f.vz = 0), (f.onGround = true));
  }

  /** Blows in their window that touch a foe's body: hit, blocked, or a throw. */
  strike(f) {
    const row = f.row;
    const move = f.move;
    const fps = row.fps ?? 30;
    if (f.holding) return strikeDown(this, f);
    row.hits.forEach((blow, i) => {
      if (f.t < blow.window[0] - 0.002 || f.t > blow.window[1] + STEP * 2) return; // the data rounds to a thousandth
      if (move.projectile) return;
      if (move.kind === "throw") {
        if (f.hitDone[i].size) return;
        const o = this.throwVictim(f, move);
        f.hitDone[i].add(o?.id ?? -1);
        if (o) this.thrown(f, o, move);
        return;
      }
      const track = row.limbs?.[blow.limb];
      const at = (tr) => toWorld(f, tr[Math.min(tr.length - 1, Math.floor(f.t * fps + 1e-3))], f.scale);
      let p = track ? at(track) : toWorld(f, [blow.reach, 0, 1.2], f.scale);
      let along = [p];
      if (move.tip && track && row.limbs.rfist) {
        // the baked stick is a metre long: stretch it to what is in hand, and strike with all of it
        const fist = at(row.limbs.rfist);
        along = [1, 0.72, 0.45].map((k) => fist.map((v, n) => v + (p[n] - v) * move.tip * k)).map(([x, y, z]) => [x, y, Math.max(0.05, z)]);
        p = along[0];
      }
      // the nearest first, and only so many: one kick is for one man
      const room = move.armed ? MOST.armed : MOST[move.kind] ?? 1;
      for (const o of this.foes(f).sort((a, b) => Math.hypot(a.x - f.x, a.y - f.y) - Math.hypot(b.x - f.x, b.y - f.y))) {
        if (f.hitDone[i].has(o.id) || this.untouchable(o) || (f.struck.size >= room && !f.struck.has(o.id))) continue;
        if (o.state === "knockdown" || (o.state === "launched" && o.juggle >= JUGGLES)) continue;
        const on = along.find((q) => this.touches(q, o, move.strike_r ?? STRIKE_R[blow.limb] ?? 0.18));
        if (!on) continue;
        // still going in: it lands when it is in, so the freeze of the hit shows a fist on a body, not one before it
        if (track && !move.tip && f.t + STEP < blow.window[1] && o.onGround) {
          const [now, next] = [p, toWorld(f, track[Math.min(track.length - 1, Math.floor((f.t + STEP) * fps + 1e-3))], f.scale)].map((q, n) => Math.hypot(q[0] + n * (f.x - f.was[0]) - o.x, q[1] + n * (f.y - f.was[1]) - o.y));
          if (now > CORE && next < now - 0.008) continue;
        }
        if (move.armed) p = on;
        f.hitDone[i].add(o.id);
        f.struck.add(o.id);
        const guard = this.blocks(o, f, move);
        if (guard) this.block(f, o, move, p, false, guard === "shield");
        else this.hit(f, o, move, p, i);
        if (move.armed) this.wear(f);
        if (f.state !== "attack") return; // stopped dead by a guard
      }
      for (const b of struck(this.props, p, move.strike_r ?? STRIKE_R[blow.limb] ?? 0.18)) {
        if (f.hitDone[i].has(`prop${b.prop}`)) continue;
        f.hitDone[i].add(`prop${b.prop}`);
        f.hitstop = Math.max(f.hitstop, 3); // the fist meets wood
        this.breakProp(b, move.damage ?? 10, p, f.yaw, move.tier);
      }
    });
  }

  /** Umbrellas come back up; a boss crossing into a phase says so; signs he calls down are warned, then land. */
  bosses() {
    for (const f of this.fighters) {
      if (f.def.shield || ARMS[f.arm?.kind]?.shield) tick(f);
      if (!f.def.phases || f.state === "ko") continue;
      const k = phaseOf(f);
      if (k > (f.phase ?? 0)) {
        f.phase = k;
        this.events.push({ type: "phase", f, phase: k, frame: this.frame });
      }
      const h = hazardFor(f, this.player?.state === "ko" ? null : this.player, this.frame, this.rand);
      if (h) {
        f.lastHazard = this.frame;
        this.hazards.push(h);
        this.events.push({ type: h.dragon ? "dragon_warn" : "hazard_warn", h, at: h.at, r: h.r, fall: h.fall, f, frame: this.frame });
      }
    }
    if (!this.hazards.length) return;
    for (const h of this.hazards) {
      if (!h.dragon) continue;
      for (const o of gored(h, this.frame, this.fighters)) {
        h.done.add(o.id);
        if (!this.untouchable(o)) this.hit(h.by, o, { ...DRAGON, damage: h.damage }, [o.x, o.y, o.z + 1.1], 0, true);
      }
    }
    this.hazards = this.hazards.filter((h) => !h.dragon || h.fall > this.frame);
    const due = this.hazards.filter((h) => h.fall <= this.frame);
    this.hazards = this.hazards.filter((h) => h.fall > this.frame);
    for (const h of due) {
      const at = [h.at[0], h.at[1], 0.5];
      this.events.push({ type: "hazard_fall", at, r: h.r, f: h.by, frame: this.frame });
      for (const o of falls(h, this.fighters)) {
        if (this.untouchable(o)) continue;
        this.hit(h.by, o, { ...SIGN, damage: h.damage }, [o.x, o.y, o.z + 1.2], 0, true);
      }
      for (const b of struck(this.props, [h.at[0], h.at[1], 0.3], h.r)) this.breakProp(b, b.hp, at, 0, "heavy");
    }
  }

  /** A prop takes a blow: it shakes, or bursts and leaves what it held. */
  breakProp(b, amount, at, dir, tier = "heavy") {
    const broke = damage(b, amount);
    this.events.push({ type: broke ? "smash" : "prop_hit", b, at, dir, tier, frame: this.frame });
    if (broke && b.boom) this.blast(b, dir);
    const item = broke ? dropOf(b) : null;
    if (item) this.items.push(item);
  }

  /** A gas bottle goes up: everyone near is thrown off his feet, foes and hero alike, and what stands near breaks. */
  blast(b, dir) {
    this.events.push({ type: "blast", at: [b.x, b.y, 0.5], r: b.boom.r, frame: this.frame });
    for (const o of this.fighters) {
      const d = Math.hypot(o.x - b.x, o.y - b.y);
      if (d > b.boom.r || o.state === "ko" || o.invuln > 0) continue;
      const by = o.team === "enemy" ? this.player : this.fighters.find((f) => f.team === "enemy" && f.state !== "ko") ?? o;
      const move = { ...BUMP, damage: Math.round(b.boom.damage * (o === this.player ? 0.5 : 1)), tier: "crit_finisher", on_hit: "launch", guard: "unblockable" };
      this.hit(by, o, move, [o.x, o.y, o.z + 1], 0, true);
      const a = d > 0.05 ? Math.atan2(o.y - b.y, o.x - b.x) : dir;
      Object.assign(o, { vx: Math.cos(a) * 4.2, vy: Math.sin(a) * 2.6 });
    }
    for (const c of struck(this.props, [b.x, b.y, 0.4], b.boom.r * 0.7)) if (c !== b) this.breakProp(c, c.hp, [c.x, c.y, 0.5], Math.atan2(c.y - b.y, c.x - b.x));
  }

  /** A flying body slammed into the edge of the ground: it bounces back off it, hurt and stopped hard. */
  wallHit(f, was) {
    f.walled = true;
    const dmg = Math.max(1, Math.round(WALL.damage * (f === this.player ? 1 - this.mods.armor : 1)));
    f.hp = Math.max(0, f.hp - dmg);
    const nx = f.x - was[0];
    const ny = f.y - was[1];
    const n = Math.hypot(nx, ny) || 1;
    for (const [a, b] of [["vx", "vy"], ["px", "py"]]) {
      const dot = (f[a] * nx + f[b] * ny) / n;
      if (dot < 0) ((f[a] = (f[a] - 2 * dot * nx / n) * WALL.bounce), (f[b] = (f[b] - 2 * dot * ny / n) * WALL.bounce));
    }
    f.hitstop = Math.max(f.hitstop, WALL.stop);
    f.flash = 0.12;
    const at = [f.x, f.y, f.z + 1];
    this.events.push({ type: "wall", f, at, dir: Math.atan2(-ny, -nx), damage: dmg, frame: this.frame });
    if (f.hp <= 0 && f.state !== "ko") this.ko(f.sentBy, f, BUMP, at, Math.atan2(ny, nx));
  }

  // ---------- things picked up (arms.js) ----------

  /** f bends down for `item`; it is in its hands halfway through (grab). */
  stoop(f, item) {
    f.reaching = item.id;
    f.crouch = false;
    this.setState(f, "pickup", "crouch");
  }

  grab(f) {
    const item = this.arms.find((it) => it.id === f.reaching);
    if (!item || f.arm || Math.hypot(item.x - f.x, item.y - f.y) > PICK.reach + 0.3) return;
    this.arms = this.arms.filter((it) => it !== item);
    this.take(f, item);
    this.events.push({ type: "pickup", f, kind: item.kind, frame: this.frame });
  }

  /** `item` is in f's hands: its moves change with it. own: it came with it. */
  take(f, item, own = false) {
    f.arm = { ...item, own };
    f.moves = armedMoves(f.bare, item.kind, f === this.player || f.team === "player", f.def.arm_power ?? 1, setOf(f, item.kind), f.char.clips);
    this.newHands(f);
  }

  /** f's moves have just changed: what it reaches, planned and announced with the old ones is forgotten. */
  newHands(f) {
    f.list = ordered(f.moves);
    Object.assign(f.memory, { reach: {}, plan: null, warn: null, fetch: null, next: 0 });
  }

  /** f's hands are empty again; what they held lies at its feet, unless it broke. */
  lose(f, broken = false) {
    const { kind, uses } = f.arm;
    f.arm = null;
    f.moves = f.bare;
    this.newHands(f);
    if (broken) return void this.events.push({ type: "arm_break", f, kind, at: [f.x + Math.cos(f.yaw) * 0.8, f.y + Math.sin(f.yaw) * 0.8, 1.1], dir: f.yaw, frame: this.frame });
    const [x, y] = clampInto(this.shape, f.x + Math.cos(f.yaw) * 0.5, f.y + Math.sin(f.yaw) * 0.5, 0.5);
    this.arms.push({ id: ++this.armId, kind, x, y, yaw: f.yaw + 0.9, uses: Number.isFinite(uses) ? uses : 10 });
    this.events.push({ type: "arm_drop", f, kind, at: [x, y, 0.1], frame: this.frame });
  }

  /** A blow landed with it: one use gone. */
  wear(f) {
    if (f.arm && --f.arm.uses <= 0) f.arm.spent = true; // it breaks when the swing is over
  }

  armsStep() {
    for (const f of this.fighters) {
      if (!f.arm) continue;
      if (letsGo(f)) this.lose(f);
      else if (f.arm.spent && f.state !== "attack") this.lose(f, true);
    }
  }

  /** A body knocked off the edge over water: a foe goes in and is out of the fight; the hero or a boss catches the kerb. */
  overEdge(f, wet, was) {
    if (f === this.player || f.def.boss) {
      if (f.state === "ko") return;
      this.wallHit(f, was);
      const left = f.hp - SPLASH.damage;
      if (f.state !== "ko") f.hp = Math.max(1, left); // the water hurts, it never finishes
      this.events.push({ type: "splash", f, at: [f.x + wet.dir[0] * 0.9, f.y + wet.dir[1] * 0.9, wet.z], frame: this.frame });
      return;
    }
    if (f.state !== "ko") this.ko(f.sentBy, f, BUMP, [f.x, f.y, f.z + 1], Math.atan2(wet.dir[1], wet.dir[0]));
    this.setClip(f, "launched");
    f.t = 0;
    goOver(f, wet, heightOf(this.level.bridges, f.x, f.y));
  }

  /** Bodies stay out of unbroken props, a body knocked flying smashes them, the hero eats what lies at his feet. */
  propsAndItems() {
    for (const f of this.fighters) {
      if (!f.sentBy || !flying(f)) continue;
      for (const o of struckBy(f, this.fighters, BODY_R)) {
        (f.bowled ??= new Set()).add(o.id);
        this.hit(f.sentBy, o, BUMP, [o.x, o.y, o.z + 1], 0, true);
        f.px *= 0.6;
        f.py *= 0.6;
        f.vx *= 0.6;
        f.vy *= 0.6;
      }
    }
    if (!this.props.length && !this.items.length) return;
    for (const f of this.fighters) {
      for (const b of bumpInto(this.props, f, BODY_R)) this.breakProp(b, b.hp, [f.x, f.y, Math.min(f.z + 0.5, b.h)], Math.atan2(f.vy + f.py, f.vx + f.px));
      if (f.state !== "ko") pushOut(this.props, f, BODY_R);
    }
    const p = this.player;
    const item = p && p.state !== "ko" ? underFoot(this.items, p) : null;
    if (item && p.hp < p.hpMax) {
      eat(p, item);
      this.items = this.items.filter((it) => it !== item);
      this.events.push({ type: "eat", f: p, item, frame: this.frame });
    }
  }

  /** Does a fist or foot at p (radius r) touch o's body? Sideways there is some leniency; above the head there is
   *  none, so a crouch really ducks a blow thrown at head height. */
  touches(p, o, r) {
    // a body tumbling through the air is all knees and elbows: its low-slung head is not its top (a rising juggle
    // passed millimetres over it)
    const head = o.state === "launched" ? Math.max(this.headAt(o), AIR_TOP * o.scale) : this.headAt(o);
    const top = o.z + head + 0.05;
    if (p[2] > top + r || p[2] < o.z - r) return false;
    return Math.hypot(p[0] - o.x, p[1] - o.y) <= r + HURT_R + LENIENCY + (o.onGround ? 0 : 0.12); // a tumbling body is wide
  }

  blocks(o, att, move, from = att) {
    if (move.kind !== "throw" && move.guard !== "unblockable" && covers(o, from)) return "shield"; // the iron umbrella (umbrella.js)
    if (move.guard === "unblockable" || !o.guarding || !o.onGround) return false;
    if (!(FREE.has(o.state) || o.state === "blockstun")) return false;
    if (Math.abs(wrap(Math.atan2(att.y - o.y, att.x - o.x) - o.yaw)) > 1.75) return false; // from behind
    if (move.guard === "low") return o.crouch;
    if (move.guard === "overhead") return !o.crouch;
    return true;
  }

  block(att, o, move, at, shot = false, shield = false) {
    const tier = TIERS[move.tier];
    // a guard keeps every bit of health, from rushes and fireballs too; only a super wears it down
    const chip = shield || !["super", "follow"].includes(move.kind) ? 0 : Math.round(move.damage * (move.chip ?? 0));
    const broke = shield && soak(o);
    const armorKeeps = o === this.player && this.mods.armor > 0;
    o.hp = Math.max(armorKeeps ? 1 : 0, o.hp - chip);
    o.state = "blockstun";
    o.st = 0;
    o.stunFrames = tier.block + (!shot && att.rushed ? RUSH.stun : 0);
    this.setClip(o, o.crouch ? "block_low" : "block_hit");
    o.t = 0;
    const dir = Math.atan2(o.y - att.y, o.x - att.x);
    o.px = Math.cos(dir) * tier.push * 9;
    o.py = Math.sin(dir) * tier.push * 9;
    if (!shot) {
      att.blocked = true;
      att.lastContact = att.mt;
      att.hitstop = Math.max(2, tier.stop - 2);
      att.meter = Math.min(METER_MAX, att.meter + 4);
    }
    o.hitstop = Math.max(2, tier.stop - 2);
    o.meter = Math.min(METER_MAX, o.meter + 6);
    this.stats.blocks++;
    if (shield) o.stunFrames = Math.ceil(o.stunFrames / 2); // the umbrella takes it: he hardly gives ground
    this.events.push({ type: "block", att, o, tier: move.tier, at, dir, chip, shot, shield, broke, frame: this.frame });
    if (!shot && isLunge(move) && att.team === "enemy") {
      o.stunFrames = OPEN.hero;
      o.px *= 0.4;
      o.py *= 0.4;
      leaveOpen(this, att, dir);
    }
    if (o.hp <= 0) this.ko(att, o, move, at, dir);
  }

  hit(att, o, move, at, blowIndex, shot = false) {
    const swept = o.stilts && at[2] < o.stilts + LEG;
    if (o.stilts && !swept) move = { ...move, on_hit: "stun", tier: move.tier === "light" ? "light" : "medium", damage: move.damage * SWAY }; // up there he only sways
    if (swept) move = { ...move, on_hit: "launch", tier: "heavy" };
    const tier = TIERS[move.tier];
    const wasOpen = isOpen(o);
    o.open = 0;
    const comboing = !wasOpen && ["hitstun", "launched", "dizzy"].includes(o.state) || (o.state === "knockdown" && o.st < 4);
    o.comboHits = comboing ? o.comboHits + 1 : 1;
    o.memory.hitAt = this.frame; // the AI stays on its guard a while (ai.js ALERT)
    if (!comboing) o.comboDamage = 0;
    // the moves this attacker has landed in this combo, one per move started: a named target combo (fighter "combos")
    // is flagged as its last one lands
    let target = null;
    if (!shot && att.startId !== att.landedStart) {
      att.landedStart = att.startId;
      att.landed = comboing && att.landedOn === o.id ? [...(att.landed ?? []), att.moveKey].slice(-6) : [att.moveKey];
      att.landedOn = o.id;
      target = (att.def.combos ?? []).find((c) => c.seq.length <= att.landed.length && c.seq.every((k, i) => att.landed[att.landed.length - c.seq.length + i] === k)) ?? null;
    }
    const counter = o.state === "attack" && o.row && o.t < o.row.hits[0].window[0];
    const punish = o.state === "attack" && !!o.row && !o.connected && !o.blocked && o.t > o.row.hits.at(-1).window[1];
    let dmg = scaled(move.damage, o.comboHits) * (counter ? 1.2 : 1) * (punish ? PUNISH.damage : 1) * (target ? TARGET_BONUS : 1);
    if (target) this.events.push({ type: "target", f: att, o, name: target.name, frame: this.frame });
    if (att === this.player && this.mods.punch_damage && /fist|elbow/.test(o.row?.hits?.[blowIndex]?.limb ?? att.row?.hits?.[blowIndex]?.limb ?? "")) {
      dmg *= 1 + this.mods.punch_damage;
    }
    if (o === this.player) dmg *= (1 - this.mods.armor) * (o.hp < o.hpMax * MERCY.below ? MERCY.take : 1);
    dmg = Math.max(1, Math.round(dmg));
    o.hp = Math.max(0, o.hp - dmg);
    o.comboDamage += dmg;
    o.stunIdle = 0;
    if (o.state !== "dizzy") o.stun += dmg * 0.55;
    o.flash = tier.flash;
    if (!shot) {
      att.connected = true;
      att.lastContact = att.mt;
      att.hitstop = Math.max(att.hitstop, tier.stop + (counter ? 2 : 0) + (punish ? PUNISH.stop : 0)); // a trade keeps the longer stop
      att.meter = Math.min(METER_MAX, att.meter + (move.meter_gain ?? Math.round(dmg * 0.35)));
    } else att.meter = Math.min(METER_MAX, att.meter + (move.meter_gain ?? 10));
    o.hitstop = Math.max(o.hitstop, tier.stop + (counter ? 2 : 0) + (punish ? PUNISH.stop : 0));
    o.meter = Math.min(METER_MAX, o.meter + Math.round(dmg * 0.2));
    const dir = Math.atan2(o.y - att.y, o.x - att.x);
    const rushed = !shot && !!att.rushed;
    const jumpIn = !shot && !!att.air && o.onGround && o.z < 0.1;
    if (jumpIn) att.jumpHitAt = this.frame;
    o.landedBy = att.id;
    o.sentBy = att; // a body this blow sends flying is this fighter's weapon (bump.js)
    o.bowled = null;
    o.walled = false;
    this.stats.hits += att === this.player ? 1 : 0;
    if (att === this.player) this.stats.maxCombo = Math.max(this.stats.maxCombo, o.comboHits);
    const limb = att.row?.hits?.[blowIndex]?.limb ?? "";
    this.events.push({ type: "hit", att, o, tier: move.tier, damage: dmg, at, dir, counter, punish, target: !!target, combo: o.comboHits, key: att.moveKey,
      limb, shot, rushed, ex: !!move.isEx, ko: o.hp <= 0, bump: !!move.bump, frame: this.frame });
    const fell = swept ? o.stilts : 0;
    if (fell) this.topple(o, dir);
    if (o.hp <= 0) return this.ko(att, o, move, at, dir);
    // a blow with more to come keeps the foe close: another in the move, or the move's follow-up (a super's finisher)
    const more = !shot && att.row && (blowIndex < att.row.hits.length - 1 || (!!move.then && att.moves[move.then]));
    // SF6: a counter hit stuns 2 frames longer, a punish counter 4, a blow out of a rush 4, a jump-in 10: room for a
    // link. Only on foes: the hero alone against a pack would be combo'd far longer (the gate's bot fell 16/16 -> 13/16)
    const link = o.team === "enemy" ? (counter ? COUNTER_STUN : 0) + (punish ? PUNISH_STUN : 0) + (rushed ? RUSH.stun : 0) + (jumpIn ? JUMP_IN.stun : 0) : 0;
    this.react(o, move, dir, tier, limb, more, link + this.followHold(att, move, shot));
  }

  /** Frames a blow of a move with a follow-up ("then") holds the foe beyond its tier: the follow-up's own start-up,
   *  so a super finisher is guaranteed as in fighting games, not a link that drops. The bosses' too (user, 2026-12):
   *  their supers land whole, a harder game by choice (the gate's bot won 36 runs of 40 instead of 39). */
  followHold(att, move, shot) {
    const next = !shot && move.then && att.moves[move.then];
    if (!next) return 0;
    const row = att.char.clips[next.clip];
    return Math.ceil((row?.hits?.[0]?.window[0] ?? 0.2) * 60 * 1.1);
  }

  /** A stilt is kicked away: the walker comes down from its height, and fights on from the ground. */
  topple(o, dir) {
    o.z += o.stilts;
    o.toppled = o.stilts;
    o.stilts = 0;
    this.events.push({ type: "topple", f: o, dir, frame: this.frame });
  }

  react(o, move, dir, tier, limb, more = false, extra = 0) {
    const back = (k) => ((o.px = Math.cos(dir) * k * 9 * (more ? 0.15 : 1)), (o.py = Math.sin(dir) * k * 9 * (more ? 0.15 : 1)));
    const air = o.state === "launched" || o.state === "jump" || (o.state === "attack" && o.air) || o.z > 0.25;
    if (air || (move.on_hit === "launch" && !more)) {
      o.juggle += air ? 1 : 0;
      o.state = "launched";
      o.st = 0;
      o.onGround = false;
      o.vz = o.toppled ? 1.2 : air ? Math.max(o.vz, LAUNCH.up * 0.55) : LAUNCH.up;
      o.toppled = 0;
      o.vx = Math.cos(dir) * LAUNCH.back;
      o.vy = Math.sin(dir) * LAUNCH.back;
      o.z = Math.max(o.z, 0.05);
      this.setClip(o, "launched");
      o.t = REEL / 2;
      return;
    }
    o.yaw = wrap(dir + Math.PI); // turned toward the blow
    if (move.on_hit === "knockdown" && !more) {
      back(tier.push * 1.6);
      this.setState(o, "knockdown", "knockdown");
      o.t = REEL;
      return;
    }
    back(tier.push * (move.push ?? 1));
    o.state = "hitstun";
    o.st = 0;
    o.stunFrames = tier.stun + (move.on_hit === "spin" ? 8 : 0) + (move.on_hit === "crumple" ? 30 : 0) + extra;
    const side = limb.startsWith("l") ? "hurt_right" : "hurt_left";
    const clip = o.crouch ? "hurt_low" : move.on_hit === "spin" || move.tier === "heavy" || move.tier === "crit_finisher" ? "hurt_heavy"
      : move.tier === "medium" ? (o.comboHits % 2 ? "hurt_mid" : side) : "hurt";
    this.setClip(o, clip);
    o.t = REEL;
  }

  thrown(att, o, move) {
    const tier = TIERS[move.tier];
    const dmg = Math.round(move.damage * (o === this.player ? 1 - this.mods.armor : 1));
    o.hp = Math.max(0, o.hp - dmg);
    o.comboHits = 1;
    o.comboDamage = dmg;
    att.connected = true;
    att.lastContact = att.mt;
    att.hitstop = o.hitstop = tier.stop;
    att.meter = Math.min(METER_MAX, att.meter + 20);
    o.flash = tier.flash;
    const dir = att.yaw;
    const at = [o.x, o.y, o.z + 1.1];
    this.stats.throws += att === this.player ? 1 : 0;
    this.events.push({ type: "hit", att, o, tier: move.tier, damage: dmg, at, dir, counter: false, combo: 1, key: att.moveKey, throw: true,
      limb: "", ko: o.hp <= 0, frame: this.frame });
    if (o.hp <= 0) return this.ko(att, o, move, at, dir);
    o.yaw = wrap(dir + Math.PI);
    o.px = Math.cos(dir) * 1.6 * 9;
    o.py = Math.sin(dir) * 1.6 * 9;
    this.setState(o, "knockdown", "knockdown");
  }

  /** The body thrown over the shoulder meets the ground. */
  slam(att, o, move) {
    const tier = TIERS.heavy;
    const dmg = Math.max(1, Math.round(move.damage * (o === this.player ? 1 - this.mods.armor : 1)));
    o.hp = Math.max(0, o.hp - dmg);
    o.comboHits = 1;
    o.comboDamage = dmg;
    att.connected = true;
    att.lastContact = att.mt;
    att.hitstop = o.hitstop = tier.stop;
    att.meter = Math.min(METER_MAX, att.meter + 20);
    o.flash = tier.flash;
    const dir = Math.atan2(o.y - att.y, o.x - att.x);
    const at = [o.x, o.y, 0.35];
    this.stats.throws += att === this.player ? 1 : 0;
    this.events.push({ type: "hit", att, o, tier: "heavy", damage: dmg, at, dir, counter: false, combo: 1, key: att.moveKey, throw: true, slam: true,
      limb: "", ko: o.hp <= 0, frame: this.frame });
    if (o.hp <= 0) this.ko(att, o, move, at, dir, true);
  }

  /** laid: he is on the ground already (slam), so he does not fly. */
  ko(att, o, move, at, dir, laid = false) {
    o.state = "ko";
    o.st = 0;
    o.hp = 0;
    if (!laid) {
      o.vz = 4;
      o.z = Math.max(o.z, 0.05);
      o.onGround = false;
      o.px = Math.cos(dir) * 3 * 9;
      o.py = Math.sin(dir) * 3 * 9;
      this.setClip(o, "death");
      o.t = 0;
    }
    att.hitstop = o.hitstop = TIERS.crit_finisher.stop + 4;
    if (att === this.player) this.stats.ko++;
    this.events.push({ type: "ko", att, o, at, dir, frame: this.frame, last: o.team === "enemy" && this.foes(this.player).length === 0 });
  }

  // ---------- projectiles ----------

  shoot(f, move, row, fps) {
    f.spawned = true;
    if (this.projectiles.some((p) => p.owner === f)) return; // one at a time
    const blow = row.hits[0];
    const track = row.limbs?.[blow.limb];
    const p = track ? toWorld(f, track[Math.min(track.length - 1, Math.floor(f.t * fps + 1e-3))], f.scale) : toWorld(f, [0.7, 0, 1.2]);
    const s = { ...move.projectile, ...(move.projectile.by_button?.[f.button] ?? {}) };
    const h = f.heading ?? f.yaw;
    this.projectiles.push({ owner: f, move, x: p[0], y: p[1], z: Math.max(0.9, Math.min(1.35, p[2])), vx: Math.cos(h) * s.speed,
      vy: Math.sin(h) * s.speed, life: s.range / s.speed, size: s.size, damage: s.damage, look: s.look ?? "tide", id: this.nextId++, born: this.frame });
    this.events.push({ type: "shot", f, look: s.look ?? "tide", frame: this.frame });
  }

  moveShots() {
    const gone = new Set();
    for (const p of this.projectiles) {
      p.x += p.vx * STEP;
      p.y += p.vy * STEP;
      p.life -= STEP;
      if (p.life <= 0 || isOutside(this.shape, p.x, p.y, 6)) gone.add(p);
    }
    for (const a of this.projectiles) {
      for (const b of this.projectiles) {
        if (a.id >= b.id || a.owner.team === b.owner.team || gone.has(a) || gone.has(b)) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < a.size + b.size) {
          gone.add(a).add(b);
          this.stats.clashes++;
          this.events.push({ type: "clash", at: [(a.x + b.x) / 2, (a.y + b.y) / 2, a.z], frame: this.frame });
        }
      }
    }
    for (const p of this.projectiles) {
      if (gone.has(p)) continue;
      for (const o of this.foes(p.owner)) {
        if (this.untouchable(o) || o.state === "knockdown") continue;
        if (toCapsule([p.x, p.y, p.z], o.x, o.y, o.z, o.z + this.headAt(o)) > p.size + HURT_R) continue;
        const shot = { ...p.move, damage: p.damage ?? p.move.projectile.damage };
        const at = [p.x, p.y, p.z];
        const guard = this.blocks(o, p.owner, shot, { x: p.x - p.vx, y: p.y - p.vy });
        if (guard) this.block(p.owner, o, shot, at, true, guard === "shield");
        else this.hit(p.owner, o, shot, at, 0, true);
        gone.add(p);
        break;
      }
    }
    for (const p of gone) if (!this.events.some((e) => e.type === "clash" && e.frame === this.frame)) this.events.push({ type: "fizzle", p, frame: this.frame });
    this.projectiles = this.projectiles.filter((p) => !gone.has(p));
  }

  // ---------- bodies and the floor ----------

  separate() {
    const fs = this.fighters.filter((f) => f.state !== "ko");
    for (let i = 0; i < fs.length; i++) {
      for (let j = i + 1; j < fs.length; j++) {
        const a = fs[i];
        const b = fs[j];
        if (Math.abs(a.z - b.z) > 1.0 || a.state === "held" || b.state === "held") continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1e-6;
        const over = BODY_R * 2 - d;
        if (over <= 0) continue;
        const ux = dx / d;
        const uy = dy / d;
        a.x -= ux * over * 0.5;
        a.y -= uy * over * 0.5;
        b.x += ux * over * 0.5;
        b.y += uy * over * 0.5;
      }
    }
    for (const f of this.fighters) {
      if (f.sunk) {
        if (sink(f)) this.events.push({ type: "splash", f, at: [f.x, f.y, f.sunk.z], frame: this.frame });
        continue;
      }
      const was = [f.x, f.y];
      [f.x, f.y] = clampInto(this.shape, f.x, f.y, 0.4);
      const wet = f.sentBy && !f.walled ? plunge(this.level?.water, f, was, [f.x, f.y]) : null;
      if (wet) this.overEdge(f, wet, was);
      else if (f.sentBy && splat(f, was, [f.x, f.y])) this.wallHit(f, was);
      if (f.state === "ko" && f.z > 0) {
        f.vz -= GRAVITY * STEP;
        f.z = Math.max(0, f.z + f.vz * STEP);
        f.onGround = f.z === 0;
      }
    }
  }

  flow() {
    if (this.state !== "fight") return;
    const p = this.player;
    if (p.state === "ko") {
      if (p.st++ > 150) {
        this.state = "lost";
        this.events.push({ type: "lost", wave: this.wave, frame: this.frame });
      }
      return;
    }
    if (this.level) return chapterFlow(this);
    const left = this.fighters.some((f) => f.team === "enemy" && f.state !== "ko");
    if (left) return;
    this.clearT = (this.clearT ?? 0) + 1;
    if (this.clearT < 110) return;
    this.clearT = 0;
    this.stats.cleared++;
    p.hp = Math.min(p.hpMax, p.hp + Math.round(p.hpMax * (this.game.recover ?? RECOVER))); // breath between trials
    if (this.wave + 1 >= this.game.waves.length) {
      this.state = "won";
      this.setState(p, "win", "win");
      this.events.push({ type: "won", frame: this.frame });
      return;
    }
    this.state = "boon";
    this.choices = this.offer();
    this.events.push({ type: "boons", choices: this.choices, frame: this.frame });
  }

  /** Take this frame's events (sound, effects, HUD read them once). */
  drain() {
    const e = this.events;
    this.events = [];
    return e;
  }
}
