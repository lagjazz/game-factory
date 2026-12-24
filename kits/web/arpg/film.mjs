// node film.mjs <folder> '<shots as JSON>' : records frame by frame, so that it is smooth on any machine. A shot:
// {"scene": "monastery", "seconds": 8, "from": [x, z, zoom], "to": [x, z, zoom], "cast": [[second, spell], ...]}. Vite must run.
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const load = createRequire(import.meta.url);
let pw;
try { pw = load("playwright"); } catch { pw = load(`${execSync("npm root -g").toString().trim()}/playwright`); }
const [out, list] = process.argv.slice(2), FPS = 30;
mkdirSync(out, { recursive: true });
const b = await pw.chromium.launch({ args: ["--headless=new", "--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist"] });
let n = 0;
for (const s of JSON.parse(list)) {
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  p.on("pageerror", (e) => { console.error(String(e)); process.exitCode = 1; });
  await p.goto(`${process.env.URL ?? "http://127.0.0.1:8097/"}?scene=${s.scene}`);
  await p.waitForSelector("body[data-ready]", { timeout: 90000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => yard.renderer.setAnimationLoop(null));
  for (let i = 0; i < s.seconds * FPS; i++) {
    const data = await p.evaluate(([s, i, FPS]) => {
      const k = i / (s.seconds * FPS - 1), e = k * k * (3 - 2 * k), at = s.from.map((v, j) => v + (s.to[j] - v) * e);
      yard.look.set(at[0], 0, at[1]); yard.zoom = at[2];
      for (const [t, spell] of s.cast ?? []) if (Math.round(t * FPS) === i) yard.spells.cast(spell);
      yard.frame(1 / FPS, 20 + i / FPS);
      return yard.renderer.domElement.toDataURL("image/jpeg", 0.95);
    }, [s, i, FPS]);
    writeFileSync(`${out}/${String(n++).padStart(5, "0")}.jpg`, Buffer.from(data.slice(23), "base64"));
  }
  await p.close();
}
await b.close();
console.log(n, "frames");
