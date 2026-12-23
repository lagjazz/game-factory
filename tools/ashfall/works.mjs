// Puts Ashfall's machines and the ten works maps (levels 10 to 19) into PROJECT/game.json: node tools/ashfall/works.mjs PROJECT [LEVEL ...]
// Run it after ashfall_variety.py. Stops if a map cannot be walked from start to exit.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildWorks, walkWorks } from "../../kits/web/shooter/level/works.js";
import { ARSENAL, CHARS, LEVELS, MECHS, UNITS, WEAPONS } from "./machines.mjs";
import { PLANS } from "./plans.mjs";
import { scenesOf } from "./scenes.mjs";

const [project, ...only] = process.argv.slice(2);
const file = join(project, "game.json");
const old = JSON.parse(readFileSync(file, "utf8"));
const soldiers = Object.fromEntries(Object.entries(UNITS).map(([k, u]) => [k, u.char ? { ...u, char: `soldier_${u.char}` } : u]));
const game = {
  ...old, weapons: { ...old.weapons, ...WEAPONS }, units: { ...old.units, ...soldiers }, mechs: MECHS,
  chars: { ...old.chars, ...Object.fromEntries(Object.entries(CHARS).map(([k, v]) => [`soldier_${k}`, v])) },
};
const levels = [...game.levels];
for (const plan of PLANS) {
  if (only.length && !only.includes(String(plan.n)) && levels[plan.n - 2]) continue;
  const { gadget, ...more } = LEVELS[plan.n];
  const made = buildWorks(plan, game.units);
  const walk = walkWorks(made);
  if (!walk.ok) throw new Error(`level ${plan.n}: ${walk.problems.join("; ")}`);
  const first = Object.values(plan.rooms).find((r) => r.fight);
  const at = plan.gift ?? [plan.start[0] + (first.at[0] + first.at[2] > plan.start[0] * 2 ? 3 : -3), plan.start[1] + 0.5];
  levels[plan.n - 2] = { title: plan.title, intro: plan.intro, lighting: plan.lighting, ...made, ...more, arsenal: ARSENAL, min_wins: 2, art: `lib:textures/ashfall_story_${plan.n}.png`, gear: [{ at, kind: gadget }], scenes: scenesOf(plan) };
  process.stdout.write(`${plan.n} ${plan.title}: ${walk.metres} m to walk, ${made.fights.reduce((s, f) => s + f.groups.length, 0)} foes\n`);
}
writeFileSync(file, `${JSON.stringify({ ...game, levels }, null, 2)}\n`);
