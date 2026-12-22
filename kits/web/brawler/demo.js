// The demo (?demo=1): every move of the hero, then its combos, played one at a time on a dummy that stands still and
// never dies, so each can be watched slowed down (main.js runs it at a tenth of the speed; [ and ] change that,
// N skips, B goes back, R plays the move again). Pure: no DOM, no three.
//
// The moves are done the way a player does them: the stick and buttons go through the input log, so the demo shows
// what the inputs really do, not a clip played on its own.

import { parseInput } from "./inputs.js";
import { notation, easy } from "./notation.js";

const KIND_ORDER = ["normal", "special", "super", "throw"];
const STICK = { 5: [0, 0], 6: [1, 0], 4: [-1, 0], 2: [0, -1], 8: [0, 1], 3: [0.7, -0.7], 1: [-0.7, -0.7], 9: [0.7, 0.7], 7: [-0.7, 0.7] };
const GAP = 1.3; // metres from the hero to the dummy
const FAR = 4.5; // for a projectile, so the ball is seen in flight
const GRAB = 0.8; // for a throw: within reach (rules.js THROW_REACH)
const LEAD = 24; // frames standing before the move
const REST = 40; // frames after everyone is back on their feet
const WAIT = 150; // at most this many frames for a blow to land before the next one of a combo is thrown anyway
const WATCH = 420; // at most this long for the dust to settle

/** Controls, one per frame, that start `move` for a hero facing +x (the dummy's side). */
export function framesFor(move) {
  const inp = parseInput(move.input);
  const button = inp.button === "P" ? "HP" : inp.button === "K" ? "HK" : inp.button;
  const pressed = button === "LP+LK" ? ["LP", "LK"] : [button];
  const at = (d, extra = {}) => ({ sx: STICK[d][0], sy: STICK[d][1], ...extra });
  if (inp.air) return [{ jump: true }, ...Array(8).fill({}), { pressed }];
  if (inp.charge) return [...Array(40).fill(at(inp.charge)), at("6", { pressed })];
  if (inp.motion === "2" && move.kind === "normal") return [{ crouch: true }, { crouch: true }, { crouch: true, pressed }];
  if (!inp.motion) return [{ pressed }];
  const digits = [...inp.motion];
  return digits.flatMap((d, i) => (i === digits.length - 1 ? [at(d), at(d, { pressed })] : [at(d), at(d)]));
}

/** What the demo plays: [{title, how, seq: [move keys]}]. */
export function demoList(game) {
  const fighter = game.fighters[game.player];
  const moves = game.movesets[fighter.moves];
  const keys = Object.keys(moves).filter((k) => moves[k].kind !== "follow");
  const rank = (k) => KIND_ORDER.indexOf(moves[k].kind);
  const singles = keys.sort((a, b) => rank(a) - rank(b)).map((k) => {
    const m = moves[k];
    const how = [notation(m.input), easy(m) && `or ${easy(m)}`].filter(Boolean).join("  ");
    return { title: m.name ?? k, how, seq: [k] };
  });
  const combo = (title, seq) => ({ title, how: seq.map((k) => notation(moves[k].input)).join(" ▸ "), seq });
  const combos = (fighter.combos ?? []).filter((c) => c.seq.every((k) => moves[k])).map((c) => combo(`Combo: ${c.name}`, c.seq));
  // two showcase routes when the moves exist: a chain cancelled into the rising special, and launch then juggle
  const by = (pred) => keys.find((k) => pred(moves[k]));
  const jab = by((m) => m.input === "LP");
  const heavy = by((m) => m.input === "HP");
  const riser = by((m) => m.kind === "special" && m.on_hit === "launch");
  const launcher = by((m) => m.kind === "normal" && m.on_hit === "launch");
  const shown = [];
  if (jab && heavy && riser) shown.push(combo("Combo: chain into a special", [jab, jab, heavy, riser]));
  if (launcher && riser) shown.push(combo("Combo: launch and juggle", [launcher, riser]));
  return [...singles, ...combos, ...shown];
}

