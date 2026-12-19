// A chapter played as one long walk (game.json "level", kits/web/brawler/level.js): the hero explores, walks into an
// encounter, the fight is held in a ring until the last foe falls, and a checkpoint is kept. Pure; sim.js calls these
// with itself. sim.wave is the encounter ahead (the one being fought, during one); sim.phase "explore" | "encounter".
import { clampWalk, routeTarget, spawnRing } from "./level.js";

const CLEAR_WAIT = 60; // frames after the last foe falls before the ring drops
const BOSS_INTRO = 90; // frames the world holds while a boss's name comes up

/** Where the hero stands at the start of section i: the level's start, or where encounter i-1 was won. */
export function checkpoint(level, i) {
  return (i === 0 ? level.start : level.encounters[i - 1].at).slice(0, 2);
}

/** Back to the checkpoint before encounter i (a new chapter, or a retry after a loss): no foes, no ring. */
export function enterSection(sim, i) {
  sim.wave = i;
  sim.fighters = sim.fighters.filter((f) => f.team === "player");
  sim.projectiles = [];
  sim.ring = null;
  sim.phase = "explore";
  sim.clearT = 0;
  const p = sim.player;
  const [x, y] = clampWalk(sim.shape, ...checkpoint(sim.level, i), 0.6);
  Object.assign(p, { x, y, px: 0, py: 0, target: null });
  sim.state = "intro";
  sim.stateT = 40;
  sim.events.push({ type: "section", wave: i, frame: sim.frame });
}

/** The hero walked into encounter i: its foes come in and the ring goes up. */
export function startEncounter(sim, i) {
  const enc = sim.level.encounters[i];
  const p = sim.player;
  const keys = [...(enc.enemies ?? []).flatMap((e) => Array(e.count ?? 1).fill(e.fighter)), ...(enc.boss ? [enc.boss] : [])];
  const at = spawnRing(sim.shape, enc, [p.x, p.y], keys.length);
  keys.forEach((k, n) => {
    const f = sim.spawn(k, "enemy", at[n][0], at[n][1]);
    f.yaw = Math.atan2(p.y - f.y, p.x - f.x);
  });
  sim.ring = { x: enc.at[0], y: enc.at[1], r: enc.ring ?? 10 };
  sim.phase = "encounter";
  if (enc.boss) ((sim.state = "intro"), (sim.stateT = BOSS_INTRO));
  sim.events.push({ type: "wave", wave: i, name: enc.name, boss: enc.boss ? sim.game.fighters[enc.boss] : null, encounter: true, frame: sim.frame });
}

/** The chapter's turn of play, once a frame while fighting (the hero still standing). */
export function chapterFlow(sim) {
  const p = sim.player;
  const enc = sim.level.encounters[sim.wave];
  if (sim.phase === "explore") {
    if (enc && Math.hypot(p.x - enc.at[0], p.y - enc.at[1]) <= (enc.r ?? 4)) startEncounter(sim, sim.wave);
    return;
  }
  if (sim.fighters.some((f) => f.team === "enemy" && f.state !== "ko")) return;
  if (++sim.clearT < CLEAR_WAIT) return;
  sim.clearT = 0;
  sim.stats.cleared++;
  sim.ring = null;
  sim.phase = "explore";
  sim.fighters = sim.fighters.filter((f) => f.team === "player");
  p.hp = Math.min(p.hpMax, p.hp + Math.round(p.hpMax * (sim.level.recover ?? 0.15)));
  sim.events.push({ type: "cleared", wave: sim.wave, name: enc.name, frame: sim.frame });
  sim.wave++;
  if (sim.wave >= sim.level.encounters.length) {
    sim.state = "won";
    sim.setState(p, "win", "win");
    sim.events.push({ type: "won", frame: sim.frame });
  } else if (enc.boon) {
    sim.state = "boon";
    sim.choices = sim.offer();
    sim.events.push({ type: "boons", choices: sim.choices, frame: sim.frame });
  }
}

/** While a ring stands, nobody leaves it. */
export function keepInRing(sim, f) {
  const g = sim.ring;
  if (!g || f.state === "ko") return;
  const dx = f.x - g.x;
  const dy = f.y - g.y;
  const d = Math.hypot(dx, dy);
  const max = g.r - 0.4;
  if (d > max) ((f.x = g.x + (dx / d) * max), (f.y = g.y + (dy / d) * max));
}

/** The computer hero between fights: on along the route to the next encounter, running. */
export function heroWay(sim, f) {
  const enc = sim.level.encounters[sim.wave];
  if (!enc) return {};
  const [tx, ty] = routeTarget(sim.level, [f.x, f.y], enc.at);
  const a = Math.atan2(ty - f.y, tx - f.x);
  return { sx: Math.cos(a), sy: Math.sin(a), run: true };
}
