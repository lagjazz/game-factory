// node vfx.mjs <folder> <area> '[[second, "spell"], ...]' <seconds> [stills "1.2,1.5"] : one spell after another on foes that do not die, filmed or as stills.
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const load = createRequire(import.meta.url);
let pw;
try { pw = load("playwright"); } catch { pw = load(`${execSync("npm root -g").toString().trim()}/playwright`); }
const [out, area, list, seconds, stills] = process.argv.slice(2), FPS = 30, casts = JSON.parse(list), only = stills?.split(",").map((s) => Math.round(+s * FPS));
mkdirSync(out, { recursive: true });
const b = await pw.chromium.launch({ args: ["--headless=new", "--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
p.on("pageerror", (e) => { console.error(String(e.stack).slice(0, 700)); process.exitCode = 1; });
p.on("console", (m) => m.type() === "error" && console.error(m.text().slice(0, 900)));
await p.goto(`${process.env.URL ?? "http://127.0.0.1:8097/"}?area=${area}&bot=1`);
await p.waitForFunction(() => window.game?.ready && game.renderer, null, { timeout: 120000 });
await p.evaluate(() => {
  game.renderer.setAnimationLoop(null); game.filming = true;
  const s = game.sim; s.phase = "test"; document.getElementById("hud").style.opacity = 0;
  for (let i = 0; i < 5; i++) { const f = s.arrive("skeleton"), a = -0.9 + i * 0.42; Object.assign(f, { x: s.player.x + Math.cos(a) * (3.6 + (i % 2)), y: s.player.y + Math.sin(a) * (3.6 + (i % 2)), state: "idle", clip: "idle", t: 0, hp: 1e6, wait: 1e9 }); f.def = { ...f.def, hp: 1e6, mind: "mage", speed: 0.001 }; }
  s.player.yaw = 0; s.player.hp = s.most = 1e6; s.step2 = s.step; s.step = () => s.step2({});
});
for (let i = 0; i < seconds * FPS; i++) {
  const now = casts.filter(([t]) => Math.round(t * FPS) === i).map(([, k]) => k), keep = !only || only.includes(i);
  const data = await p.evaluate(([now, t, d, keep]) => { for (const k of now) { game.sim.player.mana = 100; game.sim.begin(game.sim.player, k); } game.frame(d, t); return keep ? game.renderer.domElement.toDataURL("image/jpeg", 0.94) : null; }, [now, i / FPS, 1 / FPS, keep]);
  if (keep) writeFileSync(`${out}/${String(i).padStart(5, "0")}.jpg`, Buffer.from(data.slice(23), "base64"));
}
await b.close();
