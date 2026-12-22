// Gate for a brawler: node check.mjs PROJECT SHOTS_DIR -> JSON on the last line ({ok, problems, ...}).
// 1. Headless, with this game's own fighters (dist/assets): every move's input gives that move; scripted combos land
//    (a normal cancelled into a special, a launcher into a juggle, a super into its finisher, a fireball, a throw);
//    every blow's hitstop is its tier's; the computer-played hero wins at least half its runs, uses every special,
//    never stalls; the same seed plays the same fight.
// 2. Real Chrome: title, the fight, a super, a boss, the boon cards; no console errors; draw calls under budget.
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CHROME, serve } from "../core/serve.mjs";
import { fastFrames, judgeBodies, watchBodies } from "../core/fastscreen.mjs";
import { BrawlSim } from "./sim.js";
import { InputLog, ordered, wanted } from "./inputs.js";
import { chooseBoon, reachOf } from "./ai.js";
import { TIERS } from "./rules.js";
import { fightsOf } from "./level.js";
import { heroesOf, withHero } from "./heroes.js";

const [project, shots] = process.argv.slice(2, 4).map((p) => resolve(p));
mkdirSync(shots, { recursive: true });
const dist = join(project, "dist/assets");
const base = JSON.parse(readFileSync(join(dist, "game.json"), "utf-8"));
const heroes = heroesOf(base);
// the headless checks run once for each hero the title screen offers (heroes.js), the browser's with the default one
let game = base;
const chars = {};
for (const f of Object.values(game.fighters)) chars[f.char] ??= JSON.parse(readFileSync(join(dist, "chars", `${f.char}.json`), "utf-8"));
const problems = [];
const checks = {};
const ARENA_DRAWS = 200;
// a chapter's street runs on past the screen: two stretches of instanced props are in view at once
const CHAPTER_DRAWS = 260;
const DRAWS = game.level ? CHAPTER_DRAWS : ARENA_DRAWS;
let hero = game.fighters[game.player];
let moves = game.movesets[hero.moves];
function useHero(key) {
  game = withHero(base, key);
  hero = game.fighters[key];
  moves = game.movesets[hero.moves];
}

// ---------- 1. headless ----------

/** Every move of the hero: its written input, typed into a fresh log, asks for exactly that move. */
function inputsResolve() {
  const list = ordered(moves);
  const bad = [];
  for (const { key, move, input } of list) {
    const log = new InputLog();
    let f = 0;
    const push = (d, pressed = []) => log.push(f++, d, pressed);
    for (let i = 0; i < 6; i++) push(5);
    if (input.charge) for (let i = 0; i < 40; i++) push(Number(input.charge));
    const crouchNormal = move.kind === "normal" && input.motion === "2";
    const digits = crouchNormal ? [] : [...input.motion].map(Number);
    if (input.charge) digits.push(6);
    const buttons = input.button === "P" ? ["HP"] : input.button === "K" ? ["HK"] : input.button.split("+");
    digits.forEach((d, i) => push(d, i === digits.length - 1 ? buttons : []));
    if (!digits.length) push(5, buttons);
    const got = wanted(log, list, { air: input.air, crouch: crouchNormal, meter: 300, allowed: () => true });
    if (got?.key !== key) bad.push(`${key} (${move.input}) -> ${got?.key ?? "nothing"}`);
  }
  if (bad.length) problems.push(`inputs that do not give their move: ${bad.join("; ")}`);
  return { moves: list.length, bad };
}

const STICK = { 5: [0, 0], 6: [1, 0], 4: [-1, 0], 2: [0, -1], 8: [0, 1], 3: [0.7, -0.7], 1: [-0.7, -0.7], 9: [0.7, 0.7], 7: [-0.7, 0.7] };
/** The controls that type an input for a hero facing +x: "236P" -> one step per digit, the button on the last. */
function typed(input, { crouch = false } = {}) {
  const m = /^(?:\[([46])\])?([1-9]*)(.+)$/.exec(input);
  const button = m[3] === "P" ? ["HP"] : m[3] === "K" ? ["HK"] : m[3].split("+");
  const out = [];
  if (m[1]) for (let i = 0; i < 40; i++) out.push({ sx: -1, sy: 0 });
  const digits = m[2] === "2" && crouch ? [] : [...m[2]].map(Number);
  if (m[1]) digits.push(6);
  for (const d of digits) out.push({ sx: STICK[d][0], sy: STICK[d][1] });
  if (!out.length) out.push({});
  out[out.length - 1] = { ...out[out.length - 1], pressed: button };
  return out.map((c) => ({ ...c, crouch }));
}

