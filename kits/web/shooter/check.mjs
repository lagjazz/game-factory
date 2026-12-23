// Gate for a squad shooter: node check.mjs PROJECT SHOTS_DIR [quick] -> JSON on the last line.
// 1. the computer plays it many times (fair? where does one die?)  2. real Chrome: hands, pictures, speed.
// 3. the soldiers' feet do not skate (feet.mjs).  4. their guns point down the line the laser and bullets take (aim.mjs).
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CHROME, serve } from "../core/serve.mjs";
import { HZ, fastFrames, judgeBodies, watchBodies } from "../core/fastscreen.mjs";

const [project, shots] = process.argv.slice(2, 4).map((p) => resolve(p));
const quick = process.argv[4] === "quick";
const load = (p) => import(pathToFileURL(join(project, "src/shooter", p)).href);
mkdirSync(shots, { recursive: true });
const problems = [];
const notes = [];
const whole = JSON.parse(readFileSync(join(project, "public/assets/game.json"), "utf8"));
const { levelCount, levelOf } = await import(pathToFileURL(join(project, "src/td/levels.js")).href);
const COUNT = levelCount(whole);
// GF_LEVELS=10,11,12 checks only those levels (and leaves the operation out): a long campaign is gated in parts
const ONLY = process.env.GF_LEVELS ? new Set(process.env.GF_LEVELS.split(",").map(Number)) : null;
let game = levelOf(whole, 1); // the level being checked now
let level = 1;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
// seconds a computer game may last: botgame.mjs (a long route has many fights)
let FUSE = 2.5; // seconds a grenade burns, read from sim.js

