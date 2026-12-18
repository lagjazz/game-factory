import { chromium } from "playwright";
import { mkdirSync, rmSync } from "fs";

const out = "/mnt/mybook/work/arpg_lab_frames";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1280, height: 720 } });
pg.on("pageerror", (e) => console.log("PAGEERROR:", String(e)));
await pg.goto("http://localhost:8123/", { waitUntil: "load" });
await pg.waitForTimeout(3200);
await pg.keyboard.press("Space"); // start
await pg.waitForTimeout(1000);
await pg.keyboard.down("w"); // walk into the crowd
for (let i = 0; i < 10; i++) {
  await pg.mouse.click(640, 430); // swing at whatever is ahead
  await pg.waitForTimeout(220);
  await pg.screenshot({ path: `${out}/frame_${String(i).padStart(2, "0")}_a.png` });
  await pg.waitForTimeout(330);
  await pg.screenshot({ path: `${out}/frame_${String(i).padStart(2, "0")}_b.png` });
  if (i % 4 === 2) {
    await pg.keyboard.down("d");
    await pg.waitForTimeout(350);
    await pg.keyboard.up("d");
  }
}
await pg.keyboard.up("w");
await pg.screenshot({ path: `${out}/frame_final.png` });
await b.close();
console.log("done");