/** The hero at the centre facing +x, one still sparring partner (the first thug) `gap` metres ahead. */
function duel(gap) {
  const sim = new BrawlSim(game, chars, 11, { scenes: false });
  sim.start();
  sim.state = "fight";
  if (sim.level) {
    // a chapter starts with nobody about: an open floor and the first fight's first foe
    sim.shape = { kind: "walk", pieces: [{ kind: "circle", x: 0, y: 0, r: 50 }] };
    const first = fightsOf(game)[0];
    sim.spawn(first.enemies?.[0]?.fighter ?? first.boss, "enemy", 3, 0);
  }
  sim.fighters = sim.fighters.filter((f) => f.team === "player" || f === sim.fighters.find((x) => x.team === "enemy"));
  const p = sim.player;
  const d = sim.fighters.find((f) => f.team === "enemy");
  Object.assign(p, { x: 0, y: 0, yaw: 0, target: d.id });
  Object.assign(d, { x: gap, y: 0, yaw: Math.PI, hp: 5000, hpMax: 5000 });
  d.def = { ...d.def, ai: { skill: 0, aggro: 0 }, stun: 9999 };
  d.memory.plan = { range: gap };
  d.memory.next = 1e9;
  return { sim, p, d };
}

/** Play a script: [input, wait] pairs; wait "hit" holds the next input until the hero's blow lands (then 2 frames). */
function play(sim, script, frames = 260) {
  const hits = [];
  let queue = [];
  let k = 0;
  let waitHit = false;
  let landed = 0;
  for (let i = 0; i < frames; i++) {
    if (!queue.length && !waitHit && k < script.length) {
      const [input, wait, opts] = script[k++];
      queue = [...typed(input, opts), ...(wait === "hit" ? [] : Array(wait).fill({}))];
      waitHit = wait === "hit";
      landed = hits.length;
    }
    const c = queue.shift() ?? {};
    if (waitHit && !queue.length && hits.length > landed) {
      waitHit = false;
      queue = [{}, {}];
    }
    sim.step(c);
    for (const e of sim.drain()) if (e.type === "hit" && e.att === sim.player) hits.push(e);
  }
  return hits;
}

const keyOf = (pred) => Object.keys(moves).find((k) => pred(moves[k], k));

