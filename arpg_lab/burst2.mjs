import { chromium } from "playwright";
import { mkdirSync, rmSync } from "fs";

const out = "/mnt/mybook/work/arpg_lab_dense";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1280, height: 720 } });
await pg.goto("http://localhost:8123/", { waitUntil: "load" });
await pg.waitForTimeout(3200);
await pg.keyboard.press("Space");
await pg.waitForTimeout(900);
// stand ground: goblins come to us; click every ~0.9 s, shoot a frame every ~0.28 s
let i = 0;
const t0 = Date.now();
let nextClick = 0;
while (Date.now() - t0 < 9000) {
  if (Date.now() - t0 > nextClick) {
    try {
      await pg.mouse.move(640, 380, { timeout: 1200 });
      await pg.mouse.down({ timeout: 1200 });
      await pg.waitForTimeout(40);
      await pg.mouse.up({ timeout: 1200 });
    } catch {}
    nextClick = Date.now() - t0 + 900;
  }
  try {
    await pg.screenshot({ path: `${out}/d${String(i++).padStart(2, "0")}.png`, timeout: 2500 });
  } catch {}
  await pg.waitForTimeout(200);
}
await b.close();
console.log("dense frames:", i);
