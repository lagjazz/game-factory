// Runs a brawler: a top-down fighting trial (kits/web/brawler). Started by core/main.js.
// ?bot=1 the computer plays the hero (the gate) · ?seed=N the dice · ?reduced=1 no shake or punch, fewer sparks
// ?wave=N start at trial N · ?skip=1 no title screen · ?demo=1 every move and combo of the hero, slowed (demo.js)
// ?hero=KEY play that one of game.heroes (heroes.js); the title screen offers the choice too · ?carry=1 with the reward (game.reward) in hand. Do not edit: change game.json instead.
import { Sound } from "../core/audio.js";
import { Music } from "../core/music.js";
import { fightsOf } from "./level.js";
import { BrawlSim } from "./sim.js";
import { chooseBoon } from "./ai.js";
import { PUNISH, STEP, TIERS } from "./rules.js";
import { createView } from "./view.js";
import { Hud } from "./hud.js";
import { listen } from "./input.js";
import { A, LB, LEFT, RB, RIGHT, rumble, watcher } from "./pad.js";
import { Demo } from "./demo.js";
import { carrying, earned, withHero } from "./heroes.js";

const SPEEDS = [0.05, 0.1, 0.25, 0.5, 1];

const query = new URLSearchParams(location.search);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** What localStorage has under `key`, or `or` (nothing there, or not readable). */
const stored = (key, or) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? or;
  } catch {
    return or;
  }
};
const HIT_SOUND = { light: "light", medium: "medium", heavy: "heavy", crit_finisher: "crit" };