function combos() {
  const out = {};
  const p0 = duel(1).p;
  const want = (name, ok, detail) => {
    out[name] = { ok, ...detail };
    if (!ok) problems.push(`combo "${name}" did not land: ${JSON.stringify(detail)}`);
  };
  // a normal that cancels into a special
  const standing = (tier) => keyOf((m) => m.kind === "normal" && !m.input.startsWith("2") && !m.input.startsWith("j.") && m.tier === tier && (m.cancel ?? []).includes("special"));
  const normal = standing("medium") ?? standing("heavy");
  const special = keyOf((m) => m.kind === "special" && !m.projectile && m.on_hit === "knockdown") ?? keyOf((m) => m.kind === "special" && !m.projectile);
  if (normal && special) {
    const { sim } = duel(reachOf(p0, normal) - 0.45);
    const hits = play(sim, [[moves[normal].input, "hit"], [moves[special].input, 0]]);
    want("normal xx special", hits[0]?.key === normal && hits.some((h) => h.key === special && h.combo >= 2), { normal, special, got: hits.map((h) => h.key) });
  }
  // a launcher, then a rising special catching the falling foe
  const launcher = keyOf((m) => m.kind === "normal" && m.on_hit === "launch");
  const rising = keyOf((m) => m.kind === "special" && m.on_hit === "launch") ?? special;
  if (launcher && rising) {
    const { sim, d } = duel(reachOf(p0, launcher) - 0.4);
    const hits = play(sim, [[moves[launcher].input.slice(1), "hit", { crouch: true }], [moves[rising].input, 0]]);
    want("launcher, juggle", hits[0]?.key === launcher && hits.some((h) => h.key === rising && h.combo >= 2), { launcher, rising, got: hits.map((h) => h.key), juggle: d.juggle });
  }
  // a normal into the super, through to its finishing blow
  const sup = keyOf((m) => m.kind === "super");
  if (sup && normal) {
    const { sim, p } = duel(reachOf(p0, normal) - 0.45);
    p.meter = 100;
    const hits = play(sim, [[moves[normal].input, "hit"], [moves[sup].input, 0]], 360);
    const fin = moves[sup].then;
    want("normal xx super", hits.some((h) => h.key === sup) && (!fin || hits.at(-1)?.key === fin), { super: sup, finisher: fin, got: hits.map((h) => h.key) });
    out.superHits = hits.length;
  }
  // a fireball from across the floor
  const shot = keyOf((m) => m.projectile);
  if (shot) {
    const { sim } = duel(6);
    const hits = play(sim, [[moves[shot].input, 0]], 160);
    want("fireball", hits.some((h) => h.key === shot && h.shot), { shot, got: hits.map((h) => h.key) });
  }
  const thr = keyOf((m) => m.kind === "throw");
  if (thr) {
    const { sim } = duel(0.75);
    const hits = play(sim, [[moves[thr].input, 0]], 90);
    want("throw", hits.some((h) => h.throw), { throw: thr, got: hits.map((h) => h.key) });
  }
  return out;
}

/** A whole run played by the computer: the record of what happened. */
function botRun(seed, limit = 60 * 60 * 15) { // fifteen minutes: a chapter of six fights, its lines read
  const sim = new BrawlSim(game, chars, seed, { autoplay: true });
  sim.start();
  let lastHit = 0;
  let stall = 0;
  const juice = [];
  const trace = [];
  for (let i = 0; i < limit && !["won", "lost"].includes(sim.state); i++) {
    if (sim.state === "boon") sim.chooseBoon(chooseBoon(sim));
    sim.step();
    for (const e of sim.drain()) {
      if (e.type === "hit") {
        lastHit = sim.frame;
        // contact = hitstop: the struck body's hitstop is set by the tier on the very step the blow lands
        // (a knockout always stops like a finisher; a trade keeps the longer of the two stops)
        const want = e.ko ? TIERS.crit_finisher.stop + 4 : TIERS[e.tier].stop + (e.counter ? 2 : 0);
        if (e.o.hitstop < want || e.o.flash <= 0) juice.push(`${e.key} ${e.tier}: hitstop ${e.o.hitstop} want ${want}, flash ${e.o.flash}`);
        trace.push(`${e.frame}:${e.key}:${e.damage}`);
      }
    }
    // walking a chapter between fights is not a stall: count only while foes are about
    if (sim.state === "fight" && sim.phase !== "explore") stall = Math.max(stall, sim.frame - lastHit);
    else lastHit = sim.frame;
  }
  return { seed, result: sim.state, wave: sim.wave + 1, seconds: Math.round(sim.frame / 60), hp: sim.player.hp, stall: Math.round(stall / 60),
    used: Object.keys(sim.stats.used).filter((k) => sim.stats.used[k]), supers: sim.stats.supers, maxCombo: sim.stats.maxCombo, juice, trace: trace.join(",") };
}

