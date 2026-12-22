// Puts the levels described in PROJECT/levels/N_name.json into PROJECT/game.json as level N (2 and up).
// usage: node tools/campaign_levels.mjs PROJECT 6 7 ...      a level file is a level.json (guide 20) with title, intro, lighting.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildLevel } from "../kits/web/shooter/level/build.js";
import { scoreMap } from "../kits/web/shooter/level/score.js";

const [project, ...numbers] = process.argv.slice(2);
const file = join(project, "game.json");
const game = JSON.parse(readFileSync(file, "utf8"));
const levels = [...game.levels];
let ok = true;
for (const n of numbers.map(Number)) {
  const name = readdirSync(join(project, "levels")).find((f) => f.startsWith(`${n}_`));
  if (!name) throw new Error(`no levels/${n}_*.json`);
  const { title, intro, lighting, ...brief } = JSON.parse(readFileSync(join(project, "levels", name), "utf8"));
  if (!title || !intro || !lighting) throw new Error(`${name} needs title, intro and lighting`);
  if (n < 2 || n > levels.length + 2) throw new Error(`level ${n}: the game has ${levels.length + 1}`);
  const { made } = buildLevel(brief, game.units);
  const report = scoreMap({ ...game, ...made });
  ok &&= report.ok;
  levels[n - 2] = { title, intro, lighting, ...made };
  process.stdout.write(`${JSON.stringify({ level: n, title, ok: report.ok, problems: report.problems, fights: report.fights.map(({ name: f, enemies, playerCover, routes, gap }) => [f, enemies, playerCover, routes, gap]) })}\n`);
}
writeFileSync(file, `${JSON.stringify({ ...game, levels }, null, 2)}\n`);
process.exit(ok ? 0 : 1);