export async function run(game, gf, loading = { say() {}, done() {} }) {
  const bot = query.has("bot");
  let demo = null; // ?demo=1: set once the fight starts
  let speed = 1; // index into SPEEDS
  const scenes = !query.has("noscenes"); // the gate's hands test the controls, not the story
  const reduced = query.has("reduced") || matchMedia("(prefers-reduced-motion: reduce)").matches;
  let seed = Number(query.get("seed") ?? 1);
  game = carrying(withHero(game, query.get("hero") ?? game.player), query.has("carry")); // a new game object: the one passed in stays as it was
  loading.say("Fighters' moves");
  const names = [...new Set(Object.values(game.fighters).map((f) => f.char))];
  const chars = Object.fromEntries(await Promise.all(names.map(async (n) => {
    const r = await fetch(`./assets/chars/${n}.json`);
    if (!r.ok) throw new Error(`chars/${n}.json: ${r.status}`);
    return [n, await r.json()];
  })));
  let sim = new BrawlSim(game, chars, seed, { autoplay: bot, scenes });
  const stage = document.getElementById("stage");
  const view = await createView(stage, game, chars, sim, loading.say, { reduced });
  const hud = new Hud(document.getElementById("hud"), game);
  const sound = new Sound(game.sounds);
  const music = game.music ? new Music(game.music) : null; // {cue: [url, ...]}: the score follows the play
  let told = null; // a scene's own cue, until the scene is over
  const cueNow = () => {
    if (told) return told;
    if (sim.state === "title") return "title";
    const enc = sim.level?.encounters[sim.wave];
    if (sim.phase === "encounter" && enc) return enc.music ?? (enc.boss ? "boss" : "fight");
    return sim.level ? "street" : "fight";
  };
  let speaking = null; // the voice of the line on screen
  const speak = (url) => {
    speaking?.pause();
    speaking = url && !bot ? new Audio(url) : null;
    if (speaking) ((speaking.volume = 1), speaking.play().catch(() => {}));
  };
  hud.onMusic = () => music?.another();
  addEventListener("keydown", (e) => e.code === "KeyT" && !e.repeat && hud.changeTune());
  let paused = false;
  const input = listen({
    onPause: () => {
      paused = !paused;
      hud.toggleMoves(paused); // the pause screen is the move list
    },
    onMoves: () => (paused = hud.toggleMoves()),
    onPick: (i) => hud.pick?.(i),
  });
  const mods = Object.values(import.meta.glob("../../mods.js", { eager: true }))[0]?.default;
  mods?.start?.({ game, view, sound, hud });
  Object.assign(gf, { juice: [], trace: [], draws: 0 });

  const heard = {};
  const say = (name, volume = 1, at = null, every = 0.03, rate = 1) => {
    if (!sound.ctx || gf.clock < (heard[name] ?? 0)) return;
    heard[name] = gf.clock + every;
    const s = at ? view.toScreen(at[0], at[1], at[2] ?? 1) : null;
    sound.play(name, volume, s ? (s.x / innerWidth) * 2 - 1 : 0, { rate });
  };
  // each light or medium blow of a combo a little higher (the juice spec's pitch escalation), at most a major third:
  // a whole pentatonic run doubled the playback rate and turned a deep thud into a thin, hissy snap; heavy blows and
  // finishers keep their weight
  const climb = (combo, tier) => (tier === "light" || tier === "medium" ? Math.min(1.26, 1 + 0.05 * Math.max(0, (combo ?? 1) - 1)) : 1);
  let slow = 0; // seconds of slow motion left (the last blow of a fight)

  const handle = (e) => {
    gf.events[e.type] = (gf.events[e.type] ?? 0) + 1;
    view.event(e, sim);
    hud.event(e, sim, view);
    mods?.event?.(e, sim);
    const p = sim.player;
    if (e.type === "line") {
      const v = e.line?.voice;
      speak(v?.[p.key]?.url ?? v?.url);
      for (const cue of [e.line?.cue].flat()) if (cue?.startsWith?.("music:")) told = cue.slice(6);
    }
    if (e.type === "scene_end") (speak(null), (told = null));
    if (e.type === "blast") (say("smash", 1, e.at, 0.05, 0.6), say("crit", 1, e.at, 0.05, 0.6), say("fall", 1, e.at, 0.05, 0.7), !bot && rumble(1, 400));
    if (e.type === "hit" && e.ko && e.att === p) say("crowd_cheer", e.last || e.o.def.boss ? 0.8 : 0.35, e.at, 2.5);
    if (e.type === "super") say("crowd_cheer", 0.6, null, 2.5);
    if (e.type === "hit") {
      // contact = hitstop = flash = effects, all on this step: the gate reads this record
      gf.juice.push({ frame: e.frame, render: gf.frames, tier: e.tier, stop: e.o.hitstop, want: TIERS[e.tier].stop + (e.counter ? 2 : 0) + (e.punish ? PUNISH.stop : 0) + (e.ko ? 4 : 0), flash: e.o.flash, key: e.key });
      if (gf.juice.length > 400) gf.juice.shift();
      // a fireball landing is a bright burst and a crack, with the old blast as its tail: no body thud under it
      // (a punch's thud masked the burst and the hit sounded muffled)
      if (e.shot) {
        say("ki_hit", 1, e.at, 0.05);
        say("crack", 0.5, e.at, 0.05);
      } else say(e.throw ? "throw" : HIT_SOUND[e.tier] ?? "light", e.tier === "light" ? 0.85 : 0.95, e.at, 0.03, e.att === p ? climb(e.combo, e.tier) : 1);
      // every fist and foot has a body under it: a low thump beneath the smaller blows
      if (!e.shot && !e.throw && !e.bump && (e.tier === "light" || e.tier === "medium")) say("heavy", e.tier === "light" ? 0.32 : 0.45, e.at, 0.03, 0.78);
      if (e.slam) (say("fall", 1, e.at, 0.05, 0.85), say("heavy", 0.9, e.at, 0.05, 0.7));
      if (!bot && (e.o === p || e.att === p)) rumble({ light: 0.25, medium: 0.45, heavy: 0.7, crit_finisher: 1 }[e.tier] ?? 0.3, e.o === p ? 180 : 90);
      if (e.tier !== "light" && Math.random() < 0.55) say("pain", e.o === p ? 0.55 : 0.6, e.at, 0.35);
      if (e.shot) say("blast", 0.5, e.at, 0.05);
      if (e.ko && e.o.team === "enemy" && (e.o.def.boss || sim.foes(p).length === 0)) slow = reduced ? 0 : 1.2;
    }
    if (e.type === "block") {
      say(e.shield ? "knock" : "block", e.shield ? 0.95 : 0.75, e.at, 0.05, e.shield ? 0.75 : 1); // a blow on the iron umbrella: a low dull clang
      if (e.broke) say("heavy", 0.8, e.at, 0.05, 0.7);
    }
    if (e.type === "dragon_warn") (say("gong", 1, null, 0.3), say("warn", 0.7, [e.at[0], e.at[1], 3], 0.1));
    if (e.type === "hazard_warn") say("warn", 0.6, [e.at[0], e.at[1], 3], 0.1);
    if (e.type === "hazard_fall") {
      say("smash", 1, e.at, 0.05, 0.85);
      say("fall", 0.8, e.at, 0.05);
      if (!bot && Math.hypot(p.x - e.at[0], p.y - e.at[1]) < 4) rumble(0.5, 160);
    }
    if (e.type === "smash") say("smash", 0.9, e.at, 0.05);
    if (e.type === "topple") (say("smash", 1, [e.f.x, e.f.y, 0.4], 0.05, 1.1), say("crowd_cheer", 0.6, null, 2.5));
    if (e.type === "arm_break") say("smash", 0.8, e.at, 0.05, 1.25);
    if (e.type === "pickup") say("knock", 0.6, [e.f.x, e.f.y, 0.3], 0.05, 1.3);
    if (e.type === "arm_drop") say("knock", 0.55, e.at, 0.05, 1.1);
    if (e.type === "hit" && e.att.arm && /^arm_/.test(e.key ?? "")) say("knock", 0.9, e.at, 0.03, e.tier === "heavy" ? 0.8 : 1); // wood on the body, over the blow
    if (e.type === "wall") {
      say("heavy", 0.9, e.at, 0.05, 0.8);
      say("fall", 0.7, e.at, 0.05);
      if (!bot && (e.f === p || e.f.sentBy === p)) rumble(0.6, 140);
    }
    if (e.type === "splash") {
      say("splash", 1, e.at, 0.05, 0.9 + Math.random() * 0.1);
      if (!bot && (e.f === p || e.f.sentBy === p)) rumble(0.8, 220);
    }
    if (e.type === "prop_hit") say("knock", 0.7, e.at, 0.05);
    if (e.type === "eat") say("click", 0.6, null, 0.2, 0.7);
    if (e.type === "open") (say("block", 1, [e.f.x, e.f.y, 1.2], 0.05, 0.75), !bot && rumble(0.5, 140)); // his rush stopped dead on a guard
    if (e.type === "warn") say("warn", 0.9, [e.f.x, e.f.y, 1.6], 0.2); // a foe about to rush shouts first
    if (e.type === "startup") {
      if ((e.move.kind === "special" || e.move.kind === "follow") && Math.random() < 0.6) say("shout", 0.6, [e.f.x, e.f.y, 1.6], 0.4);
    }
    if (e.type === "swing" && !e.move.projectile) {
      // the swish as the strike leaves, by weight: short and high for a jab, long and low for a heavy
      const w = e.move.tier === "light" ? "whiff_light" : e.move.tier === "medium" ? "whiff_medium" : "whiff_heavy";
      say(w, e.move.tier === "light" ? 0.45 : 0.65, [e.f.x, e.f.y, 1], 0.04, 0.94 + Math.random() * 0.12);
    }
    if (e.type === "shot") say("projectile", 0.8, [e.f.x, e.f.y, 1.2], 0.1);
    if (e.type === "ex") {
      if (!bot && e.f === sim.player) rumble(0.4, 120);
      say("super", 0.45, [e.f.x, e.f.y, 1.2], 0.3, 1.25);
    }
    if (e.type === "rush") say("whiff_heavy", 0.8, [e.f.x, e.f.y, 1], 0.05, 0.8);
    if (e.type === "clash") say("heavy", 0.9, e.at);
    if (e.type === "super") {
      if (!bot) rumble(0.8, 300);
      say("super", 1, null, 0.5);
      say("shout", 0.9, null, 0.5);
    }
    if (e.type === "land" && e.heavy) say("fall", 0.8, [e.f.x, e.f.y, 0], 0.08);
    if (e.type === "ko") say("fall", 0.9, [e.o.x, e.o.y, 0], 0.1);
    if (e.type === "ko" && e.last) setTimeout(() => say("ko", 0.8, null, 1), 450);
    if (e.type === "wave") say("shout", 0.7, null, 1);
    if (e.type === "lost") say("lose", 0.8, null, 1);
    if (e.type === "boons") offer();
    if (e.type === "won" || e.type === "lost") finish(e.type);
  };

  let choosing = false;
  async function offer() {
    if (choosing) return;
    choosing = true;
    const id = bot ? (await new Promise((r) => setTimeout(r, 600)), chooseBoon(sim)) : await hud.boons(sim.choices, sim.taken);
    say("click", 0.6, null, 0.1);
    sim.chooseBoon(id);
    choosing = false;
  }

  async function finish(result) {
    const s = sim.stats;
    gf.results.push({ result, wave: sim.wave + 1, seconds: Math.round(sim.frame / 60), hp: sim.player.hp, hits: s.hits, maxCombo: s.maxCombo,
      supers: s.supers, throws: s.throws, used: { ...s.used }, boons: [...sim.taken] });
    await new Promise((r) => setTimeout(r, bot ? 600 : 2200));
    if (bot) {
      sim = gf.sim = new BrawlSim(game, chars, ++seed, { autoplay: true, scenes });
      view.reset(sim);
      sim.start();
      return;
    }
    const lines = `Trials cleared ${s.cleared} / ${fightsOf(game).length} · Longest combo ${s.maxCombo} · Supers ${s.supers} · Throws ${s.throws}`;
    if (result === "won") {
      // one chapter of several (factory/pipelines/web_chapters.py): remembered as won, and on to the next
      if (game.chapter) {
        const won = new Set(stored("chapters-cleared", []));
        localStorage.setItem("chapters-cleared", JSON.stringify([...won.add(game.chapter)]));
      }
      if (game.chapter) {
        const gained = game.reward?.after === game.chapter ? `<p class="gained">得到 <b>${esc(game.reward.name)}</b><br>${esc(game.reward.note ?? "")}</p>` : "";
        const on = game.next ? `Ⓐ 或点击：${esc(game.next.name)}` : "Ⓐ 或点击：回到选章";
        await hud.screen(`<h2>${esc(game.subtitle ?? "")} · 完</h2><p class="stats">${lines}</p>${gained}<p class="go">${on}</p>`);
        location.href = game.next ? `${game.next.url}?hero=${encodeURIComponent(game.player)}` : "../";
        return;
      }
      await hud.screen(`<h2>Trial complete</h2><p class="stats">${lines}<br>Boons: ${sim.taken.map((id) => game.boons.find((b) => b.id === id)?.name).join(" · ") || "none"}</p><p class="go">Click or Ⓐ to fight again</p>`);
      sim = gf.sim = new BrawlSim(game, chars, ++seed, { autoplay: false, scenes });
      view.reset(sim);
      sim.start();
    } else {
      await hud.screen(`<h2>Defeated</h2><p class="stats">${lines}</p><p class="go">Click or Ⓐ to retry trial ${sim.wave + 1} — your boons stay</p>`);
      sim.retry();
    }
  }

  let owed = 0;
  let stepT = 0;
  view.onFrame((dt) => {
    gf.frames += 1;
    gf.clock += dt;
    // game.pace: how fast the fight runs (0.9: a tenth slower, weightier); a scene keeps its own time, its voices do too
    const scale = demo ? SPEEDS[speed] : (slow > 0 ? 0.3 : 1) * (sim.state === "scene" ? 1 : game.pace ?? 1);
    slow = Math.max(0, slow - dt);
    if (paused && input.poll().has("LP")) hud.changeTune(); // the pad's Menu button resumes, X changes the tune
    if (!paused && sim.state !== "title") {
      owed = Math.min(owed + dt * scale, 0.1);
      let controls = bot || owed < STEP ? {} : input.read(); // read the hands only when a step will use them
      while (owed >= STEP) {
        owed -= STEP;
        if (demo && !demo.entry) demo.go(0); // the demo plays round again
        sim.step(demo ? demo.controls() : controls);
        for (const e of sim.drain()) handle(e);
        controls = { ...controls, pressed: [], jump: false, lock: false }; // one-time presses act once
      }
    }
    // footsteps for the hero
    const p = sim.player;
    if (p && (p.state === "walk" || p.state === "run")) {
      stepT -= dt * (p.state === "run" ? 2.6 : 1.5);
      if (stepT <= 0) {
        stepT = 0.5;
        say("step", 0.25, [p.x, p.y, 0], 0.1);
      }
    }
    if (music) {
      music.duck = speaking && !speaking.paused && !speaking.ended ? 0.45 : paused ? 0.6 : 1;
      music.play(cueNow());
      music.update(dt);
    }
    const heardThere = view.alive?.heard();
    if (heardThere?.wings) say("wings", 0.5, null, 0.4);
    if (heardThere?.bang) say("cracker", 0.55, null, 0.03, 0.9 + Math.random() * 0.3);
    mods?.frame?.(dt, sim);
    view.draw(dt, owed / STEP);
    gf.draws = view.renderer.info.render.calls;
    if (sim.player) hud.update(sim, view, dt);
    if (demo) hud.caption(demo, SPEEDS[speed]);
  });

  loading.say("Warming up");
  const { uses, ...took } = await view.warm();
  Object.assign(gf, { uses, warmed: took });
  Object.assign(gf, { sim, view, hud, clock: 0, ready: true });
  loading.done();
  if (!bot && !query.has("skip") && !query.has("demo")) {
    const gift = earned(game, stored("chapters-cleared", [])) ? { on: stored("reward-carried", true) } : null;
    const chosen = await hud.title(game.player, gift);
    if (gift) localStorage.setItem("reward-carried", JSON.stringify(gift.on));
    if (chosen !== game.player || gift?.on) {
      game = carrying(withHero(game, chosen), gift?.on);
      hud.setHero(game);
      sim = gf.sim = new BrawlSim(game, chars, seed, { autoplay: bot, scenes });
      view.reset(sim);
    }
  } else hud.root.classList.remove("bw-pre");
  music?.unlock();
  sound.unlock().catch((e) => gf.errors.push(`sound: ${e}`));
  sim.start();
  const wave = Number(query.get("wave") ?? 1) - 1;
  if (wave > 0 && wave < fightsOf(game).length) sim.beginWave(wave);
  if (query.has("demo")) {
    demo = gf.demo = new Demo(sim, game);
    const act = { slower: () => (speed = Math.max(0, speed - 1)), faster: () => (speed = Math.min(SPEEDS.length - 1, speed + 1)),
      next: () => demo.go(demo.index + 1), back: () => demo.go(demo.index - 1), again: () => demo.go(demo.index) };
    const KEY = { BracketLeft: "slower", BracketRight: "faster", KeyN: "next", KeyB: "back", KeyR: "again" };
    addEventListener("keydown", (e) => act[KEY[e.code]]?.());
    // the pad: LB / RB slower / faster, right / left (d-pad or stick) next / back, A again; Menu pauses as ever
    const PAD = { [LB]: "slower", [RB]: "faster", [RIGHT]: "next", [LEFT]: "back", [A]: "again" };
    const fresh = watcher();
    setInterval(() => { for (const b of fresh()) act[PAD[b]]?.(); }, 30);
  }
}
