// Runs one tower defence game. Started by core/main.js. Do not edit: change game.json instead.
import "./style.css";
import { Sound } from "../core/audio.js";
import { STEP, Td } from "./sim.js";
import { makeBot } from "./bots.js";
import { boxOf } from "./models.js";
import { createView } from "./view.js";
import { Hud } from "./hud.js";
import { listen } from "./input.js";
import { isPerfect, levelCount, levelOf, markPerfect, markWon, PERFECT_BONUS, reached, stars, startMoney } from "./levels.js";

const SPEEDS = [1, 2, 3];
const query = new URLSearchParams(location.search);

const store = (() => {
  try {
    return localStorage;
  } catch {
    return null;
  }
})();

export async function run(whole, gf, loading = { say() {}, done() {} }) {
  const count = levelCount(whole);
  // ?level=2 plays level 2 once it is open; the bots in the gate may play any
  const asked = Number(query.get("level") ?? 1) || 1;
  const level = Math.min(asked, query.has("bot") ? count : reached(whole, store), count);
  // bots play the level as written; a player who won the level before perfectly starts with more money
  const game = query.has("bot") ? levelOf(whole, level) : { ...levelOf(whole, level), money: startMoney(whole, level, store) };
  const names = Array.from({ length: count }, (_, i) => levelOf(whole, i + 1).title);
  const goTo = (n) => {
    const q = new URLSearchParams(location.search);
    q.set("level", n);
    location.search = q.toString();
  };
  let seed = Number(query.get("seed") ?? 1);
  let sim = new Td(game, seed);
  let bot = query.has("bot") ? makeBot(query.get("bot") || "smart", seed) : null;
  const stage = document.getElementById("stage");
  const ui = { placing: null, hover: null, selected: null, striking: false, paused: false, speed: Number(query.get("speed") ?? 1) };
  const dir = `./assets/env/${level - 1}/`;
  loading.say("Map");
  const answer = await fetch(`${dir}env.json`);
  if (!answer.ok) throw new Error(`${dir}env.json: ${answer.status}`);
  const env = { ...(await answer.json()), dir };
  const view = await createView(stage, game, sim, env, loading.say);
  const sound = new Sound(game.sounds);
  let running = false;
  const clear = () => Object.assign(ui, { placing: null, striking: false, selected: null, hover: null });
  const tell = (r) => r.ok || (hud.toast(r.why), sound.play("deny", 0.5));

  const act = {
    build(type) {
      const same = ui.placing === type;
      clear();
      if (same) return;
      if (sim.money < game.towers[type].cost) return tell({ why: "money" });
      ui.placing = type;
    },
    number: (i) => Object.keys(game.towers)[i] && act.build(Object.keys(game.towers)[i]),
    strike() {
      const was = ui.striking;
      clear();
      if (!game.strike || was) return;
      if (sim.strikeReady > 0) return tell({ why: "cooldown" });
      ui.striking = true;
    },
    hover: (at) => (ui.hover = at),
    tap(at, touch, keep) {
      if (!at || !running) return;
      if (ui.striking) {
        tell(sim.callStrike(...at));
        return clear();
      }
      if (ui.placing) {
        const cell = sim.cellAt(...at);
        // a finger hides what is under it: first tap shows, second tap on the same spot builds
        const again = ui.hover && sim.cellAt(...ui.hover).join() === cell.join();
        ui.hover = at;
        if (touch && !again) return sim.whyNot(...cell) && tell({ why: sim.whyNot(...cell) });
        const type = ui.placing;
        if (tell(sim.build(type, ...at)) !== true) return;
        if (!keep || sim.money < game.towers[type].cost) clear();
        return;
      }
      ui.selected = sim.towers.find((t) => Math.hypot(t.x - at[0], t.y - 0.3 - at[1]) < game.map.cell * 0.62) ?? null;
    },
    cancel: clear,
    close: clear,
    wave: () => running && sim.callWave(),
    pause: () => running && (ui.paused = !ui.paused),
    speed: () => (ui.speed = SPEEDS[(SPEEDS.indexOf(ui.speed) + 1) % SPEEDS.length]),
    upgrade: () => ui.selected && tell(sim.upgrade(ui.selected.id)),
    sell: () => ui.selected && (sim.sell(ui.selected.id), clear()),
    aim: () => ui.selected && sim.nextAim(ui.selected.id),
  };
  const hud = new Hud(document.getElementById("hud"), game, act);
  const steer = listen(stage, view, act);
  const mods = Object.values(import.meta.glob("../../mods.js", { eager: true }))[0]?.default;
  mods?.start?.({ game, view, sound, hud });

  // echo: how much of it rolls over the hills
  const ECHO = { cannon: 0.5, boom: 0.7, missile: 0.25, flak: 0.25, mg: 0.1 };
  const FIGHT = 0.75; // guns and blasts, as loud as their smaller flashes and smoke
  const SOUND = { bullet: ["mg", 0.16], flak: ["flak", 0.2], shell: ["cannon", 0.5], missile: ["missile", 0.4] };
  let heard = {};
  const say = (name, volume, pan, every = 0.07) => {
    if (gf.clock < (heard[name] ?? 0)) return;
    heard[name] = gf.clock + every;
    const far = view.distance();
    sound.play(name, volume * (ECHO[name] !== undefined || name === "debris" ? FIGHT : 1) * (1 - far * 0.35), pan, { far: far * 0.5, tail: ECHO[name] ?? 0 });
  };
  // the war all around: engines, fires, guns behind the hills
  let rumble = 3;
  const hum = (dt) => {
    const live = running && !ui.paused;
    const loud = (model, one) => (live ? Math.min(1, Math.sqrt(sim.enemies.filter((e) => boxOf(e.model) === model).length) / 2.5) * one * (1 - view.distance() * 0.4) : 0);
    sound.loop("engine", loud("tank", 0.3));
    sound.loop("rotor", loud("heli", 0.32));
    sound.loop("fire", live ? Math.min(1, view.fires() / 4) * 0.2 : 0);
    if ((rumble -= dt) > 0) return;
    rumble = 4 + Math.random() * 9;
    sound.play(Math.random() < 0.65 ? "far" : "rifles", 0.16 + Math.random() * 0.14, Math.random() * 1.4 - 0.7, { far: 0.35, tail: 0.3 });
  };
  const handle = (e) => {
    gf.events[e.type] = (gf.events[e.type] ?? 0) + 1;
    view.event(e);
    mods?.event?.(e, sim);
    const where = e.e ?? e.tower ?? (e.at ? { x: e.at[0], y: e.at[1] } : null);
    const at = where ? view.toScreen(where.x, where.y, where.z ?? 0) : null;
    const pan = at ? (at.x / innerWidth) * 2 - 1 : 0;
    if (e.type === "shot") say(SOUND[e.weapon][0], SOUND[e.weapon][1], pan);
    if (e.type === "boom" && e.weapon !== "flak") say("boom", e.r > 2 ? 0.6 : 0.4, pan);
    if (e.type === "boom" && e.weapon !== "flak" && e.r > 2) say("debris", 0.25, pan, 0.4);
    if (e.type === "strike") say("jet", 0.6, 0, 1);
    if (e.type === "kill") {
      hud.float(at, `+${e.e.def.bounty}`);
      if ((e.e.def.size ?? 1) >= 0.5) say("boom", 0.6, pan);
    }
    if (e.type === "build" || e.type === "upgrade" || e.type === "sell") say("build", 0.5, pan);
    if (e.type === "leak") {
      hud.hurt();
      say("leak", 0.45, 0, 1.5);
    }
    if (e.type === "wave") {
      hud.banner(`Wave ${e.n + 1}`);
      say("wave", 0.4, 0, 2);
    }
    if (e.type === "boss") {
      hud.banner(`Boss: ${e.e.def.name}`, true);
      say("boss", 0.55, 0, 3);
    }
    if (e.type === "clear") hud.banner(e.bonus ? `Wave held  +$${e.bonus}` : "Wave held");
    if (e.type === "win" || e.type === "lose") finish(e.type);
  };
  // gf web-shot --end: lets a picture of the end be taken without playing the whole war
  const finish = (gf.finish = (result) => {
    gf.results.push({ result, seconds: Math.round(sim.time), lives: sim.lives, wave: sim.wave + 1, kills: sim.stats.kills });
    clear();
    if (isPerfect(game, result, sim.lives)) {
      // fireworks over the command post at the end of the first road, and a fanfare
      const road = Object.values(sim.routes).find((r) => r.length) ?? null;
      const post = road?.at(road.length) ?? { x: 0, y: 0 };
      view.celebrate(post.x, post.y);
      sound.play("perfect", 0.8);
      sound.play("fireworks", 0.55, 0, { far: 0.4, tail: 0.4 });
    }
    setTimeout(async () => {
      running = false;
      const win = result === "win";
      if (win) markWon(whole, level, store);
      const perfect = isPerfect(game, result, sim.lives);
      if (perfect) markPerfect(whole, level, store);
      const next = win && level < count && !bot;
      hud.levels([], 0, 0, goTo);
      const reward = !perfect ? "" : level < count ? `\nPerfect defence: not one life lost. Gold star earned, and level ${level + 1} starts with ${Math.round(PERFECT_BONUS * 100)}% more money.` : "\nPerfect defence: not one life lost. Gold star earned.";
      const title = perfect ? "Perfect defence" : win ? "The line held" : "The command post fell";
      await hud.show(title, `Kills ${sim.stats.kills}  Lives left ${sim.lives}  Reached wave ${sim.wave + 1}${reward}`, next ? `Click for level ${level + 1}: ${names[level]}` : "Click to play again", perfect);
      if (next) return goTo(level + 1);
      sim = gf.sim = new Td(game, ++seed);
      if (bot) bot = makeBot(query.get("bot") || "smart", seed);
      view.reset();
      ui.paused = false;
      running = true;
    }, isPerfect(game, result, sim.lives) ? 4500 : 1800); // time to watch the fireworks before the screen covers them
  });

  let owed = 0;
  view.onFrame((dt) => {
    gf.frames += 1;
    gf.clock += dt;
    steer(dt);
    if (ui.selected && !sim.tower(ui.selected.id)) ui.selected = null;
    let moved = 0;
    if (running && !ui.paused) {
      owed = Math.min(owed + dt * ui.speed, 0.1 * ui.speed);
      while (owed >= STEP) {
        owed -= STEP;
        moved += STEP;
        bot?.(sim);
        for (const e of sim.step()) handle(e);
      }
    }
    hum(dt);
    mods?.frame?.(dt, sim);
    view.draw(sim, moved, dt, ui);
    hud.update(sim, ui);
  });
  // ?stress=200: a speed test with that many enemies that never die
  if (query.has("stress")) {
    const names = Object.keys(game.enemies);
    const road = Object.keys(game.map.roads)[0];
    for (let i = 0; i < Number(query.get("stress")); i++) {
      const e = sim.spawn({ g: { enemy: names[i % names.length], hp: 1e6 }, road });
      e.d = ((i * 7.3) % 100) / 100 * e.route.length * 0.9;
    }
  }
  // ?show=walker: one enemy of that kind (or model) walks the road and never dies, no waves: to look at it (gf web-shot --unit)
  const show = query.get("show");
  if (show) {
    const kind = Object.keys(game.enemies).find((k) => k === show || [game.enemies[k].model].flat().includes(show));
    if (!kind) gf.errors.push(`?show=${show}: no enemy is called or looks like that; have ${Object.keys(game.enemies).join(", ")}`);
    else {
      const e = sim.spawn({ g: { enemy: kind, hp: 1e6 }, road: Object.keys(game.map.roads)[0] });
      e.d = e.route.length * 0.3;
      e.model = show === kind ? e.model : show;
    }
  }
  loading.say("Warming up");
  const { uses, ...warmed } = await view.warm();
  Object.assign(gf, { sim, view, ui, level, clock: 0, uses, warmed, ready: true });
  const help = matchMedia("(pointer: coarse)").matches ? "Tap a card to pick a weapon, tap the ground to see its range, tap again to build\nDrag to move the map, pinch to zoom, twist two fingers to turn it" : "Number keys or cards pick a weapon, left click builds, right click cancels\nDrag to move the map, right-drag to turn it (R: back), wheel to zoom.  Space: next wave  Q: air strike  F: speed  P: pause";
  loading.done();
  if (count > 1) hud.levels(names, reached(whole, store), level, goTo, stars(whole, store));
  if (!bot && !show) await hud.show(count > 1 ? `Level ${level}: ${game.title}` : game.title, [game.intro, help].filter(Boolean).join("\n\n"), "Click to start");
  else hud.screen.hidden = true;
  hud.levels([], 0, 0, goTo);
  sound.unlock().catch((e) => gf.errors.push(`sound: ${e}`));
  running = true;
}