function headless() {
  checks.inputs = inputsResolve();
  checks.combos = combos();
  const runs = [1, 2, 3, 4, 5, 6].map((s) => botRun(s));
  const wins = runs.filter((r) => r.result === "won").length;
  checks.bot = runs.map(({ trace, juice, ...r }) => ({ ...r, juiceProblems: juice.length }));
  if (wins < runs.length / 2) problems.push(`the computer-played hero won ${wins}/${runs.length} runs (needs half)`);
  for (const r of runs) {
    if (!["won", "lost"].includes(r.result)) problems.push(`seed ${r.seed}: the run never ended (${r.result} at trial ${r.wave})`);
    if (r.stall > 40) problems.push(`seed ${r.seed}: ${r.stall} s without a blow landing`);
    if (r.juice.length) problems.push(`seed ${r.seed}: hitstop not the tier's: ${r.juice.slice(0, 3).join("; ")}`);
  }
  const used = new Set(runs.flatMap((r) => r.used));
  const specials = Object.keys(moves).filter((k) => moves[k].kind === "special");
  const unused = specials.filter((k) => !used.has(k));
  if (unused.length) problems.push(`specials the hero never used in ${runs.length} runs: ${unused.join(", ")}`);
  if (!runs.some((r) => r.supers > 0)) problems.push("the hero never used a super");
  checks.wins = `${wins}/${runs.length}`;
  const again = botRun(1);
  if (again.trace !== runs[0].trace) problems.push("the same seed did not play the same fight");
}

// ---------- 2. Chrome ----------

// A fake Xbox pad the page reads through navigator.getGamepads(); window.__pad.set(i, down) / .stick(x, y) work it.
const FAKE_PAD = () => {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false }));
  const pad = { id: "Xbox Wireless Controller (STANDARD GAMEPAD)", index: 0, connected: true, mapping: "standard", buttons, axes: [0, 0, 0, 0], timestamp: 0 };
  window.__pad = {
    set: (i, down) => Object.assign(buttons[i], { pressed: down, value: down ? 1 : 0 }),
    stick: (x, y) => ((pad.axes[0] = x), (pad.axes[1] = y)),
  };
  navigator.getGamepads = () => [pad, null, null, null];
};

/** Bodies on a 180 Hz screen (core/fastscreen.mjs): whole, and planted feet planted. */
async function fastScreen(open, until, shot) {
  const f = await open("?bot=1&seed=2", fastFrames);
  await until(f.page, () => window.__gf.sim.state === "fight");
  checks.fast_screen = await watchBodies(f.page, 8000);
  problems.push(...judgeBodies(checks.fast_screen));
  await shot(f.page, "12_fast_screen");
  await f.ctx.close();
}

/** In a chapter (game.json "level"), take the hero to the fight ahead and wait for its foes; an arena is already there. */
async function toFight(page, until) {
  await page.evaluate(() => {
    const s = window.__gf.sim;
    const enc = s.level?.encounters[s.wave];
    if (enc && s.phase === "explore") [s.player.x, s.player.y] = enc.at;
  });
  await until(page, () => window.__gf.sim.state === "fight" && window.__gf.sim.fighters.some((f) => f.team === "enemy"), null, 10000);
}

/** A person's hands: from the title into the fight, moving, striking, getting up, choosing a boon - by keyboard and
 * by an Xbox pad. The computer-played runs never press a key, so without this a dead control goes unnoticed. */
