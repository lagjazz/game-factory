// The game on the screen: runs the fight, shows what happens in it, asks the player between waves.
import * as THREE from "three";
import { Sound } from "../../../core/audio.js";
import { Music } from "../../../core/music.js";
import { makeQuality } from "../../../core/quality.js";
import { standAll, warmUp } from "../../../core/warm.js";
import { makeEffects } from "../../../three/effects.js";
import { readRun, saveRun } from "../pick.js";
import { SCENE } from "../scene.js";
import { STEP as FINE } from "../spells.js";
import { height } from "../yard.js";
import { buildBodies, loadCast } from "./bodies.js";
import { bot, Fight, STEP } from "./fight.js";
import { Hand } from "./hand.js";
import { Hud } from "./hud.js";
import { worldOf } from "./place.js";
import { buildRibbons } from "./ribbon.js";
import { buildMagic } from "../magic/index.js";
import { wet } from "../yard.js";
import { areaAt, AREAS, castOf, FOES, HERO, TRIAL } from "./rules.js";
import { SOUNDS } from "./sounds.js";

// the light a spell gathers and draws under its caster; the sounds of letting it go: [name, volume, rate]
const SIGN = { fire: [5, 1.7, 0.35], frost: [1.2, 2.3, 4.6], venom: [1.3, 4, 0.55], chain: [1.8, 2.9, 6], spikes: [1.2, 2.5, 5], blades: [1.7, 1.1, 5], hole: [1.7, 0.6, 4.2], phoenix: [6, 2, 0.4], star: [6, 1.5, 0.25], still: [0.9, 1.7, 3.2], great: [4.2, 2.6, 0.9], rain: [6, 1.5, 0.25], spit: [1.3, 4, 0.55], spears: [6, 2.4, 0.5], souls: [0.9, 1.9, 4.6], stars: [6, 1.5, 0.25] };
const CALL = { chain: [["volt", 0.8, 1], ["boom", 0.35, 1.7]], spikes: [["frost", 0.5, 0.7]], blades: [["cast", 0.4, 1.5]], hole: [["drain", 0.8, 0.7]], phoenix: [["fire", 0.9, 0.7], ["roar", 0.25, 1.9]], star: [["fall_star", 0.7, 0.8]], great: [["roar", 0.35, 0.8]], spit: [["venom", 0.6, 0.6]], spears: [["boom", 0.7, 0.9]], souls: [["soul", 0.6, 0.6]], stars: [["fall_star", 0.6, 0.8]] };
const DAWN = new THREE.Color(1, 0.78, 0.55);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function play({ weather, composer, renderer, scene, camera, spells, fires, marks, tick, away, compose, resize, loading }) {
  const asked = new URLSearchParams(location.search), auto = asked.has("bot") ? +asked.get("bot") || 0.6 : 0;
  const run = readRun(), area = areaAt(run.area), root = document.getElementById("hud"), hand = new Hand(renderer.domElement), hud = new Hud(root, hand), sound = new Sound(SOUNDS), quality = makeQuality(), music = new Music({ night: "./assets/music/night.ogg", fight: "./assets/music/fight.ogg", boss: "./assets/music/boss.ogg" }, 0.34);
  hand.touch(root);
  hud.area(area, run.area);
  loading("人物");
  const kinds = castOf(area), { chars, files } = await loadCast([...new Set([HERO, ...kinds.map((k) => FOES[k])].map((d) => d.char))]);
  const bodies = buildBodies(scene, files), sparks = makeEffects(scene), ribbons = buildRibbons(scene), magic = buildMagic({ scene, camera, composer, spells }), NOBODY = { fighters: [] };
  scene.children.filter((o) => o.isPointLight && o.distance === 6).forEach((o) => scene.remove(o));       // the spells' own lamps do its work
  const kit = asked.get("kit")?.split(",");
  const begin = () => { const s = new Fight(area, chars, worldOf(SCENE), [SCENE.people[0].at[0], -SCENE.people[0].at[1]], (Date.now() % 1e6) + 1, run.carry); s.wet = (x, y) => SCENE.liquid !== "lava" && wet(x, -y) > 0.5; if (SCENE.liquid === "lava") s.hot = (x, y) => wet(x, -y) > 0.55; if (kit) { s.slots = kit.slice(0, 4); s.known = [...new Set([...s.known, ...kit])]; } return s; };
  let sim = begin(), running = false, asking = false, owed = 0, shake = 0, zoomed = 1, slowly = 0, fine = 0, was = null;
  const look = new THREE.Vector3(sim.player.x, 0, -sim.player.y), V = new THREE.Vector3();

  const toScreen = (x, y, up) => {
    V.set(x, height(x, -y) + up, -y).project(camera);
    return V.z < 1 && Math.abs(V.x) < 1.05 && Math.abs(V.y) < 1.05 ? { x: ((V.x + 1) / 2) * innerWidth, y: ((1 - V.y) / 2) * innerHeight } : null;
  };
  const jolt = (k) => { shake = Math.max(shake, k); };
  const noise = (name, volume, x = look.x, more) => { window.game?.tape?.push([name, volume, more?.rate ?? 1]); if (sound.ctx) sound.play(name, volume, (x - look.x) / 12, more); };

  // ------------------------------------------------------------ what happens, seen and heard
  weather.thunder = (k) => setTimeout(() => noise("boom", 0.35 * k, look.x + (Math.random() - 0.5) * 9, { rate: 0.45 }), 300 + 900 * Math.random());
  const show = {
    swing: ({ f }) => noise("swing", 0.22, f.x), telegraph: ({ f }) => noise("swing", f.def.poise ? 0.55 : 0.4, f.x, { rate: f.def.poise ? 0.7 : 0.9 }),
    whoosh: ({ f, move }) => noise(move?.big ? "whoosh_big" : "whoosh", f.team === "player" ? 0.5 : 0.35, f.x, { rate: f.def.poise ? 0.75 : 1 }),
    step: ({ f }) => noise("step", f === sim.player ? 0.2 : f.def.poise ? 0.32 : 0.07, f.x, { rate: f.def.poise ? 0.65 : 1 }),
    dodge: ({ f }) => { noise("dodge", 0.45, f.x); spells.earth(f.x, -f.y, 0.25); },
    deny: () => noise("deny", 0.35),
    hit(e) {
      const at = [e.point[0], (e.point[2] ?? 1) + height(e.point[0], -e.point[1]), -e.point[1]], mine = e.e === sim.player, up = toScreen(e.e.x, e.e.y, e.e.height * 0.95);
      hud.number(up, e.damage, mine ? "mine" : e.crit ? "crit" : e.soft && e.kind === "venom" ? "venom" : "");
      if (e.soft) return;
      if (e.kind === "sword" || mine) sparks.hit([e.point[0], e.point[1], at[1]], e.angle, e.kill || e.big);
      const n = e.kill ? 26 : e.big ? 18 : 10, c = mine ? [2.6, 0.25, 0.15] : [1.5, 1.35, 1.1];                         // blood, or splinters of bone
      for (let i = 0; i < n; i++) { const a = e.angle + (Math.random() - 0.5) * 1.6, s = 1.5 + 4.5 * Math.random(); spells.dust.add(...at, Math.cos(a) * s, 1 + 3 * Math.random(), -Math.sin(a) * s, c, 0.03 + 0.045 * Math.random(), 0.4 + 0.5 * Math.random(), 9, 1); }
      if (e.kind === "sword") { noise(e.e.def.poise && !e.kill ? "metal" : "hit", e.big ? 0.8 : 0.6, e.e.x, { rate: e.big ? 0.8 : 0.92 }); if (e.big || e.kill) noise("thud", 0.75, e.e.x, { rate: 0.85 }); }
      if (mine) { noise("hurt", 0.75); noise("thud", 0.6); hud.hurt(0.35 + e.damage / 50); jolt(0.16 + e.damage / 130); hand.rumble(0.7, 0.5, 180); }
      else if (e.f === sim.player && e.kind === "sword") { jolt(e.kill ? 0.13 : e.big ? 0.11 : 0.045); hand.rumble(e.big ? 0.6 : 0.25, 0.3, e.big ? 120 : 60); }
    },
    evade: ({ f }) => { if (f === sim.player) hud.number(toScreen(f.x, f.y, 2), "闪开", "word"); },
    broken: ({ f }) => { hud.number(toScreen(f.x, f.y, f.height), "破防", "crit"); noise("armor", 0.7, f.x); jolt(0.12); },
    death({ f }) {
      noise("fall", 0.6, f.x);
      if (f !== sim.player) spells.haze.add(f.x, height(f.x, -f.y) + 0.8, -f.y, 0, 0.7, 0, f.def.poise ? [0.14, 0.06, 0.03] : [0.05, 0.075, 0.1], 0.5, 1.4, 1.6);
      if (f.def.boss) { slowly = 1.6; jolt(0.5); for (let i = 0; i < 5; i++) setTimeout(() => spells.blast(f.x + (Math.random() - 0.5) * 2.4, -f.y + (Math.random() - 0.5) * 2.4, 0.9), 250 * i); noise("boom", 1); }
    },
    arrive({ f }) {
      if (f.char.clips.rise) { const big = f.def.boss ? 2.6 : 0.8; spells.earth(f.x, -f.y, big); noise("rise", f.def.boss ? 1 : 0.4, f.x, { rate: f.def.boss ? 0.6 : 1 }); if (f.def.boss) { jolt(0.4); noise("roar", 0.8, f.x); } }
      else if (!f.def.boss && !f.def.poise) { magic.cloud(f.x, -f.y, 5, [0.05, 0.06, 0.08], 0.5, 1.5); spells.earth(f.x, -f.y, 0.5); noise("rise", 0.3, f.x); }      // the quick ones come out of the dark
      else { spells.blast(f.x, -f.y, f.def.boss ? 2 : 1.1); noise("boom", f.def.boss ? 1 : 0.6, f.x); jolt(f.def.boss ? 0.4 : 0.15); if (f.def.boss) noise("roar", 0.8, f.x); }
    },
    roar: ({ f }) => { noise("roar", 0.8, f.x); jolt(0.3); spells.ring(f.x, -f.y, 3, [5, 1.4, 0.3], [1, 0.4, 0.12]); },
    cast: ({ f, spell }) => { if (f === sim.player || f.def.boss) magic.sign(f.x, -f.y, SIGN[spell] ?? [2, 1, 0.4], f.def.boss ? 2.6 : spell === "great" ? 3.4 : 1.35, spell === "great" ? 3.6 : 0.85); noise("cast", f === sim.player ? 0.5 : 0.3, f.x, { rate: spell === "rain" ? 0.6 : 1 }); f.glow = spell; },
    release({ f, spell }) {
      f.glow = null;
      if (spell === "fire") { noise("fire", 0.65, f.x); spells.shine(f.x, 1.4, -f.y, spells.colours.fire, 60, 0.6); jolt(0.05); }
      if (spell === "frost") { noise("frost", 0.7, f.x, { rate: 0.6 }); noise("metal", 0.2, f.x, { rate: 1.9 }); }
      if (spell === "venom") noise("venom", 0.7, f.x, { rate: 0.8 });
      const S = CALL[spell]; if (S) for (const [n, v, rate] of S) noise(n, v, f.x, { rate });
      if (spell === "soul") noise("soul", 0.4, f.x, { rate: 0.8 });
      if (spell === "rain") { noise("fire", 0.8, f.x, { rate: 0.6 }); jolt(0.12); }
    },
    chain: ({ path, wet: w }) => { magic.chain(path, w); jolt(0.12); if (w) hud.number(toScreen(path[1].x, path[1].y, 2.4), "水面导电", "word"); },
    splash: ({ x, y }) => { magic.splash(x, -y); noise("venom", 0.35, x, { rate: 0.7 }); },
    spike: ({ x, y, yaw, wide, row }) => { magic.spike(x, -y, yaw, wide, row); jolt(0.05); if (row % 3 === 1) noise("ice", 0.4, x, { rate: 0.8 + row * 0.04 }); },
    fling: ({ x, y }) => { magic.fling(x, -y); noise("whoosh", 0.35, x, { rate: 1.35 }); }, stab: ({ x, y }) => { magic.stab(x, -y); noise("metal", 0.35, x, { rate: 1.25 }); },
    collapse: ({ x, y }) => { magic.collapse(x, -y); noise("boom", 1, x, { rate: 0.6 }); jolt(0.38); hand.rumble(0.9, 0.6, 300); },
    star: ({ x, y, big }) => { magic.star(x, -y, big); noise("boom", 0.5 + 0.5 * big, x, { rate: 1.1 - 0.45 * big }); jolt(0.12 + 0.45 * big); hand.rumble(big, big, 320); },
    still: ({ x, y, seconds }) => { magic.still(x, -y, seconds); noise("gong", 0.9, x, { rate: 0.5 }); },
    toll: ({ x, y, n }) => { magic.toll(x, -y, n); noise("bell", 1, x, { rate: 0.62 }); noise("boom", 0.8, x, { rate: 0.55 }); jolt(0.3); hand.rumble(1, 0.5, 380); },
    react: ({ how, x, y }) => { magic.react(how, x, -y); hud.number(toScreen(x, y, 2.5), { shatter: "碎冰", toxic: "毒爆", steam: "蒸汽" }[how], how === "toxic" ? "venom" : "word"); noise(how === "shatter" ? "ice" : "boom", 0.6, x, { rate: how === "shatter" ? 0.7 : 1.1 }); jolt(0.12); },
    whirl: ({ f, reach }) => { spells.ring(f.x, -f.y, reach, [2.6, 3.4, 5.5], [0.55, 0.7, 1]); noise("whoosh_big", 0.9, f.x, { rate: 0.75 }); jolt(0.1); },
    parry: ({ x, y }) => { sparks.hit([x, y, height(x, -y) + 1.1], 0, true); spells.shine(x, 1.2, -y, [0.5, 0.75, 1], 70, 0.4); noise("metal", 0.9, x); hud.number(toScreen(x, y, 1.8), "打回去了", "word"); jolt(0.1); },
    blast({ x, y, r }) { spells.blast(x, -y, r > 1.5 ? 1.1 : 0.62); noise("boom", r > 1.5 ? 0.75 : 0.32, x, { rate: r > 1.5 ? 0.9 : 1.2 }); jolt(r > 1.5 ? 0.16 : 0.05); },
    slam({ x, y, how }) { spells.earth(x, -y, 2.2); if (how === "cracks") spells.blast(x, -y, 1.1); else { magic.warp.ring(new THREE.Vector3(x, 0.6, -y), 4, 0.025, 0.45); magic.rings.wave(x, -y, 3.2, how === "spikes" ? [0.5, 1, 2] : [1.5, 1.1, 0.7], 0.5, 0.2); } noise("boom", 1, x, { rate: 0.75 }); jolt(0.42); hand.rumble(1, 0.6, 260); },
    fizzle: ({ x, y }) => { for (let i = 0; i < 14; i++) spells.dust.add(x, height(x, -y) + 1.1, -y, (Math.random() - 0.5) * 4, Math.random() * 2.5, (Math.random() - 0.5) * 4, [0.7, 1.5, 3.6], 0.07, 0.4, 3, 1); noise("fizzle", 0.25, x); },
    heal: ({ points }) => { if (points) hud.number(toScreen(sim.player.x, sim.player.y, 2), `+${points}`, "heal"); noise("heal", 0.4); },
    mana: () => noise("heal", 0.2, look.x, { rate: 1.3 }),
    wave: ({ n, boss }) => { const master = kinds.map((k) => FOES[k].boss).find(Boolean); hud.say(boss ? master : `第 ${n + 1} 波`); noise("bell", boss ? 0.6 : 0.3, look.x, { rate: boss ? 0.8 : 1 }); },
    gift: async ({ offers }) => { asking = true; noise("gong", 0.4); const g = auto ? offers[1] : await hud.choose(offers, (k) => sim.has(k)); sim.take(g); noise("heal", 0.5); owed = 0; asking = false; },
    win: () => finish(true), lose: () => finish(false),
  };

  async function finish(win) {
    if (window.game) window.game.results.push({ win, area: run.area, hp: sim.player.hp, seconds: sim.time, kills: sim.killed, hurt: sim.stats.hurt });
    if (win && area === TRIAL) {
      hud.say(`${area.name}　已肃清`, "", 3);
      await wait(4000);
      if (!auto) location.reload();
      return;
    }
    if (win && run.area + 1 < AREAS.length) {
      hud.say(`${area.name}　已肃清`, "", 3);
      await wait(auto ? 1200 : 3000);
      if (sim.learned) {
        asking = true;
        noise("bell", 0.7);
        if (auto) sim.slots = ["whirl", ...sim.known.filter((k) => k !== "whirl").slice(-3)];
        else { await hud.shard(sim.learned); sim.slots = await hud.book(sim.known, sim.slots, sim.learned); }
      }
      saveRun({ area: run.area + 1, carry: sim.carry() });
      hud.say(AREAS[run.area + 1].name, AREAS[run.area + 1].text, 3);
      await wait(1600);
      document.body.classList.add("dark");
      await wait(900);
      if (!asked.has("area") || auto) location.href = `${location.pathname}${auto ? `?bot=${auto}` : ""}`;
      return;
    }
    if (win) {                                               // the pieces are one again: seven strokes
      await wait(auto ? 800 : 2600);
      weather.clear?.();
      sim.finale = { x: look.x, z: look.z - 1.5, t: 0, n: 0 };
      while (sim.finale.n < 7) await wait(100);
      await wait(1800);
    } else await wait(900);
    asking = true;
    if (!auto || window.game.filming) await hud.end(win, sim);
    if (win) { saveRun(null); location.href = location.pathname; return; }
    bodies.clear(); hud.clear(); sparks.reset();
    sim = begin();
    if (window.game) window.game.sim = sim;
    look.set(sim.player.x, 0, -sim.player.y);
    owed = 0; asking = false;
  }

  // ------------------------------------------------------------ things in flight, laid by time and not by frame
  function flying(dt, k) {
    for (fine += dt; fine >= FINE; fine -= FINE) {
      for (const s of sim.shots) {
        if (!spells.trail[s.kind]) continue;
        const v = Math.hypot(s.vx, s.vy), b = fine - dt + (k - 1) * STEP, x = s.x + s.vx * b, z = -(s.y + s.vy * b);
        spells.trail[s.kind]?.(x, height(x, z) + (s.kind === "crack" ? 0 : 1.1), z, s.vx / v, -s.vy / v);
      }
    }
    for (const s of sim.shots) if (s.kind !== "crack" && s.kind !== "blade" && s.kind !== "phoenix") { s.lamp ??= spells.shine(s.x, 1.2, -s.y, s.kind === "fire" ? spells.colours.fire : s.kind === "venom" ? spells.colours.venom : [0.4, 0.65, 1], s.kind === "soul" ? 16 : 30, 0.5); s.lamp.l.position.set(s.x, height(s.x, -s.y) + 1.1, -s.y); s.lamp.left = Math.max(s.lamp.left, 0.35); }
  }
  function stepped() {                                       // once for each step of the fight
    for (const z of sim.hazards) {
      if (z.kind === "frost" && z.far < 9) for (let i = 0; i < 2; i++) spells.frost(z.x, -z.y, Math.cos(z.yaw), -Math.sin(z.yaw), z.far - i * 0.12);
      if (z.kind === "ember" && z.t > 0) {                       // the ground cracks open and glows before it bursts
        const q = z.t / z.at;
        marks.stamp([z.x, -z.y], z.r * (0.5 + 0.55 * q), [0.25 + 0.75 * q, 0, 0, 0.5 * q]);
        if (Math.random() < 0.3 + 0.6 * q) spells.dust.add(z.x + spells.around(z.r * 0.7), height(z.x, -z.y) + 0.05, -z.y + spells.around(z.r * 0.7), 0, 1 + 2.5 * q, 0, [5, 1.5, 0.25], 0.05, 0.7, -0.5, 0.6);
      }
    }
    for (const o of sim.orbs) { const y = height(o.x, -o.y) + 0.45 + 0.1 * Math.sin(o.age * 4), c = o.kind === "heal" ? [3.6, 0.35, 0.22] : [0.4, 1.1, 4.4]; if (o.age < 11 || Math.sin(o.age * 14) > 0) spells.dust.add(o.x, y, -o.y, 0, 0, 0, c, 0.3, 0.04); if (Math.random() < 0.12) spells.dust.add(o.x + spells.around(0.15), y, -o.y + spells.around(0.15), 0, 0.6, 0, c, 0.05, 0.6, -0.4, 1); }
    for (const f of sim.fighters) if (f.state === "cast" && f.glow) {   // the weapon gathers light while it is raised
      const c = { fire: [6, 2, 0.35], frost: [1.4, 2.6, 5], venom: [1.4, 4.4, 0.6], soul: [0.9, 1.9, 4.6], rain: [6, 1.6, 0.25] }[f.glow] ?? SIGN[f.glow] ?? [3, 2, 1], h = f.height, a = Math.random() * 6.283, r = 0.8 * h * 0.5;
      const x = f.x + 0.15 * Math.cos(f.yaw), y = height(x, -f.y) + h * 1.15;
      spells.dust.add(x + Math.cos(a) * r, y + (Math.random() - 0.5) * r, -f.y + Math.sin(a) * r, -Math.cos(a) * r * 3, 0, -Math.sin(a) * r * 3, c, 0.05 * h * 0.6, 0.3, 0, 0.5);
      spells.dust.add(x, y, -f.y, 0, 0, 0, c, 0.16 * h * 0.5, 0.04);
    }
  }

  // ------------------------------------------------------------ one picture
  function frame(raw, t) {
    const real = Math.min(0.1, raw), dt = real * (slowly > 0 ? 0.35 : 1);
    slowly = Math.max(0, slowly - real);
    const input = hand.read();
    if (hud.act) hud.act(input);
    else if (running && input.menu && !asking && !sim.result) { asking = true; hud.pause().then(() => { asking = false; owed = 0; }); }
    if (running && input.book && !hud.act && !asking && !sim.result) { asking = true; hud.book(sim.known, sim.slots).then((s) => { sim.slots = s; asking = false; owed = 0; }); }
    if (running && !asking) {
      owed = Math.min(owed + dt, 0.12);
      let now = input;
      if (!auto && owed < STEP) held = merge(held, input);               // a press between two steps waits for the next one
      else if (!auto) { now = merge(held, input); held = null; }
      while (owed >= STEP) {
        owed -= STEP;
        if (auto) now = bot(sim, auto);
        bodies.note(sim);
        for (const e of sim.step(now)) show[e.type]?.(e);
        stepped();
        now = { mx: input.mx, my: input.my };
        if (asking) break;
      }
      sparks.update(dt, NOBODY);
    }
    const k = running && !asking ? owed / STEP : 1, p = sim.player, boss = sim.fighters.some((f) => f.def.boss && f.hp > 0);
    flying(running && !asking ? dt : 0, k);
    magic.follow(sim, dt, running && !asking ? (k - 1) * STEP : 0);
    if (sim.finale) {
      const q = sim.finale, day = Math.min(1, q.n / 7);
      q.t += dt;
      if (q.n < 7 && q.t > 2.6 + q.n * 1.5) { q.n += 1; magic.toll(q.x, q.z, 1 + q.n / 3); noise("bell", 1, q.x, { rate: 0.62 }); jolt(0.12); hand.rumble(0.7, 0.3, 300); }
      for (const l of lights) { l.light.color.lerpColors(l.colour, DAWN, day * l.share); l.light.intensity = l.power * (1 + (l.light.isDirectionalLight ? 2.2 : 1.6) * day); }
    }
    magic.update(dt);
    bodies.draw(sim, dt, k);
    ribbons.draw(sim, k * STEP);
    hud.update(sim, toScreen);
    const tx = Math.min(9.5, Math.max(-9.5, p.x + p.vx * 0.22)), tz = Math.min(4.5, Math.max(-5.5, -p.y - p.vy * 0.22 - 0.9)), ease = 1 - Math.exp(-4.5 * real);
    look.x += (tx - look.x) * ease; look.z += (tz - look.z) * ease;
    zoomed += ((sim.finale ? 1.12 : boss ? 0.8 : hud.act && !running ? 0.92 : 0.62) - zoomed) * (1 - Math.exp(-1.6 * real));
    shake *= Math.exp(-9 * real);
    camera.position.copy(look).addScaledVector(away, zoomed);
    camera.lookAt(look);
    camera.position.x += Math.sin(t * 71) * shake * 0.6; camera.position.y += Math.sin(t * 83 + 1) * shake * 0.6;
    camera.updateMatrixWorld();
    if (sound.ctx) sound.loop("burning", Math.max(0, ...SCENE.fires.map((f) => 0.4 * f.power * (1 - Math.hypot(f.at[0] - look.x, f.at[1] - look.z) / 11))));
    if (was !== null && !window.game.filming) { const q = quality.frame(real); if (q) resize(q); }      // before the picture is drawn: a canvas made anew is empty
    was = t;
    tick(dt, t);
    music.play(boss ? "boss" : running && sim.phase === "fight" ? "fight" : "night");
    music.duck = hud.act ? 0.6 : 1;
    music.update(real);
  }
  let held = null;
  const merge = (a, b) => (a ? { ...a, ...b } : b);

  // ------------------------------------------------------------ made ready before anybody plays
  loading("光影（第一次要久一点）");
  const lights = scene.children.filter((o) => o.isDirectionalLight || o.isHemisphereLight).map((light) => ({ light, colour: light.color.clone(), power: light.intensity, share: light.isDirectionalLight ? 0.8 : 0.5 }));
  const extras = kinds.map((type, i) => ({ id: `warm${i}`, team: "enemy", def: { ...FOES[type] }, char: chars[FOES[type].char], x: i * 2 - 4, y: 0, yaw: 0, t: 0, clip: "idle", state: "idle", height: chars[FOES[type].char].height * (FOES[type].scale ?? 1), flash: 0, onGround: true }));
  bodies.draw({ fighters: [...sim.fighters, ...extras] }, 0.016, 1);
  window.game = { sim, results: [], frames: 0, ready: false, hud, spells, magic };
  magic.warp.pass.enabled = true;
  let clock = 0;
  // every new thing stands in the picture once, so that its shader and its shadow are made now
  { const o = new THREE.Vector3(look.x, 1, look.z); magic.bolts.strike(o, o.clone().setX(o.x + 1)); magic.sign(o.x, o.z, [0, 0, 0], 0.01, 9); }
  marks.stamp([look.x, look.z], 0.01, [0, 0, 0, 0]);          // the pass that draws marks is made now, not with the first blow
  const drawn = () => { camera.position.copy(look).addScaledVector(away, 0.9); camera.lookAt(look); tick(0.016, (clock += 0.016)); };
  drawn();
  window.game.warm = await warmUp({ renderer, scene, camera, draw: drawn, stand: () => standAll(scene), canvas: compose.inputBuffer, say: (w) => loading(/(\d+)%/.test(w) ? `光影 ${w.match(/(\d+)%/)[1]}%` : "光影") });
  bodies.draw(sim, 0.016, 1);
  loading(null);
  window.game.ready = true;

  const open = async () => {
    if (!auto && run.fresh) await hud.title(() => true);
    sound.unlock().catch((e) => console.error("sound", e));
    music.unlock();
    running = true;
    hud.say(area.name, area.text, 4);
  };
  for (const e of ["keydown", "pointerdown"]) addEventListener(e, () => { music.unlock(); sound.unlock().catch(() => {}); }, { once: true });
  open();
  return frame;
}
