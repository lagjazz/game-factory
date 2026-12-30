// node trailer.mjs <folder> '<parts>' : the computer plays, filmed frame by frame with the interface; and a list of every sound with its
// moment, for trailer_sound.py. A part: {"area": 0 (or "trial"), "wave": 2, "seconds": 20, "skip": 3, "music": "fight", "kit": "chain,spikes,blades,hole", "end": true for the ending}
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const load = createRequire(import.meta.url);
let pw;
try { pw = load("playwright"); } catch { pw = load(`${execSync("npm root -g").toString().trim()}/playwright`); }
const [out, list] = process.argv.slice(2), FPS = 30, tape = [], music = [];
mkdirSync(out, { recursive: true });
const b = await pw.chromium.launch({ args: ["--headless=new", "--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"] });
let n = 0;
for (const s of JSON.parse(list)) {
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  p.on("pageerror", (e) => { console.error(String(e)); process.exitCode = 1; });
  await p.goto(`${process.env.URL ?? "http://127.0.0.1:8097/"}?area=${s.area}&bot=${s.skill ?? 0.85}${s.kit ? `&kit=${s.kit}` : ""}`);
  await p.waitForFunction(() => window.game?.ready && game.renderer, null, { timeout: 120000 });
  await p.evaluate((w) => { game.renderer.setAnimationLoop(null); game.filming = true; game.sim.wave = w - 1; game.sim.gifts = { ember: 1, blade: w > 1 ? 1 : 0 }; game.tape = []; }, s.wave);
  if (s.end) await p.evaluate(() => { const q = game.sim; q.area.waves.length = q.wave + 1; Object.assign(q, { phase: "fight", foesLeft: 0, coming: [] }); });      // the last foe has just fallen
  await p.addStyleTag({ content: ".say{transition:none!important}" });
  const step = (i) => p.evaluate(([t, d]) => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = (a.currentTime ?? 0) + d * 1000; if (a.effect && a.currentTime >= a.effect.getComputedTiming().endTime) a.finish(); } game.frame(d, t); const k = game.tape; game.tape = []; return k; }, [i / FPS, 1 / FPS]);
  for (let i = 0; i < (s.skip ?? 0) * FPS; i++) await step(i);
  music.push([n / FPS, s.music]);
  for (let i = 0; i < s.seconds * FPS; i++) {
    for (const k of await step((s.skip ?? 0) * FPS + i)) tape.push([n / FPS, ...k]);
    await p.screenshot({ path: `${out}/${String(n++).padStart(5, "0")}.jpg`, type: "jpeg", quality: 93 });
  }
  console.log(s.area, JSON.stringify(await p.evaluate(() => ({ hp: game.sim.player.hp, left: game.sim.foesLeft, boss: game.sim.fighters.find((f) => f.def.boss)?.hp, res: game.results }))));
  await p.close();
}
await b.close();
writeFileSync(`${out}/tape.json`, JSON.stringify({ seconds: n / FPS, tape, music }));
