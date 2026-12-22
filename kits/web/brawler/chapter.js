// A chapter played as one long walk (game.json "level", kits/web/brawler/level.js): the hero explores; the group of
// foes ahead is already standing at its posts (posted while still off screen) and comes for him when he nears it or
// strikes one of them; once its last foe falls a checkpoint is kept. Nothing holds a fight in: the hero may walk away,
// and the foes follow. Pure; sim.js calls these with itself. sim.wave is the group ahead (the one being fought, during
// a fight); sim.phase "explore" | "encounter".
import { clampWalk, routeTarget, postsOf } from "./level.js";
import { beginScene } from "./scenes.js";

const CLEAR_WAIT = 60; // frames after the last foe falls before the walk goes on
const BOSS_INTRO = 90; // frames the world holds while a boss's name comes up
const POST_R = 30; // metres from a group's spot at which its foes are put at their posts (beyond the screen's edge)
const WAKE_R = 8; // metres from a group's spot at which it comes for the hero, unless the encounter says (r)

/** Where the hero stands at the start of section i: the level's start, or where encounter i-1 was won. */
export function checkpoint(level, i) {
  return (i === 0 ? level.start : level.encounters[i - 1].at).slice(0, 2);
}

/** Back to the checkpoint before encounter i (a new chapter, or a retry after a loss): only the group ahead, posted. */
export function enterSection(sim, i) {
  sim.wave = i;
  sim.fighters = sim.fighters.filter((f) => f.team === "player");
  sim.projectiles = [];
  sim.posted = -1;
  sim.phase = "explore";
  sim.clearT = 0;
  const p = sim.player;
  const [x, y] = clampWalk(sim.shape, ...checkpoint(sim.level, i), 0.6);
  Object.assign(p, { x, y, px: 0, py: 0, target: null });
  sim.state = "intro";
  sim.stateT = 40;
  sim.events.push({ type: "section", wave: i, frame: sim.frame });
  postGroup(sim);
}

/** The group ahead stands at its posts once the hero is within POST_R of it: idle, facing the way he comes. */
export function postGroup(sim) {
  const i = sim.wave;
  const enc = sim.level.encounters[i];
  const p = sim.player;
  if (!enc || sim.posted === i || Math.hypot(p.x - enc.at[0], p.y - enc.at[1]) > POST_R) return;
  sim.posted = i;
  const keys = [...(enc.enemies ?? []).flatMap((e) => Array(e.count ?? 1).fill(e.fighter)), ...(enc.boss ? [enc.boss] : [])];
  const at = postsOf(sim.shape, enc, [p.x, p.y], keys.length);
  keys.forEach((k, n) => {
    const f = sim.spawn(k, "enemy", at[n][0], at[n][1]);
    f.yaw = Math.atan2(p.y - f.y, p.x - f.x);
    Object.assign(f.memory, { asleep: true, group: i, post: at[n] });
  });
}

const groupOf = (sim, i) => sim.fighters.filter((f) => f.team === "enemy" && f.memory.group === i);

/** Group i comes for the hero: he came near, or struck one of them. */
export function startEncounter(sim, i) {
  const enc = sim.level.encounters[i];
  if (sim.posted !== i) postGroup(sim);
  for (const f of groupOf(sim, i)) f.memory.asleep = false;
  sim.phase = "encounter";
  // the group's scene first (its words), then its name comes up
  const comes = () => {
    if (enc.boss) ((sim.state = "intro"), (sim.stateT = BOSS_INTRO));
    sim.events.push({ type: "wave", wave: i, name: enc.name, boss: enc.boss ? sim.game.fighters[enc.boss] : null, encounter: true, frame: sim.frame });
  };
  if (!beginScene(sim, `meet:${i}`, comes)) comes();
}

/** The chapter's turn of play, once a frame while fighting (the hero still standing). */
export function chapterFlow(sim) {
  const p = sim.player;
  const enc = sim.level.encounters[sim.wave];
  if (sim.phase === "explore") {
    if (!enc) return;
    postGroup(sim);
    const near = Math.hypot(p.x - enc.at[0], p.y - enc.at[1]) <= (enc.r ?? WAKE_R);
    const struck = sim.posted === sim.wave && groupOf(sim, sim.wave).some((f) => f.hp < f.hpMax);
    if (near || struck) startEncounter(sim, sim.wave);
    return;
  }
  if (sim.fighters.some((f) => f.team === "enemy" && f.state !== "ko")) return;
  if (sim.fighters.some((f) => f.sunk && !f.drowned)) return; // the last of them is still going under (water.js)
  if (++sim.clearT < CLEAR_WAIT) return;
  sim.clearT = 0;
  sim.stats.cleared++;
  sim.phase = "explore";
  p.hp = Math.min(p.hpMax, p.hp + Math.round(p.hpMax * (sim.level.recover ?? 0.15)));
  sim.events.push({ type: "cleared", wave: sim.wave, name: enc.name, frame: sim.frame });
  const done = sim.wave;
  sim.wave++;
  const next = () => {
    sim.fighters = sim.fighters.filter((f) => f.team === "player"); // the fallen stay till their scene is over
    if (sim.wave >= sim.level.encounters.length) {
      sim.state = "won";
      sim.setState(p, "win", "win");
      sim.events.push({ type: "won", frame: sim.frame });
    } else if (enc.boon) {
      sim.state = "boon";
      sim.choices = sim.offer();
      sim.events.push({ type: "boons", choices: sim.choices, frame: sim.frame });
    }
  };
  if (!beginScene(sim, `after:${done}`, next)) next();
}

/** The computer hero between fights: on along the route to the next encounter, running. */
export function heroWay(sim, f) {
  const enc = sim.level.encounters[sim.wave];
  if (!enc) return {};
  const [tx, ty] = routeTarget(sim.level, [f.x, f.y], enc.at);
  const a = Math.atan2(ty - f.y, tx - f.x);
  // wedged between a crate and the edge of the street: a moment sideways, one way and then the other
  const m = f.memory;
  if (Math.hypot(f.x - (m.wayX ?? 1e9), f.y - (m.wayY ?? 1e9)) > 0.6) Object.assign(m, { wayX: f.x, wayY: f.y, wayAt: sim.frame });
  const stuck = sim.frame - (m.wayAt ?? sim.frame);
  const side = stuck > 45 ? a + (Math.floor(stuck / 45) % 2 ? 1 : -1) * 1.9 : a;
  return { sx: Math.cos(side), sy: Math.sin(side), run: true };
}
