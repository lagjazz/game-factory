// Gate for a tower defence game: node check.mjs PROJECT SHOTS_DIR -> JSON on the last line.
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CHROME, serve } from "../core/serve.mjs";

const [project, shots] = process.argv.slice(2, 4).map((p) => resolve(p));
const quick = process.argv[4] === "quick";
const load = (p) => import(pathToFileURL(join(project, "src/td", p)).href);
mkdirSync(shots, { recursive: true });
const problems = [];
const notes = [];
const whole = JSON.parse(readFileSync(join(project, "public/assets/game.json"), "utf8"));
const { levelCount, levelOf } = await load("levels.js");
const game = levelOf(whole, 1);

// ---- 1. is it fair? ---- (each level on its own; problems of a later level say which)
async function playHeadless(game, tag = "") {
  const problems = [];
  const notes = [];
  const { Td } = await load("sim.js");
  const { makeBot } = await load("bots.js");
  const play = (name, seed, only) => {
    const s = new Td(game, seed);
    const bot = makeBot(name, seed, only);
    const left = []; // lives at the end of each wave
    const reach = []; // how far along its road the furthest enemy of each wave got, 0..1
    for (let k = 0; !s.result && s.time < 2400; k++) {
      bot(s);
      s.step();
      const w = Math.max(0, s.wave);
      left[w] = s.lives;
      if (k % 15 === 0) for (const e of s.enemies) reach[w] = Math.max(reach[w] ?? 0, Math.min(1, e.d / e.route.length));
    }
    Object.assign(s, { left, reach });
    return s;
  };
  const brief = (s) => ({ result: s.result ?? "never ended", wave: s.wave + 1, lives: s.lives, lives_after_each_wave: s.left.join(" "), reach_each_wave: Array.from(s.reach, (r) => `${Math.round((r ?? 0) * 100)}%`).join(" "), seconds: Math.round(s.time), damage: Object.fromEntries(Object.entries(s.stats.damage).map(([k, v]) => [k, Math.round(v)])) });
  const smart = [1, 2, 3].map((seed) => play("smart", seed)).map(brief);
  const novice = [1, 2, 3].map((seed) => play("novice", seed)).map(brief);
  const one = Object.fromEntries(Object.keys(game.towers).map((k) => [k, brief(play("smart", 1, k))]));
  const wins = smart.filter((r) => r.result === "win").length;
  if (wins < 2) problems.push(`too hard: the good player won ${wins} of 3 and reached wave ${smart.map((r) => r.wave).join(", ")}. Raise money or bounty, or lower count/hp of that wave`);
  for (const [k, r] of Object.entries(one)) if (r.result === "win") problems.push(`towers.${k} alone wins the game: lower its damage or rate, raise its cost, or add enemies it cannot hurt`);
  const all = smart.reduce((n, r) => n + Object.values(r.damage).reduce((a, b) => a + b, 0), 0) || 1;
  for (const k of Object.keys(game.towers)) {
    const share = smart.reduce((n, r) => n + r.damage[k], 0) / all;
    if (share < 0.02) problems.push(`towers.${k} is never worth buying (${(share * 100).toFixed(1)}% of all damage): lower its cost or raise its damage, or add enemies only it can stop`);
  }
  if (novice.every((r) => r.wave < 3)) problems.push("the first waves are too hard for a beginner: none reached wave 3");
  // lives alone hide it when every enemy dies at the start of the road: that is boring, not tense
  const reached = (w) => Math.min(...smart.map((r) => Number(r.reach_each_wave.split(" ")[w]?.replace("%", "") ?? 100)));
  const early = game.waves.slice(1, -1).map((_, i) => i + 1).filter((w) => reached(w) < 45);
  if (early.length) notes.push(`too easy early: in wave ${early.map((w) => w + 1).join(", ")} no enemy gets even halfway (reach_each_wave); raise their hp: gf td-waves PROJECT --waves N --hp 1.5`);
  if (novice.every((r) => r.result === "win")) notes.push("too easy: building at random wins");
  else if (smart.every((r) => r.lives === game.lives)) notes.push("easy: a good player loses no life; strengthen the last waves if it should be tense");
  outer.problems.push(...problems.map((p) => tag + p));
  outer.notes.push(...notes.map((p) => tag + p));
  return { smart, novice, one };
}
const outer = { problems, notes };

