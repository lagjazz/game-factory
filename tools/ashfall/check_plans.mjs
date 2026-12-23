// Walks every plan and draws it: node tools/ashfall/check_plans.mjs OUT_DIR [N ...]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildWorks, walkWorks } from "../../kits/web/shooter/level/works.js";
import { PLANS } from "./plans.mjs";

const [out, ...only] = process.argv.slice(2);
const units = { tank: { vehicle: true, radius: 2 } };
for (const k of ["strider", "burrower", "smelter", "mirage", "warden", "hive", "matron", "twin_a", "twin_b", "goliath", "overmind"]) units[`boss_${k}`] = { boss: {}, radius: 1.5 };

function draw(plan, made, walk) {
  const [X0, Y0, X1, Y1] = plan.size;
  const K = 9;
  const box = ([a, b, c, d], fill, more = "") => `<rect x="${(a - X0) * K}" y="${(Y1 - d) * K}" width="${(c - a) * K}" height="${(d - b) * K}" fill="${fill}" ${more}/>`;
  const dot = ([x, y], r, fill, label = "") => `<circle cx="${(x - X0) * K}" cy="${(Y1 - y) * K}" r="${r}" fill="${fill}"/>${label ? `<text x="${(x - X0) * K + 7}" y="${(Y1 - y) * K - 5}" font-size="13" fill="#fff">${label}</text>` : ""}`;
  const w = made.map.works;
  const parts = [`<rect width="100%" height="100%" fill="#14171b"/>`, ...w.floors.map((r) => box(r, "#59636d")), ...w.pits.map((p) => box(p.at, p.drain ? "#1f7f96" : "#0b3a5a"))];
  for (const [ax, ay, bx, by, kind] of made.map.cover) if (kind !== "solid" && kind !== "bank") parts.push(`<line x1="${(ax - X0) * K}" y1="${(Y1 - ay) * K}" x2="${(bx - X0) * K}" y2="${(Y1 - by) * K}" stroke="#d9c79a" stroke-width="5"/>`);
  for (const g of w.gates) parts.push(box(g.at, "#e0483a"), `<text x="${(g.at[0] - X0) * K}" y="${(Y1 - g.at[3]) * K - 3}" font-size="11" fill="#ff9c90">${g.open.replaceAll("&", "+")}</text>`);
  for (const l of w.lasers) parts.push(`<line x1="${(l.at[0] - X0) * K}" y1="${(Y1 - l.at[1]) * K}" x2="${(l.at[2] - X0) * K}" y2="${(Y1 - l.at[3]) * K}" stroke="#ff4bd8" stroke-width="2"/>`);
  for (const f of made.fights) for (const g of f.groups) parts.push(dot(g.at, g.unit.startsWith("boss") ? 11 : 5, g.unit.startsWith("boss") ? "#ff2f2f" : "#ff8a50"));
  for (const s of w.switches) parts.push(dot(s.at, 7, "#58e08a", s.id));
  for (const s of w.keys) parts.push(dot(s.at, 7, "#ffd447", s.id));
  for (const { ends: [a, b] } of w.pads) parts.push(dot(a, 8, "#7ad8ff"), dot(b, 8, "#7ad8ff"));
  let [x, y] = made.player.at;
  walk.steps.forEach((s, i) => {
    parts.push(`<line x1="${(x - X0) * K}" y1="${(Y1 - y) * K}" x2="${(s.at[0] - X0) * K}" y2="${(Y1 - s.at[1]) * K}" stroke="#ffffff55" stroke-dasharray="4 5"/>`, `<text x="${(s.at[0] - X0) * K - 4}" y="${(Y1 - s.at[1]) * K + 20}" font-size="15" font-weight="bold" fill="#fff">${i + 1}</text>`);
    [x, y] = s.at;
  });
  parts.push(dot(made.player.at, 9, "#3dff7a", "START"), dot(made.exit, 9, "#3dff7a", "EXIT"));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${(X1 - X0) * K}" height="${(Y1 - Y0) * K}" font-family="sans-serif">${parts.join("")}</svg>`;
}

let bad = 0;
for (const plan of PLANS) {
  if (only.length && !only.includes(String(plan.n))) continue;
  const made = buildWorks(plan, units);
  const walk = walkWorks(made);
  bad += walk.ok ? 0 : 1;
  process.stdout.write(`${plan.n} ${plan.title}: ${walk.ok ? "ok" : "BAD"} walk ${walk.metres} m, straight ${walk.straight} m (x${(walk.metres / Math.max(1, walk.straight)).toFixed(1)}), floor ${walk.floor} m2, foes ${made.fights.reduce((s, f) => s + f.groups.length, 0)}\n   ${walk.steps.map((s) => `${s.what} ${s.metres}`).join(" > ")}\n${walk.problems.map((p) => `   ! ${p}\n`).join("")}`);
  writeFileSync(join(out, `plan_${plan.n}.svg`), draw(plan, made, walk));
}
process.exit(bad ? 1 : 0);