async function hands(open, until, shot) {
  const used = (page) => page.evaluate(() => Object.values(window.__gf.sim.stats.used ?? {}).reduce((a, b) => a + b, 0));
  const where = (page) => page.evaluate(() => [window.__gf.sim.player.x, window.__gf.sim.player.y]);
  const calm = (page) => page.evaluate(() => { for (const f of window.__gf.sim.fighters) if (f.team === "enemy") f.memory.next = 1e12; });
  // keyboard
  const k = await open("?seed=6&noscenes");
  await k.page.waitForTimeout(500);
  await k.page.keyboard.press("Enter");
  if (!(await until(k.page, () => window.__gf.sim.state === "fight", null, 15000))) problems.push("keyboard: Enter on the title did not start the fight");
  await calm(k.page);
  let from = await where(k.page);
  await k.page.keyboard.down("KeyW");
  await k.page.waitForTimeout(600);
  await k.page.keyboard.up("KeyW");
  let to = await where(k.page);
  checks.keys = { moved: Math.hypot(to[0] - from[0], to[1] - from[1]) };
  if (checks.keys.moved < 0.5) problems.push(`keyboard: holding W moved the hero ${checks.keys.moved.toFixed(2)} m`);
  let before = await used(k.page);
  for (const key of ["KeyU", "KeyJ"]) {
    await k.page.keyboard.press(key);
    await k.page.waitForTimeout(700);
  }
  checks.keys.strikes = (await used(k.page)) - before;
  if (checks.keys.strikes < 2) problems.push(`keyboard: U and J gave ${checks.keys.strikes} strikes, want 2`);
  await k.ctx.close();
  // Xbox pad
  const g = await open.call(null, "?seed=6&noscenes", FAKE_PAD);
  await g.page.waitForTimeout(500);
  await g.page.evaluate(() => window.__pad.set(0, true));
  await g.page.waitForTimeout(120);
  await g.page.evaluate(() => window.__pad.set(0, false));
  if (!(await until(g.page, () => window.__gf.sim.state === "fight", null, 15000))) problems.push("pad: Ⓐ on the title did not start the fight");
  await calm(g.page);
  from = await where(g.page);
  await g.page.evaluate(() => window.__pad.stick(0, -1));
  await g.page.waitForTimeout(600);
  await g.page.evaluate(() => window.__pad.stick(0, 0));
  to = await where(g.page);
  checks.pad = { moved: Math.hypot(to[0] - from[0], to[1] - from[1]) };
  if (checks.pad.moved < 0.5) problems.push(`pad: the left stick moved the hero ${checks.pad.moved.toFixed(2)} m`);
  before = await used(g.page);
  for (const b of [2, 0]) { // X light punch, A light kick
    await g.page.evaluate((i) => window.__pad.set(i, true), b);
    await g.page.waitForTimeout(100);
    await g.page.evaluate((i) => window.__pad.set(i, false), b);
    await g.page.waitForTimeout(700);
  }
  checks.pad.strikes = (await used(g.page)) - before;
  if (checks.pad.strikes < 2) problems.push(`pad: X and A gave ${checks.pad.strikes} strikes, want 2`);
  // knocked down: a button gets one up within a second and a half
  await g.page.evaluate(() => { const s = window.__gf.sim; s.setState(s.player, "knockdown", "knockdown"); });
  const t0 = await g.page.evaluate(() => window.__gf.sim.frame);
  for (let i = 0; i < 8; i++) {
    await g.page.evaluate(() => window.__pad.set(1, true));
    await g.page.waitForTimeout(60);
    await g.page.evaluate(() => window.__pad.set(1, false));
    await g.page.waitForTimeout(60);
  }
  await until(g.page, () => ["idle", "walk", "block", "crouch"].includes(window.__gf.sim.player.state), null, 5000);
  checks.pad.up_after = Math.round(((await g.page.evaluate(() => window.__gf.sim.frame)) - t0) / 6) / 10;
  if (checks.pad.up_after > 1.5) problems.push(`pad: knocked down and pressing B, the hero stood up after ${checks.pad.up_after} s (want under 1.5)`);
  // the boon cards by pad
  await toFight(g.page, until);
  await g.page.evaluate(() => {
    const s = window.__gf.sim;
    for (const f of s.fighters) if (f.team === "enemy") s.hit(s.player, f, { damage: 9999, tier: "crit_finisher", on_hit: "knockdown" }, [f.x, f.y, 1.2], 0);
  });
  if (await until(g.page, () => !document.querySelector("[data-boons]").hidden, null, 15000)) {
    await g.page.waitForTimeout(400);
    for (const b of [15, 0]) {
      await g.page.evaluate((i) => window.__pad.set(i, true), b);
      await g.page.waitForTimeout(100);
      await g.page.evaluate((i) => window.__pad.set(i, false), b);
      await g.page.waitForTimeout(150);
    }
    if (!(await until(g.page, () => window.__gf.sim.wave === 1, null, 5000))) problems.push("pad: ▶ then Ⓐ on the boon cards did not start trial 2");
  } else problems.push("pad: no boon cards after trial 1");
  await shot(g.page, "11_pad");
  await g.ctx.close();
}