export class Demo {
  constructor(sim, game) {
    this.sim = sim;
    this.game = game;
    this.list = demoList(game);
    this.index = 0;
    // the plainest foe for a dummy (the least health: a thug, not a boss)
    const foes = Object.keys(game.fighters).filter((k) => k !== game.player);
    this.dummyKey = foes.sort((a, b) => game.fighters[a].hp - game.fighters[b].hp)[0];
    const p = sim.player;
    this.home = [p.x, p.y];
    sim.level = null; // no chapter flow: nobody walks up, the fight never ends
    sim.state = "fight";
    this.begin();
  }

  get entry() {
    return this.list[this.index] ?? null;
  }

  /** Jump to entry i (wraps), set the scene again. */
  go(i) {
    this.index = ((i % this.list.length) + this.list.length) % this.list.length;
    this.begin();
  }

  begin() {
    const { sim } = this;
    const e = this.entry;
    sim.projectiles = [];
    sim.fighters = sim.fighters.filter((f) => f.team === "player");
    const [hx, hy] = this.home;
    const first = e && this.moves()[e.seq[0]];
    const gap = first?.projectile ? FAR : first?.kind === "throw" ? GRAB : GAP;
    this.dummy = sim.spawn(this.dummyKey, "enemy", hx + gap, hy);
    const p = sim.player;
    for (const f of [p, this.dummy]) {
      Object.assign(f, { state: "idle", clip: "idle", st: 0, t: 0, z: 0, vz: 0, vx: 0, vy: 0, px: 0, py: 0, stun: 0, stunFrames: 0, juggle: 0,
        move: null, moveKey: null, air: false, onGround: true, hp: 99999, hpMax: 99999, hitstop: 0, invuln: 0, open: 0, holding: null, lying: false });
    }
    Object.assign(p, { x: hx, y: hy, yaw: 0, meter: 300, target: this.dummy.id });
    Object.assign(this.dummy, { yaw: Math.PI, def: { ...this.dummy.def, ai: { skill: 0, aggro: 0 } } });
    this.dummy.memory = { plan: { range: GAP }, next: 1e12 };
    sim.state = "fight";
    this.phase = "lead";
    this.t = 0;
    this.step = 0; // which move of the entry's seq
    this.queue = [];
  }

  moves() {
    return this.game.movesets[this.game.fighters[this.game.player].moves];
  }

  /** The controls for the hero this step; moves the demo on. */
  controls() {
    if (!this.entry) return {};
    const p = this.sim.player;
    this.dummy.memory.next = 1e12;
    if (this.dummy.hp < 50000) this.dummy.hp = 99999;
    p.hp = 99999;
    this.t++;
    if (this.phase === "lead") {
      if (this.t >= LEAD) {
        Object.assign(this, { phase: "go", t: 0, startsAt: p.starts ?? 0, queue: framesFor(this.moves()[this.entry.seq[0]]) });
      }
      return {};
    }
    if (this.phase === "go") {
      const seq = this.entry.seq;
      // a crouching combo keeps the crouch held between its blows, as a player would
      const low = (k) => this.moves()[k]?.input?.startsWith("2") && this.moves()[k].kind === "normal";
      const hold = low(seq[this.step]) ? { crouch: true } : {};
      if (this.queue.length) return { ...hold, ...this.queue.shift() };
      // this step's own blow: begun since its buttons went in (a chained jab after a jab is a new start)
      const doing = p.moveKey === seq[this.step] && p.state === "attack" && (p.starts ?? 0) > this.startsAt;
      const next = this.step + 1 < seq.length;
      // the next blow of a combo goes in as soon as this one landed (a cancel), or when it is over
      if (next && ((doing && (p.connected || p.blocked)) || (!doing && this.t > 6) || this.t > WAIT)) {
        this.step++;
        this.t = 0;
        this.startsAt = p.starts ?? 0;
        this.queue = framesFor(this.moves()[seq[this.step]]);
        return { ...hold, ...this.queue.shift() };
      }
      if (!next && this.t > 6) ((this.phase = "watch"), (this.t = 0));
      return hold;
    }
    // watch: until both are standing again, then a short rest
    const calm = (f) => ["idle", "walk", "crouch", "block"].includes(f.state) && f.z <= 0.01;
    if (!(calm(p) && calm(this.dummy)) && this.t < WATCH) this.rested = 0;
    else if (++this.rested > REST) {
      this.index++;
      if (this.entry) this.begin();
    }
    return {};
  }
}
