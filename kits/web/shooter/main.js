// Runs one squad shooter level. Started by core/main.js. ?bot=1 lets the computer play (the gate);
// ?seed=N picks the dice. Do not edit: change game.json instead.
import { Sound } from "../core/audio.js";
import { playerBot } from "./ai.js";
import { GEAR } from "./gear.js";
import { Hud } from "./hud.js";
import { listen } from "./input.js";
import { Shooter, STEP } from "./sim.js";
import { feel } from "./feel.js";
import { makeThump, makeTink } from "./synth.js";
import { createView } from "./view.js";
import { levelCount, levelOf } from "../td/levels.js";
import { makeFilm, sceneFor } from "./film.js";
import { checkpointOf, resume } from "./checkpoint.js";

const query = new URLSearchParams(location.search);
// what each gun sounds like, and how often one sound may start (a fast gun is not a hundred sounds at once)
const GUN = { rifle: ["rifle", 0.75, 0.03, 0.35], shotgun: ["shotgun", 0.95, 0.2, 0.7], sniper: ["sniper", 1, 0.3, 0.8], smg: ["smg", 0.6, 0.03, 0.25], rifle_ally: ["rifle", 0.5, 0.06, 0.25], carbine: ["enemy", 0.55, 0.05, 0.25], mg: ["mg", 0.55, 0.06, 0.3], cannon: ["cannon", 1, 0.3, 1.6], launcher: ["launcher", 0.8, 0.2, 0.6], lmg: ["mg", 0.75, 0.05, 0.4], glauncher: ["launcher", 0.5, 0.2, 0.5], rail: ["cannon", 0.55, 0.3, 1.1], hushed: ["dry", 0.5, 0.03, 0.15], flamer: ["whiz", 0.35, 0.12, 0.05], e_flamer: ["whiz", 0.3, 0.14, 0.05], e_shotgun: ["shotgun", 0.7, 0.2, 0.5], e_sniper: ["sniper", 0.9, 0.3, 0.7], e_lobber: ["launcher", 0.45, 0.2, 0.4], e_smg: ["smg", 0.45, 0.05, 0.2], minigun: ["mg", 0.8, 0.045, 0.45], mortar: ["launcher", 0.7, 0.3, 0.7], rockets: ["launcher", 0.8, 0.15, 0.7], twin: ["cannon", 1, 0.2, 1.7], coax: ["mg", 0.4, 0.08, 0.25],
  plasma: ["plasma", 0.7, 0.04, 0.3], arc: ["arc", 0.7, 0.08, 0.3], walker_gun: ["mg", 0.9, 0.05, 0.6], walker_shells: ["cannon", 0.9, 0.3, 1.5], heavygun: ["mg", 0.95, 0.05, 0.6], sentry_gun: ["smg", 0.5, 0.05, 0.2],
  e_plasma: ["plasma", 0.45, 0.05, 0.15], e_lance: ["sniper", 0.9, 0.3, 0.7], e_globe: ["launcher", 0.45, 0.2, 0.4], e_sting: ["plasma", 0.3, 0.06, 0.1], e_repeater: ["mg", 0.45, 0.06, 0.25], b_repeater: ["mg", 0.75, 0.05, 0.45], b_globes: ["launcher", 0.6, 0.25, 0.6], b_fire: ["whiz", 0.4, 0.12, 0.05], b_bolts: ["plasma", 0.65, 0.07, 0.3] };
const STRUCK = { body: "flesh", wall: "concrete", ground: "dirt", vehicle: "metal", shield: "metal", drum: "metal" }; // what a bullet sounds like on what it hit

