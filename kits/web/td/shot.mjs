// Picture of a running tower defence game (gf web-shot): node shot.mjs PROJECT OUT.png LEVEL WAVE FOCUS NEAR
// The bots play at speed 3 until WAVE (1-based) of LEVEL; FOCUS is "" (the whole field), "boss" (the wave's boss,
// once it is well on the road) or "x,y" (a point on the ground); NEAR is the camera distance in metres when focusing.
// FRAMES: how many pictures, 0.2 s apart. FOCUS "unit:walker": that enemy alone, walking, with the camera on it.
// TURN: degrees to turn the view round before the picture, as a right-drag does.
// END ("", "win", "perfect" or "lose") ends the game at that wave: OUT is the moment after, OUT_screen.png the end screen.
// Prints JSON on the last line: {file, level, wave, enemies, focus}.
import { join, resolve } from "node:path";
import { CHROME, serve } from "../core/serve.mjs";

const [project, out, level = "1", wave = "1", focus = "", near = "22", end = "", turn = "0", frames = "1"] = process.argv.slice(2);
const { chromium } = await import("playwright");
const server = await serve(join(resolve(project), "dist"));
const browser = await chromium.launch({ args: CHROME });
const errors = [];
try {
  const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const unit = focus.startsWith("unit:") ? focus.slice(5) : "";
  await page.goto(`http://127.0.0.1:${server.address().port}/?${unit ? `show=${unit}` : "bot=1&speed=3"}&level=${level}`);
  await page.waitForFunction(() => window.__gf?.ready || window.__gf?.errors.length, null, { timeout: 90000 });
  const target = Number(wave) - 1;
  const ready = unit ? () => __gf.sim.enemies.length > 0 : focus === "boss" ? (w) => __gf.sim.wave >= w && __gf.sim.enemies.some((e) => e.boss && e.d > 12) : (w) => __gf.sim.wave >= w && __gf.sim.enemies.length > 0;
  await page.waitForFunction(ready, target, { timeout: 1200000, polling: 250 });
  if (focus) {
    const at = await page.evaluate((f) => {
      __gf.ui.speed = 1;
      const boss = __gf.sim.enemies.find((e) => e.boss);
      const one = __gf.sim.enemies[0];
      return f.startsWith("unit:") ? [one.x, one.y] : f === "boss" ? [boss.x, boss.y] : f.split(",").map(Number);
    }, focus);
    await page.evaluate(([x, y, far]) => __gf.view.aim(x, y, far), [...at, Number(near)]);
  }
  if (Number(turn)) await page.evaluate((deg) => __gf.view.turn((deg * Math.PI) / 180, 0), Number(turn));
  if (end) {
    await page.evaluate((how) => {
      __gf.ui.speed = 1;
      if (how === "perfect") __gf.sim.lives = __gf.sim.game.lives;
      if (how === "win") __gf.sim.lives = Math.max(1, __gf.sim.game.lives - 3);
      __gf.sim.enemies.length = 0;
      __gf.sim.result = how === "lose" ? "lose" : "win";
      __gf.finish(__gf.sim.result);
    }, end);
  }
  await page.waitForTimeout(end ? 2600 : 1500);
  const many = Number(frames) > 1; // OUT_1.png ... OUT_N.png, 0.2 s apart (gf web-shot joins them)
  for (let i = 1; i <= Number(frames); i++) {
    await page.screenshot({ path: many ? resolve(out).replace(/\.png$/i, `_${i}.png`) : resolve(out) });
    if (many) await page.waitForTimeout(200);
  }
  if (end) {
    await page.waitForFunction(() => !document.querySelector("#hud .screen").hidden, null, { timeout: 15000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: resolve(out).replace(/\.png$/i, "") + "_screen.png" });
  }
  const enemies = await page.evaluate(() => __gf.sim.enemies.length);
  errors.push(...(await page.evaluate(() => __gf.errors)));
  console.log(JSON.stringify({ file: resolve(out), level: Number(level), wave: Number(wave), enemies, focus, errors }));
} finally {
  await browser.close();
  server.close();
}
