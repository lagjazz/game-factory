// Gate for one built game: node check.mjs PROJECT SHOTS_DIR -> JSON on the last line. Checks: 1. the bot can win,
// 2. it runs in Chrome and on a phone, 3. (3D) the fighters' feet do not skate (three/feet.mjs).
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CHROME, serve } from "./core/serve.mjs";

const [project, shots] = process.argv.slice(2).map((p) => resolve(p));
const load = (p) => import(pathToFileURL(join(project, p)).href);
const readJson = (p) => JSON.parse(readFileSync(join(project, p), "utf8"));
mkdirSync(shots, { recursive: true });
const problems = [];

// ---- 1. can it be won? (no pictures, five seeds) ----
async function playHeadless() {
  const { Sim, STEP } = await load("src/core/sim.js");
  const { bot } = await load("src/core/ai.js");
  const { FlatWorld, SideWorld } = await load("src/core/world.js");
  const game = readJson("public/assets/game.json");
  const chars = {};
  for (const f of Object.values(game.fighters)) chars[f.char] ??= readJson(`public/assets/chars/${f.char}.json`);
  const env = game.kind === "2d" ? null : readJson("public/assets/env/env.json");
  if (env) game.level = { ...game.level, boxes: [...env.boxes, ...(game.level.boxes ?? [])], circles: [...env.circles, ...(game.level.circles ?? [])] };
  const runs = [];
  for (let seed = 1; seed <= 5; seed++) {
    const sim = new Sim(game, chars, game.kind === "2d" ? new SideWorld(game.level) : new FlatWorld(game.level), seed);
    while (!sim.result && sim.time < 300) sim.step(bot(sim));
    runs.push({ seed, result: sim.result ?? "stuck", seconds: Math.round(sim.time), hp: sim.player.hp, kills: sim.stats.kills, of: sim.total, hurt: sim.stats.hurt, attackers: sim.stats.enemyAttackers.size, at: [sim.player.x, sim.player.y].map((v) => Math.round(v)) });
  }
  const stuck = runs.find((r) => r.result === "stuck");
  if (stuck) problems.push(`the bot got stuck near ${stuck.at} with ${stuck.of - stuck.kills} enemies left: check what blocks the way there`);
  if (!runs.some((r) => r.result === "win")) problems.push("the bot lost every game: raise the player's hp or damage, or remove enemies");
  if (!runs.some((r) => r.attackers)) problems.push("no enemy ever attacked: raise aggro, or put them where the player goes");
  else if (!runs.some((r) => r.hurt)) problems.push("the player was never hit: enemies are harmless, raise their speed or number");
  return runs;
}

// ---- 2. does it run in a real browser? ----
async function playInBrowser(seed) {
  const { chromium } = await import("playwright");
  const server = await serve(join(project, "dist"));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ args: CHROME });
  const out = {};
  const open = async (opts, query) => {
    const page = await (await browser.newContext(opts)).newPage();
    page.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text().slice(0, 300)}`));
    page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${new URL(r.url()).pathname}`));
    await page.goto(url + query);
    await page.waitForFunction(() => window.__gf?.ready || window.__gf?.errors.length, null, { timeout: 90000 }).catch(() => problems.push("the game never finished loading"));
    return page;
  };
  const errors = async (page) => problems.push(...(await page.evaluate(() => window.__gf.errors)).map((e) => `error: ${e.slice(0, 300)}`));
  const shot = (page, name) => page.screenshot({ path: join(shots, `${name}.png`) });
  try {
    // the title, then a person's hands
    const a = await open({ viewport: { width: 1600, height: 900 } }, "");
    await a.waitForTimeout(800);
    await shot(a, "title");
    const before = await a.evaluate(() => [__gf.sim.player.x, __gf.sim.player.y]);
    await a.keyboard.press("Enter");
    await a.waitForTimeout(400);
    await a.keyboard.down("KeyD");
    await a.waitForTimeout(900);
    await a.keyboard.up("KeyD");
    for (let i = 0; i < 4; i++) {
      await a.keyboard.press("KeyJ");
      await a.waitForTimeout(160);
    }
    await a.waitForTimeout(300);
    const after = await a.evaluate(() => ({ x: __gf.sim.player.x, y: __gf.sim.player.y, swings: __gf.events.swing ?? 0 }));
    out.hands = { moved_m: +Math.hypot(after.x - before[0], after.y - before[1]).toFixed(2), swings: after.swings };
    if (out.hands.moved_m < 0.5) problems.push("holding D did not move the player: is level.start against a wall?");
    if (!after.swings) problems.push("pressing J did not attack");
    await errors(a);
    await a.close();

    // the bot fights; photograph the hits
    const b = await open({ viewport: { width: 1600, height: 900 } }, `?bot=1&seed=${seed}`);
    await b.waitForTimeout(2500);
    const f0 = await b.evaluate(() => [__gf.frames, performance.now()]);
    let taken = 0;
    let seen = 0;
    const end = Date.now() + 45000;
    while (Date.now() < end && taken < 5) {
      const s = await b.evaluate(() => ({ hit: __gf.events.hit ?? 0, over: __gf.results.length }));
      if (s.hit > seen) {
        seen = s.hit;
        await shot(b, `fight_${++taken}`);
        await b.waitForTimeout(1500);
      } else await b.waitForTimeout(15);
      if (s.over) break;
    }
    const f1 = await b.evaluate(() => [__gf.frames, performance.now()]);
    out.fps = Math.round(((f1[0] - f0[0]) * 1000) / (f1[1] - f0[1]));
    out.fight = await b.evaluate(() => __gf.events);
    out.triangles = await b.evaluate(() => __gf.view.renderer?.info.render.triangles ?? 0);
    out.draws = await b.evaluate(() => __gf.view.renderer?.info.render.calls ?? 0);
    if (!taken) problems.push("no hit in 45 s of play");
    if (out.fps < 45) problems.push(`${out.fps} fps in Chrome on this machine; needs 45. Use fewer models or lower counts`);
    await errors(b);
    await b.close();

    const m = await open({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, "");
    await m.touchscreen.tap(420, 200);
    await m.waitForTimeout(700);
    if (!(await m.locator(".stick").isVisible())) problems.push("no touch controls on a phone");
    await m.locator('[data-a="attack"]').tap();
    await m.waitForTimeout(250);
    if (!(await m.evaluate(() => __gf.events.swing))) problems.push("the touch attack button does nothing");
    await shot(m, "phone");
    await errors(m);
  } finally {
    await browser.close();
    server.close();
  }
  return out;
}

// ---- 3. do the fighters' feet stay put? (3D only: core/anim through three/fighters.js) ----
const SKATE = 25; // cm/s a standing foot may drift on average
async function checkFeet() {
  if (readJson("public/assets/game.json").kind !== "3d") return undefined;
  const { footSlide } = await load("src/three/feet.mjs");
  const feet = await footSlide(project);
  for (const [kind, { slide }] of Object.entries(feet)) {
    if (slide === null) problems.push(`${kind} runs but its feet were never seen standing: its character needs Mixamo-named legs and a "run" clip that steps`);
    else if (slide > SKATE) problems.push(`${kind}'s feet skate (${slide} cm/s while standing; needs ${SKATE} at most): check its run clip with gf web-char`);
  }
  return feet;
}

const games = await playHeadless();
const feet = await checkFeet();
const browser = await playInBrowser(games.find((g) => g.result === "win")?.seed ?? 1);
console.log(JSON.stringify({ games, browser, feet, shots, problems: [...new Set(problems)], ok: problems.length === 0 }));
