// node foes.mjs <folder> <area> '[[second,"foe",{"attack":"attack1"}|{"spell":"blades"}], ...]' "<stills 1.2,2>" : foes of an area doing what they are told
// around a hero who cannot die, as stills. URL= another server.
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const load = createRequire(import.meta.url);
let pw;
try { pw = load("playwright"); } catch { pw = load(`${execSync("npm root -g").toString().trim()}/playwright`); }
const [out, area, list, stills] = process.argv.slice(2), FPS = 30, todo = JSON.parse(list), only = stills.split(",").map((s) => Math.round(+s * FPS));
mkdirSync(out, { recursive: true });
const b = await pw.chromium.launch({ args: ["--headless=new", "--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
p.on("pageerror", (e) => { console.error(String(e.stack).slice(0, 700)); process.exitCode = 1; });
p.on("console", (m) => m.type() === "error" && console.error(m.text().slice(0, 900)));
await p.goto(`${process.env.URL ?? "http://127.0.0.1:8097/"}?area=${area}&bot=1`);
await p.waitForFunction(() => window.game?.ready && game.renderer, null, { timeout: 120000 });
await p.evaluate(() => { game.renderer.setAnimationLoop(null); game.filming = true; const s = game.sim; s.phase = "test"; s.player.hp = s.most = 1e6; s.step2 = s.step; s.step = () => s.step2({}); s.cast = {}; });
for (let i = 0; i <= Math.max(...only); i++) {
  const now = todo.filter(([t]) => Math.round(t * FPS) === i), keep = only.includes(i);
  const data = await p.evaluate(([now, t, d, keep]) => {
    const s = game.sim, h = s.player;
    for (const [, who, what] of now) {
      let f = s.cast[who];
      if (!f) { f = s.cast[who] = s.arrive(who); const n = Object.keys(s.cast).length - 1; Object.assign(f, { x: h.x + 3.6 - (n % 2) * 6.5, y: h.y + 1 - Math.floor(n / 2) * 2.2, hp: 1e6 }); f.def = { ...f.def, hp: 1e6 }; f.yaw = Math.atan2(h.y - f.y, h.x - f.x); f.mindless = true; }
      if (what?.attack) { f.yaw = Math.atan2(h.y - f.y, h.x - f.x); s.attack(f, f.def.attacks.find((m) => m.clip === what.attack)); }
      if (what?.spell) { f.yaw = Math.atan2(h.y - f.y, h.x - f.x); s.send(f, what.spell); }
    }
    s.mind = () => ({});
    game.frame(d, t);
    return keep ? game.renderer.domElement.toDataURL("image/jpeg", 0.94) : null;
  }, [now, i / FPS, 1 / FPS, keep]);
  if (keep) writeFileSync(`${out}/${String(i).padStart(5, "0")}.jpg`, Buffer.from(data.slice(23), "base64"));
}
await b.close();