// ---- 2. does it run in a real browser? ----
async function playInBrowser(site, games) {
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
  const fps = async (page, ms) => {
    const f0 = await page.evaluate(() => [__gf.frames, performance.now()]);
    await page.waitForTimeout(ms);
    const f1 = await page.evaluate(() => [__gf.frames, performance.now()]);
    return Math.round(((f1[0] - f0[0]) * 1000) / (f1[1] - f0[1]));
  };
  const spot = (page) => page.evaluate(([x, y]) => { const p = __gf.view.toScreen(x, y); return [p.x, p.y]; }, site);
  const desktop = { viewport: { width: 1600, height: 900 } };
  try {
    // a person's hands: start, choose a gun, build it, choose it, upgrade it, sell it
    const a = await open(desktop, "");
    await a.waitForTimeout(700);
    await shot(a, "title");
    await a.keyboard.press("Enter");
    await a.waitForTimeout(300);
    await a.keyboard.press("Digit1");
    const [px, py] = await spot(a);
    await a.mouse.move(px, py);
    await a.waitForTimeout(300);
    await shot(a, "placing");
    await a.mouse.click(px, py);
    await a.waitForTimeout(300);
    if ((await a.evaluate(() => __gf.sim.towers.length)) !== 1) problems.push(`pressing 1 and clicking cell ${site} built nothing`);
    await a.mouse.click(px, py);
    await a.waitForTimeout(250);
    if (!(await a.locator(".panel").isVisible())) problems.push("clicking a tower does not open its panel");
    else {
      await a.evaluate(() => (__gf.sim.money += 5000));
      await a.waitForTimeout(150);
      await shot(a, "panel");
      await a.locator('[data-do="upgrade"]').click();
      await a.waitForTimeout(150);
      if ((await a.evaluate(() => __gf.sim.towers[0].level)) !== 1 && Object.values(game.towers)[0].upgrades) problems.push("the upgrade button does nothing");
      await a.locator('[data-do="sell"]').click();
      await a.waitForTimeout(150);
      if (await a.evaluate(() => __gf.sim.towers.length)) problems.push("the sell button does nothing");
    }
    await a.keyboard.press("Space");
    await a.waitForTimeout(400);
    if ((await a.evaluate(() => __gf.sim.wave)) !== 0) problems.push("the space bar did not start the first wave");
    await errors(a);
    await a.close();

    // a whole war, fast: long wars of many enemies run faster, so the check still ends in minutes
    const longest = Math.max(...games.smart.map((r) => r.seconds));
    const speed = Math.min(8, Math.max(3, Math.ceil(longest / 300)));
    const allowed = Math.max(240000, (longest / speed) * 1000 * 2); // the browser may run at half speed under load
    const b = await open(desktop, `?bot=1&speed=${speed}`);
    const last = game.waves.length - 1;
    for (const [name, wave, wait] of [["early", Math.min(1, last), 5000], ["middle", Math.floor(last / 2), 4000], ["late", last, 5000]]) {
      await b.waitForFunction((w) => __gf.sim.wave >= w || __gf.results.length, wave, { timeout: allowed });
      await b.waitForTimeout(wait);
      await shot(b, name);
    }
    out.fps = await fps(b, 4000);
    await shot(b, "end");
    out.events = await b.evaluate(() => __gf.events);
    await errors(b);
    await b.close();

    const c = await open(desktop, "?bot=1&stress=400");
    await c.waitForTimeout(3000);
    out.fps_400_enemies = await fps(c, 4000);
    out.draws = await c.evaluate(() => __gf.view.renderer.info.render.calls);
    out.triangles = await c.evaluate(() => __gf.view.renderer.info.render.triangles);
    await shot(c, "stress");
    if (out.fps_400_enemies < 45) problems.push(`${out.fps_400_enemies} fps with 400 enemies; needs 45`);
    await errors(c);
    await c.close();

    for (let n = 2; n <= levelCount(whole); n++) {
      const l = await open(desktop, `?bot=1&speed=3&level=${n}`);
      if ((await l.evaluate(() => __gf.level)) !== n) problems.push(`?level=${n} did not open level ${n}`);
      await l.waitForFunction(() => __gf.sim.wave >= 1 || __gf.results.length, null, { timeout: 240000 }).catch(() => problems.push(`level ${n}: the bots never reached wave 2`));
      await l.waitForTimeout(4000);
      await shot(l, `level_${n}`);
      out[`fps_level_${n}`] = await fps(l, 4000);
      if (out[`fps_level_${n}`] < 45) problems.push(`level ${n}: ${out[`fps_level_${n}`]} fps; needs 45`);
      await errors(l);
      await l.close();
    }

    for (const [name, viewport] of [["phone", { width: 844, height: 390 }], ["phone_upright", { width: 390, height: 844 }]]) {
      const m = await open({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, "");
      await m.touchscreen.tap(viewport.width / 2, viewport.height / 2);
      await m.waitForTimeout(500);
      await m.locator("[data-build]").first().tap();
      const [x, y] = await spot(m);
      await m.touchscreen.tap(x, y);
      await m.waitForTimeout(250);
      await shot(m, name);
      await m.touchscreen.tap(x, y);
      await m.waitForTimeout(250);
      if ((await m.evaluate(() => __gf.sim.towers.length)) !== 1) problems.push(`${name}: two taps on cell ${site} built nothing`);
      await errors(m);
      await m.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  return out;
}

// a free cell in the middle of the field, where no button covers it
async function freeCell() {
  const { Td } = await load("sim.js");
  const s = new Td(game);
  const [x0, y0, x1, y1] = game.map.size;
  const mid = [(x0 + x1) / 2, (y0 + y1) / 2];
  let best = [Infinity, null];
  for (let x = x0; x < x1; x += game.map.cell)
    for (let y = y0; y < y1; y += game.map.cell) {
      const c = s.cellAt(x, y);
      const far = Math.hypot(c[0] - mid[0], c[1] - mid[1]);
      if (!s.whyNot(...c) && far < best[0]) best = [far, c];
    }
  return best[1];
}

const games = await playHeadless(game);
const later = [];
for (let n = 2; n <= levelCount(whole); n++) {
  const g = levelOf(whole, n);
  later.push({ level: n, title: g.title, ...(await playHeadless(g, `level ${n} (${g.title}): `)) });
}
const browser = quick ? "not tested: run without --quick before you call it done" : await playInBrowser(await freeCell(), games);
console.log(JSON.stringify({ games, later_levels: later, browser, shots, notes, problems: [...new Set(problems)], ok: problems.length === 0 }));
