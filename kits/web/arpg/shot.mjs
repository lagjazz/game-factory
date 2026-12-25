// SCENE=name node shot.mjs [file=shots/look] [x,z,zoom] [spell 1-4]  : a 1920x1080 picture of the running scene (npx vite must run), its speed, errors and
// numbers that tell whether the light is right: see docs/guides/24-dark-arpg-scene.md, "Check".
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { execSync } from "node:child_process";
import { LOOK } from "./src/look.js";
import { SCENE } from "./src/scene.js";
const load = createRequire(import.meta.url);
let pw;
try { pw = load("playwright"); } catch { pw = load(`${execSync("npm root -g").toString().trim()}/playwright`); }
const [name = "shots/look", view = "", cast = ""] = process.argv.slice(2);
mkdirSync(dirname(name), { recursive: true });
const b = await pw.chromium.launch({ args: ["--headless=new", "--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit"] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
const wrong = [];
p.on("pageerror", (e) => wrong.push(String(e)));
p.on("console", (m) => m.type() === "error" && wrong.push(m.text().slice(0, 600)));
await p.goto(`${process.env.URL ?? "http://127.0.0.1:8097/"}?scene=${process.env.SCENE ?? "monastery"}`);
await p.waitForSelector("body[data-ready]", { timeout: 90000 }).catch(() => wrong.push("the page never got ready"));
await p.waitForTimeout(4000);
if (view) await p.evaluate(([x, z, k]) => { yard.look.set(x, 0, z); yard.zoom = k; }, view.split(",").map(Number));
if (cast) await p.evaluate((n) => yard.spells.cast(n), +cast);
await p.waitForTimeout(700);
const png = await p.screenshot({ path: `${name}.png` });
const fps = await p.evaluate(() => new Promise((r) => { let n = 0; const t = performance.now(); const f = () => { n++; performance.now() - t > 2000 ? r(Math.round(n / 2)) : requestAnimationFrame(f); }; f(); }));
const m = await p.evaluate(async ([src, fire, moon]) => {
  const i = await createImageBitmap(await (await fetch(src)).blob()), c = new OffscreenCanvas(480, 270), g = c.getContext("2d");
  g.drawImage(i, 0, 0, 480, 270);
  const tone = (c) => { const s = c[0] + c[1] + c[2] + 1e-6; return c.map((v) => v / s - 1 / 3); }, unit = (c) => { const t = tone(c), n = Math.hypot(...t); return t.map((v) => v / n); };
  const f = unit(fire), o = unit(moon), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];   // warm = towards the fire's colour, whatever that is; cold = towards the moon's
  const d = g.getImageData(0, 0, 480, 270).data, l = [], warm = [], cold = [];
  for (let k = 0; k < d.length; k += 4) { const v = 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]; l.push(v); const t = tone([d[k], d[k + 1], d[k + 2]]), a = dot(t, f), b = dot(t, o); (a > 0.045 && a > b ? warm : b > 0.02 ? cold : []).push(v); }
  const s = [...l].sort((a, b) => a - b), at = (q) => Math.round(s[Math.floor(q * (s.length - 1))]), n = l.length;
  return { black: +(l.filter((v) => v < 6).length / n).toFixed(3), white: +(l.filter((v) => v > 245).length / n).toFixed(4), dark10: at(0.1), middle: at(0.5), bright90: at(0.9), warm: +(warm.length / n).toFixed(2), cold: +(cold.length / n).toFixed(2) };
}, [`data:image/png;base64,${png.toString("base64")}`, LOOK.fire.colour, LOOK.moon.colour]);
const goal = { black: [0, 0.12], white: [0.0002, 0.02], dark10: [6, 30 + 20 * SCENE.snow], middle: [28, 75 + 35 * SCENE.snow], bright90: [80, 170 + 25 * SCENE.snow], warm: [0.3, 0.75], cold: [0.05, 0.6] };
if (SCENE.fires.some((f) => f.colour) || SCENE.liquid === "lava") { delete goal.warm; delete goal.cold; }       // lights of two colours: the eye has to judge
for (const [k, [a, z]] of Object.entries(goal)) console.log(`${m[k] >= a && m[k] <= z ? "ok  " : "BAD "} ${k} = ${m[k]}  (should be ${a} to ${z})`);
console.log("fps", fps, "errors", [...new Set(wrong)]);
await b.close();
process.exit(wrong.length || Object.entries(goal).some(([k, [a, z]]) => m[k] < a || m[k] > z) ? 1 : 0);
