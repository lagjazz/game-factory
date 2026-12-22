// Cutscenes in a chapter (game.json level.scenes): lines spoken at a moment of the walk, the world held meanwhile.
//   "start"      as the chapter opens
//   "meet:N"     as group N comes for the hero (before a boss's name comes up)
//   "after:N"    once group N has fallen (before the boons, or the chapter's end after the last)
// A line is {who: a fighter key or "narrator", say, as?: the name shown instead of the fighter's}. A button moves on
// a line (not in its first LINE_MIN frames: a held button skips nothing unread), View skips the scene, the computer
// reads each line for its length. Each scene plays once a chapter: a retry does not read it again. Pure; sim.js calls
// these with itself.
import { heroesOf } from "./heroes.js";

export const LINE_MIN = 18; // frames a line stays before a button moves it on
const READ = { base: 70, per: 4 }; // the computer's reading time: frames, plus some for each character of the line

/** The lines of the scene at this moment, or null. */
export function sceneOf(level, key) {
  const lines = level?.scenes?.[key];
  return Array.isArray(lines) && lines.length ? lines : null;
}

/** Starts the scene at this moment if there is one not yet played; then() runs once it is over. True if it started. */
export function beginScene(sim, key, then = null) {
  const lines = sim.opts?.scenes === false ? null : sceneOf(sim.level, key);
  sim.played ??= new Set();
  if (!lines || sim.played.has(key)) return false;
  sim.played.add(key);
  sim.scene = { key, lines, i: 0, t: 0, was: sim.state, then };
  sim.state = "scene";
  say(sim);
  return true;
}

// A hero's line (any of game.heroes) is spoken by whoever plays: by the hero it was written for under its "as", by
// another under that one's "call". "by" gives a line other words when that hero plays (a thug's 小子 to her is 丫头).
function say(sim) {
  const line = sim.scene.lines[sim.scene.i];
  const p = sim.player;
  const hero = heroesOf(sim.game).includes(line.who);
  const f = line.who === "narrator" || line.who === "npc" ? null : hero ? p : nearest(sim, line.who);
  const name = hero && line.who !== p.key ? p.def.call ?? p.def.name : line.as ?? f?.def.name ?? "";
  for (const [key, clip] of Object.entries(line.act ?? {})) {
    const a = key === "hero" ? p : nearest(sim, key) ?? sim.fighters.find((x) => x.key === key);
    if (a?.char.clips[clip]) Object.assign(a, { acting: clip, actT: 0 });
  }
  // place: {fighter key: [dx, dy]} metres from the hero: he is brought there, the two face to face
  for (const [key, [dx, dy]] of Object.entries(line.place ?? {})) {
    const a = sim.fighters.find((x) => x.key === key);
    if (!a) continue;
    Object.assign(a, { x: p.x + dx, y: p.y + dy, z: 0, yaw: Math.atan2(-dy, -dx) });
    p.yaw = Math.atan2(dy, dx);
  }
  sim.events.push({ type: "line", line, who: hero ? p.key : line.who, say: line.by?.[p.key] ?? line.say ?? "", name, f, i: sim.scene.i,
    of: sim.scene.lines.length, frame: sim.frame });
}

function nearest(sim, key) {
  const p = sim.player;
  const all = sim.fighters.filter((f) => f.key === key && f.state !== "ko");
  return all.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0] ?? null;
}

/** One frame of the scene: the next line on a button (or the computer's reading time), the end on View. */
export function sceneStep(sim, controls, auto) {
  const s = sim.scene;
  s.t++;
  const line = s.lines[s.i];
  const next = auto ? s.t >= READ.base + READ.per * (line.say ?? "").length : (line.hold && s.t >= line.hold) || s.t > LINE_MIN && (controls.pressed?.length > 0 || !!controls.jump);
  if (controls.lock && !auto) return endScene(sim);
  if (!next) return;
  s.i++;
  s.t = 0;
  if (s.i >= s.lines.length) return endScene(sim);
  say(sim);
}

/** After the bodies' own step: whoever acts keeps the pose of the scene (a looped gesture goes round, a pose holds). */
export function holdActs(sim) {
  for (const f of sim.fighters) {
    if (!f.acting) continue;
    const row = f.char.clips[f.acting];
    f.actT += 1 / 60;
    f.clip = f.acting;
    f.t = row.loop ? f.actT % row.duration : Math.min(f.actT, row.duration - 0.02);
  }
}

function endScene(sim) {
  const s = sim.scene;
  sim.scene = null;
  for (const f of sim.fighters) if (f.acting) ((f.acting = null), f.state === "idle" && sim.setState(f, "idle", "idle"));
  sim.state = s.was === "scene" ? "fight" : s.was;
  sim.events.push({ type: "scene_end", key: s.key, frame: sim.frame });
  s.then?.();
}
