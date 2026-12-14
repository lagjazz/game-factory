// gf level-make and gf level-check run this with node in the project:
//   node src/shooter/level/level.mjs make  PROJECT        level.json -> the map and fights of game.json
//   node src/shooter/level/level.mjs check PROJECT OUT    report (last line, JSON) and OUT/plan.svg
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { makeTown } from "./town.js";
import { placeFights } from "./fights.js";
import { scoreMap } from "./score.js";
import { planSvg } from "./plan.js";

const [cmd, project, out] = process.argv.slice(2);
const read = (f) => JSON.parse(readFileSync(join(project, f), "utf8"));
const game = read("game.json");

if (cmd === "make") {
  const brief = read("level.json");
  const town = makeTown(brief);
  const { nav, ...made } = placeFights(brief, town, game.units);
  if (!existsSync(join(project, "game.before-level.json"))) copyFileSync(join(project, "game.json"), join(project, "game.before-level.json"));
  const next = { ...game, ...made };
  writeFileSync(join(project, "game.json"), JSON.stringify(next, null, 2) + "\n");
  const report = scoreMap(next);
  console.log(JSON.stringify({ buildings: town.buildings.length, cover: town.cover.length, fights: made.fights.length, ok: report.ok, problems: report.problems }));
} else if (cmd === "check") {
  const report = scoreMap(game);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "plan.svg"), planSvg(game, report));
  const fights = report.fights.map(({ ways, entry, ...f }) => f);
  console.log(JSON.stringify({ ...report, fights, plan: join(out, "plan.svg") }));
} else {
  console.error("usage: level.mjs make PROJECT | check PROJECT OUT");
  process.exit(2);
}
