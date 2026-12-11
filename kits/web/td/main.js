// Runs one tower defence game. Started by core/main.js. Do not edit: change game.json instead.
import "./style.css";
import { Sound } from "../core/audio.js";
import { STEP, Td } from "./sim.js";
import { makeBot } from "./bots.js";
import { createView } from "./view.js";
import { Hud } from "./hud.js";
import { listen } from "./input.js";

const SPEEDS = [1, 2, 3];
const query = new URLSearchParams(location.search);

export async function run(game, gf) {
  let seed = Number(query.get("seed") ?? 1);
  let sim = new Td(game, seed);
  let bot = query.has("bot") ? makeBot(query.get("bot") || "smart", seed) : null;
  const stage = document.getElementById("stage");
  const ui = { placing: null, hover: null, selected: null, striking: false, paused: false, speed: Number(query.get("speed") ?? 1) };
  const env = await (await fetch("./assets/env/env.json")).json();
  const view = await createView(stage, game, sim, env);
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
  const SOUND = { bullet: ["mg", 0.16], flak: ["flak", 0.2], shell: ["cannon", 0.5], missile: ["missile", 0.4] };
  let heard = {};
  const say = (name, volume, pan, every = 0.07) => {
    if (gf.clock < (heard[name] ?? 0)) return;
    heard[name] = gf.clock + every;
    const far = view.distance();
    sound.play(name, volume * (1 - far * 0.35), pan, { far: far * 0.5, tail: ECHO[name] ?? 0 });
  };
  // the war all around: engines, fires, guns behind the hills
  let rumble = 3;
  const hum = (dt) => {
    const live = running && !ui.paused;
    const loud = (model, one) => (live ? Math.min(1, Math.sqrt(sim.enemies.filter((e) => e.def.model === model).length) / 2.5) * one * (1 - view.distance() * 0.4) : 0);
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
      say("alarm", 0.5, 0, 2);
    }
    if (e.type === "wave") {
      hud.banner(`第 ${e.n + 1} 波`);
      say("alarm", 0.35, 0, 2);
    }
    if (e.type === "clear") hud.banner(e.bonus ? `守住了　+$${e.bonus}` : "守住了");
    if (e.type === "win" || e.type === "lose") finish(e.type);
  };
  const finish = (result) => {
    gf.results.push({ result, seconds: Math.round(sim.time), lives: sim.lives, wave: sim.wave + 1, kills: sim.stats.kills });
    clear();
    setTimeout(async () => {
      running = false;
      const win = result === "win";
      await hud.show(win ? "防线守住了" : "指挥部失守", `击毁 ${sim.stats.kills}　剩余耐久 ${sim.lives}　坚持到第 ${sim.wave + 1} 波`, "点击再来一局");
      sim = gf.sim = new Td(game, ++seed);
      if (bot) bot = makeBot(query.get("bot") || "smart", seed);
      view.reset();
      ui.paused = false;
      running = true;
    }, 1800);
  };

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
  Object.assign(gf, { sim, view, ui, clock: 0, ready: true });
  const help = matchMedia("(pointer: coarse)").matches ? "点卡片选武器，点空地看射程，再点一次建造\n单指拖动地图，双指缩放" : "数字键或点卡片选武器，左键建造，右键取消\n拖动地图，滚轮缩放　空格 下一波　Q 空袭　F 倍速　P 暂停";
  if (!bot) await hud.show(game.title, [game.intro, help].filter(Boolean).join("\n\n"), "点击开始");
  else hud.screen.hidden = true;
  sound.unlock().catch((e) => gf.errors.push(`sound: ${e}`));
  running = true;
}