export async function run(whole, gf, loading = { say() {}, done() {} }) {
  // ?op: the operation (war map, a new map each sortie, squad): op/run.js. Without it, the campaign.
  if (whole.operation && query.has("op")) return (await import("./op/run.js")).runOperation(whole, gf, loading, playLevel, envOf);
  // levels: game.json is level 1, each of its "levels" a later one; ?level=N picks one, winning opens the next
  const count = levelCount(whole);
  const level = Math.min(count, Math.max(1, Math.floor(Number(query.get("level") ?? 1)) || 1));
  const game = levelOf(whole, level);
  Object.assign(gf, { level, levels: count });
  loading.say("Map");
  const env = await envOf(level - 1);
  const bot = query.has("bot");
  const heading = count > 1 ? `Level ${level} of ${count}: ${game.title}` : game.title;
  const op = whole.operation && !bot ? "\n\nOr press O for the OPERATION: a war map, a new map every sortie, a squad that grows." : "";
  await playLevel(game, env, gf, loading, {
    heading,
    intro: (game.intro ?? "") + op,
    onKey: (e) => {
      if (whole.operation && e.code === "KeyO") location.search = "?op";
    },
    // the end: the next level (a fresh page: its ground, light and town load clean), or this one again
    after: async (result, sim, hud, kept) => {
      const acc = sim.stats.shots ? Math.round((sim.stats.hits / sim.stats.shots) * 100) : 0;
      const minutes = `${Math.floor(sim.time / 60)}:${String(Math.round(sim.time % 60)).padStart(2, "0")}`;
      const next = result === "win" && level < count && !bot ? levelOf(whole, level + 1) : null;
      const go = next ? `Click for level ${level + 1}: ${next.title}` : result === "win" && count > 1 && level === count ? "All levels won. Click to play this one again" : kept && result === "lose" ? `Click to go on from ${kept.name}` : "Click to play again";
      await hud.show(result === "win" ? (count > 1 ? `Level ${level} secured` : "Area secured") : "Killed in action", `Time ${minutes}   Kills ${sim.stats.kills}   Accuracy ${acc}%   Grenades ${sim.stats.grenades}`, go);
      if (!next) return "again";
      const q = new URLSearchParams(location.search);
      q.set("level", String(level + 1));
      location.search = q.toString();
      return "leave";
    },
  });
}

/** The ground and light of level n (0-based), as gf web-build baked it. */
export async function envOf(n) {
  const answer = await fetch(`./assets/env/${n}/env.json`);
  if (!answer.ok) throw new Error(`env.json: ${answer.status}`);
  return { ...(await answer.json()), dir: `./assets/env/${n}/` };
}

/**
 * Play one map: the view, sound, hud and the 60 Hz loop. `after(result, sim, hud)` is awaited at the end; it returns
 * "again" (the same map, the next seed) or "leave" (the page goes elsewhere).
 */