async function playHeadless() {
  const { FUSE: fuse } = await load("sim.js");
  FUSE = fuse;
  const { playGames } = await load("botgame.mjs");
  // the good and the beginner computer player, every seed, side by side in worker threads (same results as in turn)
  const all = await playGames(game, [...SEEDS.map((seed) => [0.6, seed]), ...SEEDS.map((seed) => [0.4, seed])]);
  const good = all.slice(0, SEEDS.length);
  const novice = all.slice(SEEDS.length);
  const wins = good.filter((r) => r.result === "win").length;
  const dead = good.reduce((n, r) => n + r.foes, 0);
  const blown = good.reduce((n, r) => n + r.own_blast, 0);
  if (blown > dead * 0.05) problems.push(`the enemy hurts itself: ${blown} of ${dead} enemies were hit by their own side's grenades. A soldier throws from inside a room, or into a wall right in front of him: see safeThrow in ai.js`);
  const stuck = good.filter((r) => r.result === "never ended");
  if (stuck.length) problems.push(`the computer player never finished ${stuck.length} of ${SEEDS.length} games, stuck before ${stuck.map((r) => `${r.stopped_at} at ${r.at}`).join("; ")}: an enemy cannot be reached or seen. Move it or the cover around it`);
  const need = game.min_wins ?? 3; // a hard game asks less of the computer player, who is weaker than a person
  if (wins < need) {
    const lost = {};
    for (const r of good) if (r.result !== "win") lost[r.stopped_at] = (lost[r.stopped_at] ?? 0) + 1;
    problems.push(`too hard: the good computer player won ${wins} of ${SEEDS.length} (min_wins ${need}); it died most in ${Object.entries(lost).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (${n})`).join(", ")}. Give that fight fewer or weaker enemies, more cover for the player, or a supply crate before it`);
  }
  if (novice.every((r) => r.result === "win") && good.every((r) => r.lowest_hp > game.units[game.player.unit ?? "player"].hp * 0.5)) notes.push("too easy: even the beginner wins every game and the good player never drops below half health");
  if (need >= 3 && novice.every((r) => !Object.keys(r.cleared).length)) problems.push(`the first fight (${game.fights[0].name}) is too hard for a beginner: none of ${SEEDS.length} cleared it`);
  const per = {};
  for (const f of game.fights) {
    const times = good.map((r) => r.cleared[f.name]).filter((t) => t !== undefined);
    per[f.name] = { cleared: `${times.length} of ${SEEDS.length}`, cleared_by_second: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null };
  }
  return { wins: `${wins} of ${SEEDS.length}`, hurt_by_own_grenades: `${blown} of ${dead}`, novice_wins: `${novice.filter((r) => r.result === "win").length} of ${SEEDS.length}`, fights: per, good, novice };
}

async function playInBrowser(longest) {
  const { chromium } = await import("playwright");
  const server = await serve(join(project, "dist"));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ args: CHROME });
  const out = {};
  const desktop = { viewport: { width: 1600, height: 900 } };
  const open = async (query, init = null) => {
    const ctx = await browser.newContext(desktop);
    if (init) await ctx.addInitScript(init);
    const page = await ctx.newPage();
    page.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text().slice(0, 300)}`));
    page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${new URL(r.url()).pathname}`));
    const q = new URLSearchParams(query);
    if (COUNT > 1) q.set("level", String(level));
    await page.goto(`${url}?${q}`);
    await page.waitForFunction(() => window.__gf?.ready || window.__gf?.errors.length, null, { timeout: 120000 }).catch(() => problems.push("the game never finished loading"));
    return page;
  };
  const errors = async (page) => problems.push(...(await page.evaluate(() => window.__gf.errors)).map((e) => `error: ${e.slice(0, 300)}`));
  const shot = (page, name) => page.screenshot({ path: join(shots, COUNT > 1 ? `level${level}_${name}.png` : `${name}.png`) });
  const fps = async (page, ms) => {
    const f0 = await page.evaluate(() => [__gf.frames, performance.now()]);
    await page.waitForTimeout(ms);
    const f1 = await page.evaluate(() => [__gf.frames, performance.now()]);
    return Math.round(((f1[0] - f0[0]) * 1000) / (f1[1] - f0[1]));
  };
  const screenOf = (page, x, y) => page.evaluate(([a, b]) => { const p = __gf.view.toScreen(a, b, 1); return [p.x, p.y]; }, [x, y]);
  try {
    // a person's hands: start, walk, aim, shoot, throw a grenade, send the squad
    const a = await open(game.scenes ? "?nofilm=1" : "");
    await a.waitForTimeout(800);
    await shot(a, "title");
    await a.keyboard.press("Enter");
    await a.waitForTimeout(500);
    const p0 = await a.evaluate(() => [__gf.sim.player.x, __gf.sim.player.y]);
    await a.keyboard.down("KeyD");
    await a.waitForTimeout(700);
    await a.keyboard.up("KeyD");
    const p1 = await a.evaluate(() => [__gf.sim.player.x, __gf.sim.player.y]);
    if (p1[0] - p0[0] < 1) problems.push("holding D did not walk the player to the right");
    await a.keyboard.press("KeyC");
    await a.waitForTimeout(100);
    if (!(await a.evaluate(() => __gf.sim.player.crouching))) problems.push("C did not make the player crouch");
    // creep up on the first fight: the sight fans of those who have not seen us yet
    await a.keyboard.down("KeyD");
    await a.waitForTimeout(4000);
    await a.keyboard.up("KeyD");
    await shot(a, "sneak");
    await a.keyboard.press("KeyC");
    const p2 = await a.evaluate(() => [__gf.sim.player.x, __gf.sim.player.y]);
    const [tx, ty] = await screenOf(a, p2[0] + 9, p2[1] + 2);
    await a.mouse.move(tx, ty);
    await a.mouse.down();
    await a.waitForTimeout(500);
    await shot(a, "firing");
    await a.mouse.up();
    if (!(await a.evaluate(() => __gf.sim.stats.shots))) problems.push("holding the left button fired nothing");
    // the first grenade must not freeze the game (a shader or texture made only when first needed)
    await a.evaluate(() => {
      window.__programs = __gf.view.renderer.info.programs.length;
      window.__worst = 0;
      let t = performance.now();
      const tick = () => {
        const n = performance.now();
        window.__worst = Math.max(window.__worst, n - t);
        t = n;
        if (!window.__stopWorst) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await a.mouse.down({ button: "right" });
    await a.waitForTimeout(400);
    await shot(a, "grenade_aim");
    await a.mouse.up({ button: "right" });
    await a.waitForTimeout(200);
    if (!(await a.evaluate(() => __gf.sim.stats.grenades))) problems.push("holding and letting go of the right button threw no grenade");
    await a.waitForTimeout(FUSE * 1000 + 600); // until it has burst
    out.grenadeFrameMs = Math.round(await a.evaluate(() => ((window.__stopWorst = true), window.__worst)));
    // a shader built mid-game costs little here but can stop a Windows browser for a second: none may be new
    out.grenadeNewShaders = await a.evaluate(() => __gf.view.renderer.info.programs.length - window.__programs);
    if (out.grenadeFrameMs > 250) problems.push(`the first grenade froze the game for ${out.grenadeFrameMs} ms (most frames take 17)`);
    if (out.grenadeNewShaders > 0) problems.push(`the first grenade built ${out.grenadeNewShaders} new shaders while playing: warm them up at load (view.warm)`);
    await a.keyboard.press("KeyF");
    await a.waitForTimeout(200);
    if (!(await a.evaluate(() => __gf.sim.order))) problems.push("F did not send the squad where the mouse points");
    await errors(a);
    await a.close();

    // the scene before the level: it plays, and a key ends it
    if (game.scenes?.some((s) => s.when === "start")) {
      const s = await open("");
      await s.waitForTimeout(700);
      await s.keyboard.press("Enter");
      const on = await s.waitForFunction(() => __gf.film?.playing, null, { timeout: 5000 }).then(() => true).catch(() => false);
      if (!on) problems.push("the opening scene did not play");
      await s.waitForTimeout(1600);
      await shot(s, "scene");
      await s.keyboard.press("Space");
      await s.waitForTimeout(300);
      if (on && (await s.evaluate(() => __gf.film.playing || document.querySelector("[data-hud], #hud").classList.contains("filming")))) problems.push("a key did not end the opening scene");
      await errors(s);
      await s.close();
    }

    // the computer plays the whole level; pictures of each fight
    const b = await open("?bot=1");
    const allowed = Math.max(300000, longest * 1000 * 2);
    for (const [i, f] of game.fights.entries()) {
      const on = await b.waitForFunction((k) => __gf.sim.fights[k].state !== "waiting" || __gf.results.length, i, { timeout: allowed }).then(() => true).catch(() => false);
      if (!on) break;
      await b.waitForTimeout(4000);
      await shot(b, `fight_${i + 1}`);
      if (i === 0) out.fps = await fps(b, 4000);
    }
    await b.waitForFunction(() => __gf.results.length, null, { timeout: allowed }).catch(() => notes.push("the computer player did not finish in the browser in time"));
    await shot(b, "end");
    out.events = await b.evaluate(() => __gf.events);
    out.draws = await b.evaluate(() => __gf.view.renderer.info.render.calls);
    await errors(b);
    await b.close();
    if (out.fps < 45) problems.push(`${out.fps} fps in the first fight; needs 45`);

    // the soldiers on a 180 Hz screen, as the first fight starts: whole bodies, planted feet planted
    const c = await open("?bot=1", fastFrames);
    await c.waitForFunction(() => __gf.sim.fights[0].state !== "waiting", null, { timeout: allowed }).catch(() => {});
    const up = await c.evaluate(() => ({ view: !!window.__gf?.view, errors: window.__gf?.errors ?? ["no __gf"], text: document.body.innerText.slice(0, 200) }));
    if (up.view) {
      out.fast_screen = await watchBodies(c, 8000);
      problems.push(...judgeBodies(out.fast_screen));
    } else problems.push(`on a ${HZ} Hz screen the game did not start: ${[...up.errors, up.text].join(" | ").slice(0, 400)}`);
    await shot(c, "fast_screen");
    await c.close();
  } finally {
    await browser.close();
    server.close();
  }
  return out;
}

// 3. feet: planted feet must stay put (gait.js, inertia.js, footlock.js); a skating soldier looks fake
const SKATE = 25; // cm/s a planted foot may drift on average
async function checkFeet() {
  const { footSlide } = await load("feet.mjs");
  const out = {};
  for (const char of new Set(Object.values(game.units).map((u) => u.char).filter(Boolean))) {
    const slide = await footSlide(join(project, "public/assets/chars", `${char}.glb`));
    out[char] = slide;
    const bad = Object.entries(slide).filter(([, v]) => v > SKATE);
    if (bad.length) problems.push(`${char}'s feet skate (cm/s): ${bad.map(([k, v]) => `${k} ${v}`).join(", ")}; needs ${SKATE} at most. Check its clips with gf web-char: each walk and run must plant its feet`);
  }
  return out;
}

