// node play.mjs [shots folder] : a gate with real keys and a real (made up) gamepad: title, sword, spells, roll, gift, pause, death and
// starting over. Needs vite running. Exit code 1 = something a player does has no effect.
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
const load = createRequire(import.meta.url);
let pw;
try { pw = load("playwright"); } catch { pw = load(`${execSync("npm root -g").toString().trim()}/playwright`); }
const out = process.argv[2] ?? "shots/play", bad = [];
mkdirSync(out, { recursive: true });
const b = await pw.chromium.launch({ args: ["--headless=new", "--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] });
const p = await b.newPage({ viewport: { width: 1720, height: 720 } });
p.on("pageerror", (e) => bad.push(`error: ${e.stack?.slice(0, 400)}`));
p.on("console", (m) => m.type() === "error" && bad.push(`console: ${m.text().slice(0, 300)}`));
const check = (ok, what) => { console.log(`${ok ? "ok  " : "BAD "} ${what}`); if (!ok) bad.push(what); };
const get = (f, a) => p.evaluate(f, a), until = (f, ms = 8000, a) => p.waitForFunction(f, a, { timeout: ms }).then(() => true, () => false), pic = (n) => p.screenshot({ path: `${out}/${n}.png` });
await p.addInitScript(() => {                                              // a pad that the test presses
  window.PAD = null;
  navigator.getGamepads = () => [window.PAD];
  window.pad = (on = [], axes = [0, 0]) => (window.PAD = { connected: true, axes: [...axes, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: on.includes(i), value: on.includes(i) ? 1 : 0 })) });
});
const tap = async (i, axes) => { await get(([i, axes]) => pad([i], axes), [i, axes]); await p.waitForTimeout(90); await get((axes) => pad([], axes), axes); await p.waitForTimeout(60); };
await p.goto(`${process.env.URL ?? "http://127.0.0.1:8097/"}?area=0`);
check(await until(() => window.game?.ready, 120000), "the game gets ready");
await p.waitForTimeout(500); await pic("title");
await p.keyboard.press("Enter");
check(await until(() => game.sim.time > 0.2), "Enter starts it");
const x0 = await get(() => game.sim.player.x);
await p.keyboard.down("d"); await p.waitForTimeout(600); await p.keyboard.up("d");
check((await get(() => game.sim.player.x)) > x0 + 1.5, "D walks to the right");
await p.keyboard.press("j");
check(await until(() => game.sim.player.state === "attack", 600), "J swings");
await p.waitForTimeout(1300);
for (const [k, want] of [["1", "fire"], ["2", "frost"], ["3", "venom"], ["4", "whirl"]]) { await get(() => { game.sim.player.mana = 100; }); await p.keyboard.press(k); check(await until((w) => game.sim.player.waits[w] > 0, 900, want), `${k} casts ${want}`); await p.waitForTimeout(1250); }
await get(() => pad()); await p.waitForTimeout(200);
await tap(0, [0, -1]); check(await until(() => game.sim.player.state === "dodge", 600), "pad A rolls"); await p.waitForTimeout(1200);
check(await get(() => document.querySelector(".slot.s1 kbd").textContent) === "RB", "the screen names the pad's buttons");
await get(() => { game.sim.player.hp = 40; }); await tap(12); check(await get(() => game.sim.player.hp) > 60, "pad: a sip heals");
await get(() => { game.sim.player.mana = 100; game.sim.player.waits = {}; }); await tap(5); check(await until(() => game.sim.player.waits.fire > 0, 900), "pad RB casts fire");
await p.waitForTimeout(1300); await get(() => { game.sim.known.push("hole"); }); await tap(8); check(await until(() => !!document.querySelector(".bookpage:not([hidden])"), 1500), "View opens the book"); for (let i = 0; i < 4; i++) await tap(15); await tap(5); await pic("book"); await p.waitForTimeout(300); await tap(0); check(await until(() => game.sim.slots[0] === "hole", 1500), "RB puts a spell on RB"); await p.waitForTimeout(300); await tap(9); const t = await get(() => game.sim.time); await p.waitForTimeout(400); check((await get(() => game.sim.time)) - t < 0.05, "Start pauses"); await pic("pause"); await tap(9); await p.waitForTimeout(300); check((await get(() => game.sim.time)) > t, "and goes on");
await until(() => game.sim.phase === "fight");
await get(() => { game.sim.coming.length = 0; for (const e of game.sim.alive("enemy")) game.sim.harm(e, { damage: 9999, angle: 0, by: null }); for (const e of game.sim.fighters) if (e.team === "enemy") { e.hp = 0; } });
check(await until(() => game.sim.phase === "gift", 9000), "after a wave there is a gift"); await p.waitForTimeout(700); await pic("gift");
const offers = await get(() => game.sim.offers); await tap(15); await p.waitForTimeout(200); await tap(0);
check(await until((g) => game.sim.has(g) === 1, 3000, offers[2]), "pad: right, A takes the third");
await get(() => { game.sim.player.invuln = 0; game.sim.harm(game.sim.player, { damage: 9999, angle: 0, by: null }); });
check(await until(() => !!document.querySelector(".panel.lost:not([hidden])"), 9000), "falling ends the round"); await p.waitForTimeout(300); await pic("lost");
await p.waitForTimeout(800); await tap(0); check(await until(() => game.sim.player.hp > 100 && !game.sim.result, 5000), "A starts the area again");
await b.close();
console.log(bad.length ? `NOT YET:\n${bad.join("\n")}` : "played");
process.exit(bad.length ? 1 : 0);