export async function playLevel(game, env, gf, loading, { heading, intro, after, onKey }) {
  let seed = Number(query.get("seed") ?? 1);
  let kept = null; // the last checkpoint (works maps)
  let sim = new Shooter(game, seed);
  const bot = query.has("bot");
  const stage = document.getElementById("stage");
  const view = await createView(stage, game, sim, env, loading.say);
  const sound = new Sound(game.sounds);
  const thump = makeThump(sound);
  const tink = makeTink(sound);
  let tinkAt = 0;
  view.hooks.onTink = (kind, at) => {
    if (gf.clock < tinkAt) return;
    tinkAt = gf.clock + 0.035;
    tink.play(kind, closeness(at, 9));
  };
  const hud = new Hud(document.getElementById("hud"), game);
  let running = false;
  let paused = false;
  const input = listen(stage, view, { onPause: () => running && !film.playing && (paused = !paused) });
  const film = (gf.film = makeFilm(view, hud, { sound: (name, at) => sound.play(name, 0.7, 0, { far: 0.2, tail: 0.3 }) }));
  const films = !query.has("nofilm") && (!bot || query.has("films"));
  const told = new Set(); // scenes seen: a second try goes straight in
  const scene = async (when) => {
    const s = films && !told.has(when) && sceneFor(game, when);
    if (!s) return;
    told.add(when);
    await film.play(s);
  };
  const mods = Object.values(import.meta.glob("../../mods.js", { eager: true }))[0]?.default;
  mods?.start?.({ game, view, sound, hud });

  let heard = {};
  const say = (name, volume, at, every = 0.05) => {
    if (gf.clock < (heard[name] ?? 0)) return;
    heard[name] = gf.clock + every;
    const p = sim.player;
    const d = at ? Math.hypot(at[0] - p.x, at[1] - p.y) : 0;
    const pan = at ? Math.max(-1, Math.min(1, (at[0] - p.x) / 18)) : 0;
    sound.play(name, volume * Math.max(0.15, 1 - d / 45), pan, { far: Math.min(1, d / 40), tail: d > 15 ? 0.25 : 0.1 });
  };
  const later = (seconds, f) => setTimeout(f, seconds * 1000);
  const closeness = (at, reach = 40) => (at ? Math.max(0, 1 - Math.hypot(at[0] - sim.player.x, at[1] - sim.player.y) / reach) : 1);
  const handle = (e) => {
    gf.events[e.type] = (gf.events[e.type] ?? 0) + 1;
    view.event(e);
    hud.event(e, sim);
    mods?.event?.(e, sim);
    const p = sim.player;
    if (e.type === "shot") {
      const [name, vol, every, punch] = GUN[e.weapon] ?? GUN[e.weapon.replace(/_drop$/, "")] ?? ["enemy", 0.5, 0.06, 0.25];
      const mine = e.u === p;
      say(name, mine ? vol : vol * 0.85, e.at, mine ? every : every * 1.5);
      if (mine || closeness(e.at, 25) > 0.3) thump.play(punch, mine ? 0.9 : closeness(e.at, 25) * 0.6);
      const action = feel(sim.game.weapons[e.weapon] ?? {}).action;
      if (mine && action > 0 && sim.ammo(p) > 0) later(action, () => say("cock", 0.55, null, 0.1)); // the pump or the bolt
    }
    if (e.type === "impact" && !e.weapon.splash) {
      const mine = e.side === p.side;
      const near = closeness(e.at, 14);
      if (near > 0 || (mine && e.what === "body")) say(STRUCK[e.what] ?? "dirt", (e.what === "body" ? 0.7 : 0.4) * Math.max(near, mine ? 0.5 : 0), e.at, 0.05);
    }
    if (e.type === "whiz") say("whiz", 0.45 + 0.4 * (1 - e.d / 1.4), e.at, 0.12);
    if (e.type === "boom") {
      const near = closeness(e.at, 60);
      say(near > 0.5 ? "boom" : "boom_far", 1, e.at, 0.08);
      thump.play(e.r > 3.5 ? 1.6 : 1.1, near);
    }
    if (e.type === "bounce") say("bounce", 0.35, e.at, 0.1);
    if (e.type === "throw" && e.u === p) say("throw", 0.4, null, 0.3);
    if (e.type === "reload" && e.u === p) {
      // out with the old magazine, in with the new, and the bolt
      const t = sim.weaponOf(p)?.reload ?? 2;
      say("mag_out", 0.6, null, 0.3);
      later(t * 0.55, () => say("mag_in", 0.7, null, 0.3));
      later(t * 0.85, () => say("cock", 0.6, null, 0.3));
    }
    if (e.type === "dry" && e.u === p) say("dry", 0.6, null, 0.4);
    if (e.type === "hit") {
      if (e.u === p) {
        say("hurt", 0.4, null, 0.12);
        say("thump", 0.6, null, 0.08); // the round striking our body armour
        if (Math.random() < 0.35) say("pain", 0.6, null, 0.8);
        thump.play(0.4, 0.8);
      } else if (e.by === p) {
        say(e.kill ? "kill" : "tick", e.kill ? 0.5 : 0.28, null, 0.04);
        if (e.kill) thump.play(0.5, 0.7);
      }
      if (!e.u.def.vehicle && e.u !== p) {
        if (e.kill) say("death", 0.7, [e.u.x, e.u.y], 0.2);
        else say("pain", 0.55, [e.u.x, e.u.y], 0.5);
      }
      if (e.kill && !e.u.def.vehicle) later(0.35, () => say("fall", 0.5, [e.u.x, e.u.y], 0.1));
    }
    if (e.type === "alert" && e.call) say("shout", 0.85, [e.u.x, e.u.y], 0.6);
    if (e.type === "fight" && e.on && e.fight.room && sim.units.some((u) => u.def.boss && u.alive && u.fight === e.fight)) scene(`boss:${e.fight.room}`);
    if (e.type === "fight") {
      hud.banner(e.on ? `Contact: ${e.fight.name}` : `${e.fight.name} cleared`, !e.on);
      say(e.on ? "contact" : "clear", 0.4, null, 1);
      if (!e.on && !bot && (kept = checkpointOf(sim) ?? kept)) later(1.2, () => hud.toast("Checkpoint"));
    }
    if (e.type === "more") hud.banner("Enemy reinforcements");
    if (e.type === "rage") (hud.banner(`${e.u.def.name} is furious`, true), say("contact", 0.6, null, 1));
    if (e.type === "shattered") (say("metal", 1, [e.u.x, e.u.y], 0.05), hud.toast("Shield broken"));
    if (e.type === "beep") say("tick", 1, [e.u.x, e.u.y], 0.1);
    if (e.type === "strike") (hud.banner("Shells on the way"), say("supply", 0.5, null, 0.5), later(0.7, () => say("launcher", 0.7, e.at, 0.3)));
    if (e.type === "gear") {
      hud.pickup(GEAR[e.kind].name, [GEAR[e.kind].say], view.toScreen(e.at[0], e.at[1], 2.2));
      say("pickup", 0.8, null, 0.2);
    }
    if (e.type === "gate" && (!e.clock || closeness(e.at, 18) > 0.2)) (say("gate", e.clock ? 0.35 : 0.8, e.at, 0.3), !e.clock && hud.toast("A gate has opened"));
    if (e.type === "switch") (hud.banner(`${e.what.name ?? "Switch"} thrown`), say("press", 0.8, e.at, 0.3));
    if (e.type === "locked") hud.toast("Locked while they still hold the room");
    if (e.type === "key") (hud.pickup("Pass", [e.what.name], view.toScreen(e.at[0], e.at[1], 2.2)), say("pickup", 0.9, null, 0.3), say("press", 0.6, null, 0.3));
    if (e.type === "ambush") (hud.banner(`Ambush: ${e.fight.name === "Ambush" ? "behind you" : e.fight.name}`), say("contact", 0.6, null, 1));
    if (e.type === "drain") (hud.banner("The water is going down"), say("drain", 0.9, null, 1));
    if (e.type === "pad" || e.type === "blink") say("warp", e.type === "pad" || e.u === p ? 0.8 : 0.45, e.to, 0.1);
    if (e.type === "zap" && e.u === p) say("arc", 0.7, null, 0.2);
    if (e.type === "arcs") say("arc", 0.35, e.to.slice(0, 2), 0.08);
    if (e.type === "wind") say(e.art === "beams" ? "charge" : "warn", 0.7, [e.u.x, e.u.y], 0.4);
    if (e.type === "dive") (say("boom_far", 0.8, e.at, 0.2), thump.play(1.2, closeness(e.at, 30)));
    if (e.type === "warded") say("metal", 0.5, [e.u.x, e.u.y], 0.15);
    if (e.type === "gadget") say({ dome: "charge", emp: "arc", sentry: "cock", blink: "warp" }[e.kind], 0.8, null, 0.1);
    if (e.type === "ride") (say(e.wrecked ? "boom" : "cock", 0.8, null, 0.1), e.on && !e.ride.fixed && hud.toast("Left button: cannon   1 / 2: change to shells"));
    if (e.type === "supply") {
      hud.pickup("Supply crate", e.got.length ? e.got : ["Nothing was short"], view.toScreen(e.at[0], e.at[1], 2.2));
      say("supply", 0.5, null, 0.5);
    }
    if (e.type === "arm") {
      const w = game.weapons[e.weapon];
      hud.pickup("Weapon", [w.name, w.ammo !== undefined ? `${(w.mag ?? 0) + w.ammo} rounds` : null, `In hand now  ·  key ${e.slot}`].filter(Boolean), view.toScreen(e.at[0], e.at[1], 2.2));
      say("pickup", 0.7, null, 0.3);
      later(0.25, () => say("cock", 0.7, null, 0.3));
    }
    if (e.type === "ammo") {
      hud.pickup("Magazine", e.got, view.toScreen(e.at[0], e.at[1], 2.2));
      say("pickup", 0.6, null, 0.3);
    }
    if (e.type === "intel") {
      hud.pickup("Intel", ["Enemy papers: more parts at the end"], view.toScreen(e.at[0], e.at[1], 2.2));
      say("pickup", 0.8, null, 0.3);
    }
    if (e.type === "win" || e.type === "lose") finish(e.type);
  };
  const finish = (gf.finish = (result) => {
    gf.results.push({ result, seconds: Math.round(sim.time), hp: Math.round(sim.player.hp), kills: sim.stats.kills, shots: sim.stats.shots, hits: sim.stats.hits, intel: sim.stats.intel });
    setTimeout(async () => {
      if (result === "win") await scene("win");
      running = false;
      if ((await after(result, sim, hud, kept)) === "leave") return;
      sim = gf.sim = new Shooter(game, ++seed);
      if (result === "lose" && kept) resume(sim, kept);
      else kept = null;
      view.reset(sim);
      running = true;
    }, 2000);
  });

  // the war around: guns far off now and then, wind, the tank's engine
  let rumble = 3;
  const hum = (dt) => {
    const tank = sim.units.find((u) => u.def.vehicle && u.def.model && u.alive);
    sound.loop("engine", running && tank ? Math.max(0, 0.35 * (1 - Math.hypot(tank.x - sim.player.x, tank.y - sim.player.y) / 40)) : 0);
    if ((rumble -= dt) > 0) return;
    rumble = 5 + Math.random() * 9;
    sound.play(Math.random() < 0.6 ? "far" : "rifles", 0.12 + Math.random() * 0.1, Math.random() * 1.4 - 0.7, { far: 0.4, tail: 0.3 });
  };

  let owed = 0;
  view.onFrame((dt) => {
    gf.frames += 1;
    gf.clock += dt;
    if (running && !paused && !film.playing) {
      owed = Math.min(owed + dt, 0.1);
      let intent = bot || owed < STEP ? null : input.read(); // read the hands only when a step will use them: no press is lost
      while (owed >= STEP) {
        owed -= STEP;
        for (const e of sim.step(bot ? playerBot(sim) : intent)) handle(e);
        if (intent) intent = { mx: intent.mx, my: intent.my, ax: intent.ax, ay: intent.ay, fire: intent.fire }; // one-time presses act once
      }
    }
    hum(dt);
    film.update(dt);
    mods?.frame?.(dt, sim);
    view.draw(dt, { throwAt: running && !bot ? input.throwing() : null });
    hud.update(sim, view, input.mouse, dt);
  });
  loading.say("Warming up");
  const { uses, ...took } = await view.warm();
  Object.assign(gf, { uses, warmed: took }); // every shader and texture ready now, not at the first grenade
  Object.assign(gf, { sim, view, clock: 0, ready: true });
  loading.done();
  const help = "WASD move   Mouse aim   Left button fire   Right button hold: aim a grenade, release: throw\nStop behind low cover and you crouch in it. C crouches anywhere, or stands you up in cover (crouched you are slower and hard to see)   Space roll   Shift hold: sprint (no shooting while you sprint)\nR reload   1-6 / Q change gun (guns lie in cases on the way: walk over one)   E calls an air strike where you point, once you have found a radio   F send your squad where you point (F near you: follow)   Wheel zoom   P pause\n\nRead the enemy by how he stands: upright with his gun low, looking about, he has not seen you. A yellow ? means he is getting suspicious; a red ! means you are found and he is calling his friends: he crouches, raises his gun and keeps his eyes on you.\n\nNot all are riflemen: a red beam is a sniper about to fire, a shield must be flanked or blown up, a medic with a green thread heals the others, robot dogs explode, red drums do too." + (game.map.works ? "\n\nFollow the arrow: it leads round corners to what must be done next. Stand by a switch to throw it. An orange ring on the floor fills up before a blow lands: be out of it. V uses the gadget you carry, E climbs into a machine or up to a heavy gun." : "");
  if (onKey) addEventListener("keydown", onKey);
  if (!bot) await hud.show(heading, [intro, help].filter(Boolean).join("\n\n"), "Click to start", game.art);
  if (onKey) removeEventListener("keydown", onKey);
  if (bot) hud.screen.hidden = true;
  sound.unlock().catch((e) => gf.errors.push(`sound: ${e}`));
  sound.loop("ambience", 0.18);
  await scene("start");
  running = true;
}
