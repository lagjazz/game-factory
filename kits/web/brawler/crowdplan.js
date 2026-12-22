// What the street's people do (game.json arena.crowd), frame by frame: their day while it is quiet, watching and
// cheering while there is a fight, out of the way when it comes too near. Pure; crowd.js draws them.
//
// A row is {who, at: [x, y], yaw (degrees, the way they face), do, path?, back?}. do: "talk" | "stand" | "watch" |
// "walk" (path: two points, to and fro). back: the y they may retreat to (the wall behind them).

const SEE = 17; // metres from which a fight turns heads
const NEAR = 2.3; // a fighter this close: get back
const WALK = 1.15;
const RUN = 3.4;
const DAY = { talk: ["talk1", "talk2", "listen", "talk1"], stand: ["idle1", "idle2", "idle1", "listen"], watch: ["idle1", "listen", "idle2"], walk: ["walk"] };
const CHEER = { girl: ["cheer", "claphands"], man: ["hands_up", "claphands"], boy: ["hands_up", "claphands"] };

/** Which set of motions a model uses: women and grannies "girl", boys "boy", the rest "man". */
export function setOf(who) {
  if (/^child.*_m$/.test(who)) return "boy";
  return /(_f$|^granny|^girl)/.test(who) ? "girl" : "man";
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function dice(p) {
  p.seed = (p.seed * 16807) % 2147483647;
  return p.seed / 2147483647;
}

export function makePeople(rows) {
  return rows.map((r, i) => ({ ...r, i, set: setOf(r.who), home: [...r.at], x: r.at[0], y: r.at[1], yaw: ((r.yaw ?? -90) * Math.PI) / 180, face: ((r.yaw ?? -90) * Math.PI) / 180,
    seed: 7919 * (i + 3), mood: "day", clip: DAY[r.do ?? "stand"][0], left: 1 + (i % 5) * 0.7, leg: 1, excited: 0, delay: 0 }));
}

function pick(p, clips) {
  p.clip = clips[Math.floor(dice(p) * clips.length)];
  p.left = 3 + dice(p) * 5;
}

function turn(p, to, dt, rate = 5) {
  p.yaw = wrap(p.yaw + wrap(to - p.yaw) * Math.min(1, dt * rate));
}

function go(p, [x, y], speed, dt) {
  const dx = x - p.x;
  const dy = y - p.y;
  const d = Math.hypot(dx, dy);
  if (d < speed * dt + 0.02) return ((p.x = x), (p.y = y), true);
  p.x += (dx / d) * speed * dt;
  p.y += (dy / d) * speed * dt;
  turn(p, Math.atan2(dy, dx), dt, 9);
  p.clip = speed > 2 ? "run" : "walk";
  return false;
}

/** One frame. world: {fight: {x, y, fighters: [{x, y}]} | null, scene, cheer (0..1: a blow worth a shout just landed)}. */
export function stepPeople(people, world, dt) {
  for (const p of people) {
    const f = world.fight;
    const d = f ? Math.hypot(f.x - p.x, f.y - p.y) : Infinity;
    const threat = f?.fighters.find((o) => Math.hypot(o.x - p.x, o.y - p.y) < NEAR);
    if (threat) {
      const back = p.back ?? p.home[1];
      const side = p.x >= threat.x ? 1 : -1;
      p.refuge = [p.home[0] + side * 1.6, Math.max(back, p.home[1])];
      p.mood = "flee";
    }
    if (p.mood === "flee") {
      if (!go(p, p.refuge, RUN, dt)) continue;
      p.mood = "watch";
      p.left = 0;
    }
    if (d < SEE) {
      if (p.mood !== "watch") ((p.mood = "watch"), (p.left = 0));
      turn(p, Math.atan2(f.y - p.y, f.x - p.x), dt);
      if (world.cheer > 0 && p.excited <= 0 && dice(p) < 0.35 + world.cheer * 0.65) {
        p.clip = CHEER[p.set][Math.floor(dice(p) * 2)];
        p.excited = p.left = 1.8 + dice(p) * 1.6;
      }
      p.excited -= dt;
      p.left -= dt;
      if (p.left <= 0) pick(p, DAY.watch);
      continue;
    }
    p.excited = 0;
    if (p.mood === "watch") p.mood = "home";
    if (p.mood === "home") {
      if (!go(p, p.home, WALK * 1.3, dt)) continue;
      p.mood = "day";
      p.left = 0;
    }
    if (p.do === "walk" && p.path) {
      if (go(p, p.path[p.leg], WALK, dt)) p.leg = (p.leg + 1) % p.path.length;
      continue;
    }
    turn(p, p.face, dt, 3);
    p.left -= dt;
    if (p.left <= 0) pick(p, DAY[p.do ?? "stand"] ?? DAY.stand);
  }
}