// 4. aim: the gun in the hands must point where the laser goes, in every pose (point.js, troops.js); a gun off by
// a few degrees shows as a laser leaving the barrel at an angle
const AIM_OFF = 3; // degrees
async function checkAim() {
  const { aimError } = await load("aim.mjs");
  const out = {};
  for (const [, unit] of Object.entries(game.units)) {
    const name = unit.weapon ?? unit.weapons?.[0];
    const w = game.weapons[name];
    if (!unit.char || out[unit.char] || !w?.model) continue;
    const off = await aimError(join(project, "public/assets/chars", `${unit.char}.glb`), join(project, "public/assets", w.model), w);
    out[unit.char] = off;
    const bad = Object.entries(off).filter(([, v]) => v > AIM_OFF);
    if (bad.length) problems.push(`${unit.char}'s gun points off its aim (degrees): ${bad.map(([k, v]) => `${k} ${v}`).join(", ")}; needs ${AIM_OFF} at most. A clip that lowers the gun while moving needs the aim pose over it (GUN_DOWN in troops.js)`);
  }
  return out;
}

const feet = await checkFeet();
const aim = await checkAim();
// every level: the computer plays it many times, then in Chrome; a problem names its level when there are several
const results = [];
for (level = 1; level <= COUNT; level++) {
  if (ONLY && !ONLY.has(level)) continue;
  game = levelOf(whole, level);
  const before = problems.length;
  const headless = await playHeadless();
  const longest = Math.max(...headless.good.map((r) => r.seconds));
  const browser = quick ? {} : await playInBrowser(longest);
  if (COUNT > 1) for (let i = before; i < problems.length; i++) problems[i] = `level ${level} (${game.title}): ${problems[i]}`;
  results.push({ ...(COUNT > 1 && { level, title: game.title }), wins: headless.wins, novice_wins: headless.novice_wins, hurt_by_own_grenades: headless.hurt_by_own_grenades, fights: headless.fights, games: headless.good.map(({ result, seconds, kills, lowest_hp, accuracy, grenades, stopped_at }) => ({ result, seconds, kills, lowest_hp, accuracy, grenades, ...(stopped_at && { stopped_at }) })), ...browser });
}
const played = COUNT > 1 ? { levels: results } : results[0];
// the operation (war map, a new map each sortie): op/check.mjs
let operation;
if (whole.operation && !ONLY) {
  const { checkOperation } = await load("op/check.mjs");
  const { chromium } = quick ? {} : await import("playwright");
  const server = quick ? null : await serve(join(project, "dist"));
  const browser = quick ? null : await chromium.launch({ args: CHROME });
  try {
    operation = await checkOperation({ project, shots, whole, url: server && `http://127.0.0.1:${server.address().port}/`, browser, problems, notes });
  } finally {
    await browser?.close();
    server?.close();
  }
}
console.log(JSON.stringify({ ...played, ...(operation && { operation }), feet, aim, shots, notes, problems, ok: problems.length === 0 }));
