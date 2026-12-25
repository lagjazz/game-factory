// node creature.mjs : the number sheets of creatures that bring their own motions (creatures/*.json with gf mech): how long each clip is, when it
// hurts and how far. They hold no weapon, so the path of the claw is an arc in front of them, from one side to the other.
import { readFileSync, writeFileSync } from "node:fs";
// attack: [from, to] as parts of the clip, reach in metres at the creature's height, step: metres it carries the body forward
const BLOWS = {
  spider: { height: 3, attack1: [0.1, 0.2, 3.3, 0.5], attack2: [0.3, 0.42, 3.6, 0.8], attack3: [0.32, 0.42, 3.5, 1.2] },
  ghoul: { height: 1.9, attack1: [0.24, 0.38, 1.6, 0.7], attack2: [0.08, 0.6, 1.6, 1.2], leap: [0.42, 0.66, 1.7, 3.6] },
  wolf: { height: 2.2, attack1: [0.42, 0.58, 2.2, 0.9], attack2: [0.24, 0.72, 2.2, 1.8], leap: [0.5, 0.72, 2.3, 4.4] },
};
for (const [name, blows] of Object.entries(BLOWS)) {
  const f = readFileSync(new URL(`public/assets/chars/arpg_${name}.glb`, import.meta.url)), j = JSON.parse(f.subarray(20, 20 + f.readUInt32LE(12)).toString()), clips = {};
  for (const a of j.animations) {
    const long = Math.max(...a.samplers.map((s) => j.accessors[s.input].max[0])), b = blows[a.name], c = { duration: +long.toFixed(3), rate: 1, loop: ["idle", "run", "walk", "rush"].includes(a.name) };
    if (b) {
      const [from, to, reach, step] = b, n = Math.round(long * 30) + 1, base = [], tip = [], root = [], side = a.name === "attack1" ? 1 : -1;
      Object.assign(c, { window: [+(from * long).toFixed(3), +(to * long).toFixed(3)], reach, fps: 30, base, tip, root });
      for (let i = 0; i < n; i++) { const t = i / 30 / long, k = Math.min(1, Math.max(0, (t - from) / (to - from))), w = side * (1.15 - 2.3 * k), z = blows.height * (0.62 - 0.3 * k), go = Math.min(1, Math.max(0, (t - from * 0.55) / (to - from * 0.55))); base.push([0.4 * Math.cos(w), 0.4 * Math.sin(w), +z.toFixed(2)].map((v) => +v.toFixed(3))); tip.push([reach * Math.cos(w), reach * Math.sin(w), z * 0.8].map((v) => +v.toFixed(3))); root.push([+(step * go * go * (3 - 2 * go)).toFixed(3), 0]); }
    }
    clips[a.name] = c;
  }
  writeFileSync(new URL(`public/assets/chars/arpg_${name}.json`, import.meta.url), JSON.stringify({ name: `arpg_${name}`, height: blows.height, glb: `arpg_${name}.glb`, clips }));
  console.log(name, Object.entries(clips).map(([k, c]) => `${k} ${c.duration}${c.window ? ` hurts ${c.window}` : ""}`).join(", "));
}