async function browser() {
  const { chromium } = await import("playwright");
  const server = await serve(join(project, "dist"));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const chrome = await chromium.launch({ args: CHROME });
  const open = async (query, init = null) => {
    const ctx = await chrome.newContext({ viewport: { width: 1440, height: 810 } });
    if (init) await ctx.addInitScript(init);
    const page = await ctx.newPage();
    page.on("console", (m) => m.type() === "error" && problems.push(`console ${query}: ${m.text().slice(0, 300)}`));
    page.on("pageerror", (e) => problems.push(`pageerror ${query}: ${String(e).slice(0, 300)}`));
    page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${new URL(r.url()).pathname}`));
    await page.goto(url + query, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__gf?.ready || window.__gf?.errors?.length, null, { timeout: 120000 })
      .catch(() => problems.push(`timeout loading ${query || "the title"}`));
    return { ctx, page };
  };
  const shot = (page, name) => page.screenshot({ path: join(shots, `${name}.png`) });
  const until = (page, fn, arg, ms = 60000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 }).then(() => true).catch(() => false);
  try {
    const a = await open("");
    await a.page.waitForTimeout(1500);
    await shot(a.page, "01_title");
    checks.title = await a.page.evaluate(() => ({ errors: window.__gf.errors.length, title: !!document.querySelector(".bw-screen.title:not([hidden])") }));
    if (!checks.title.title) problems.push("no title screen");
    await a.page.keyboard.press("Enter");
    await a.page.waitForTimeout(2600);
    await shot(a.page, "02_round_banner");
    await a.ctx.close();

    const b = await open("?bot=1&seed=2");
    const built = await b.page.evaluate(() => window.__gf.view.renderer.info.programs.length);
    await until(b.page, () => window.__gf.sim.state === "fight");
    await until(b.page, () => (window.__gf.events.hit ?? 0) >= 3, null, 45000);
    await b.page.waitForTimeout(400);
    await shot(b.page, "03_fight");
    const fight = await b.page.evaluate(() => {
      const g = window.__gf;
      return { draws: g.draws, frames: g.frames, hits: g.events.hit ?? 0, juice: g.juice.slice(-20), fighters: g.sim.fighters.length };
    });
    checks.fight = { draws: fight.draws, hits: fight.hits };
    if (fight.draws > DRAWS) problems.push(`${fight.draws} draw calls in the fight (budget ${DRAWS})`);
    for (const j of fight.juice) if (j.stop < j.want || j.flash <= 0) problems.push(`in Chrome a ${j.tier} blow had hitstop ${j.stop}, want ${j.want}`);
    // a super: give the hero three bars and wait for one, then take the picture in its freeze
    await b.page.evaluate(() => (window.__gf.sim.player.meter = 300));
    const sup = await until(b.page, () => (window.__gf.events.super ?? 0) > 0, null, 90000);
    if (sup) {
      await b.page.waitForTimeout(120);
      await shot(b.page, "04_super");
      await until(b.page, () => window.__gf.sim.freeze === 0, null, 5000);
      await b.page.waitForTimeout(450);
      await shot(b.page, "05_super_blows");
    } else problems.push("no super in Chrome within a minute and a half with three bars");
    // a shader built mid-fight costs nothing here and seconds on Windows (ANGLE turns it into Direct3D): none may be
    checks.fight.new_shaders = (await b.page.evaluate(() => window.__gf.view.renderer.info.programs.length)) - built;
    if (checks.fight.new_shaders > 0) problems.push(`${checks.fight.new_shaders} shaders were built during the fight, after the warm-up: stand what makes them up in view.warm (vfx.stand)`);
    await b.ctx.close();

    await fastScreen(open, until, shot);

    const bossAt = fightsOf(game).findIndex((w) => w.boss);
    const c = await open(`?bot=1&seed=3&wave=${bossAt + 1}`);
    await until(c.page, () => window.__gf.sim.fighters.some((f) => f.def.boss) && window.__gf.sim.state === "intro", null, 30000);
    await c.page.waitForTimeout(700);
    await shot(c.page, "06_boss_vs");
    await until(c.page, () => (window.__gf.events.hit ?? 0) >= 6, null, 60000);
    await shot(c.page, "07_boss_fight");
    checks.boss = await c.page.evaluate(() => ({ draws: window.__gf.draws, boss: window.__gf.sim.fighters.find((f) => f.def.boss)?.name }));
    if (!checks.boss.boss) problems.push(`fight ${bossAt + 1} has no boss`);
    if (checks.boss.draws > DRAWS) problems.push(`${checks.boss.draws} draw calls in the boss fight (budget ${DRAWS})`);
    await c.ctx.close();

    // a person's run: finish trial 1 by hand and see the boon cards
    const d = await open("?skip=1&seed=4&noscenes");
    await until(d.page, () => window.__gf.sim.state === "fight");
    await toFight(d.page, until);
    await d.page.evaluate(() => {
      const s = window.__gf.sim;
      for (const f of s.fighters) if (f.team === "enemy") s.hit(s.player, f, { damage: 9999, tier: "crit_finisher", on_hit: "knockdown" }, [f.x, f.y, 1.2], 0);
    });
    const cards = await until(d.page, () => !document.querySelector("[data-boons]").hidden, null, 15000);
    if (!cards) problems.push("no boon cards after trial 1");
    await d.page.waitForTimeout(300);
    await shot(d.page, "08_boons");
    await d.page.keyboard.press("Digit2");
    const next = await until(d.page, () => window.__gf.sim.wave === 1, null, 5000);
    if (!next) problems.push("choosing a boon did not start trial 2");
    await d.page.keyboard.press("KeyM");
    await d.page.waitForTimeout(300);
    await shot(d.page, "09_movelist");
    checks.errors = await d.page.evaluate(() => window.__gf.errors);
    for (const e of checks.errors) problems.push(`gf error: ${e}`);
    await d.ctx.close();

    // a chapter's opening scene: Enter on the title starts it, its letterbox shows, Tab skips it into the walk
    if (game.level?.scenes?.start) {
      const e = await open("?seed=7");
      await e.page.waitForTimeout(500);
      await e.page.keyboard.press("Enter");
      const on = await until(e.page, () => window.__gf.sim.state === "scene" && !!document.querySelector(".bw-scene"), null, 15000);
      if (!on) problems.push("the chapter's opening scene did not show after Enter on the title");
      await e.page.waitForTimeout(600);
      await shot(e.page, "10_scene");
      await e.page.keyboard.press("Tab");
      if (on && !(await until(e.page, () => window.__gf.sim.state === "fight", null, 5000))) problems.push("Tab did not skip the opening scene");
      await e.ctx.close();
    }

    // more than one hero: → on the title picks the next, Enter starts the fight with that one playing
    if (heroes.length > 1) {
      const h = await open("?noscenes&seed=4");
      await h.page.waitForTimeout(500);
      await h.page.keyboard.press("ArrowRight");
      const second = heroes[1];
      const picked = await until(h.page, (k) => document.getElementById("hud").dataset.hero === k, second, 3000);
      if (!picked) problems.push(`→ on the title did not pick the next hero (${second})`);
      await shot(h.page, "11_choose_hero");
      await h.page.keyboard.press("Enter");
      const plays = await until(h.page, (k) => window.__gf.sim.state === "fight" && window.__gf.sim.player.key === k, second, 15000);
      if (!plays) problems.push(`choosing ${second} on the title did not start the fight with ${second}`);
      checks.choose_hero = { second, picked, plays };
      await h.page.waitForTimeout(1500);
      await shot(h.page, "11_second_hero");
      await h.ctx.close();
    }

    await hands(open, until, shot);

    const r = await open("?bot=1&seed=5&reduced=1");
    await until(r.page, () => (window.__gf.events.hit ?? 0) >= 2, null, 45000);
    await shot(r.page, "10_reduced_motion");
    await r.ctx.close();
  } finally {
    await chrome.close();
    server.close();
  }
}

try {
  const each = {};
  for (const key of heroes) {
    useHero(key);
    const before = problems.length;
    headless();
    if (heroes.length > 1) {
      problems.splice(before, Infinity, ...problems.slice(before).map((p) => `${hero.name}: ${p}`));
      each[key] = { inputs: checks.inputs, combos: checks.combos, bot: checks.bot, wins: checks.wins };
    }
  }
  if (heroes.length > 1) checks.heroes = each;
  useHero(base.player);
  if (!process.argv.includes("quick")) await browser();
} catch (e) {
  problems.push(`check crashed: ${e.stack ?? e}`);
}
console.log(JSON.stringify({ ok: problems.length === 0, problems, checks, shots }));
