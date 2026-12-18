// gf level-make and gf level-check run this with node in the project:
//   node src/shooter/level/level.mjs make  PROJECT        level.json -> the map and fights of game.json
//   node src/shooter/level/level.mjs check PROJECT OUT    report (last line, JSON) and OUT/plan.svg
//   node src/shooter/level/level.mjs seeds PROJECT N      level.json with seeds 1..N: which pass
//   node src/shooter/level/level.mjs dress PROJECT        a hand-made map dressed like the towns (redress.js)
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { makeTown } from "./town.js";
import { placeFights } from "./fights.js";
import { makeRoute } from "./route.js";
import { withClosedEdges } from "./edges.js";
import { scoreMap } from "./score.js";
import { redress } from "./redress.js";
import { makeNav, solidsOf } from "../map.js";
import { planSvg } from "./plan.js";

const [cmd, project, out] = process.argv.slice(2);
const read = (f) => JSON.parse(readFileSync(join(project, f), "utf8"));
// a brief with "rows" is a winding route (route.js); with "zones", one street
// roads that run off the map get a barricade across them (edges.js)
const build = (brief, units) => {
  if (brief.rows) {
    const { town, made } = makeRoute(brief, units);
    return { town, made: withClosedEdges(made) };
  }
  const town = makeTown(brief);
  const { nav, ...made } = placeFights(brief, town, units);
  return { town, made: withClosedEdges(made) };
};
const game = read("game.json");

if (cmd === "make") {
  const brief = read("level.json");
  const { town, made } = build(brief, game.units);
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
} else if (cmd === "seeds") {
  // the same brief with seeds 1..N: which pass the check, and why the others do not
  const brief = read("level.json");
  const n = Number(out ?? 20);
  const results = [];
  for (let seed = 1; seed <= n; seed++) {
    const b = { ...brief, seed };
    const { made } = build(b, game.units);
    const r = scoreMap({ ...game, ...made });
    results.push({ seed, ok: r.ok, problems: r.problems });
  }
  const passed = results.filter((r) => r.ok).map((r) => r.seed);
  console.log(JSON.stringify({ ok: passed.length === n, passed, failed: results.filter((r) => !r.ok) }));
} else if (cmd === "dress") {
  if (game.map.town) throw new Error("this map is made by gf level-make: it is dressed already");
  // always from the map as it was first: running it again gives the same result, not a second layer
  const first = join(project, "game.before-dress.json");
  if (!existsSync(first)) copyFileSync(join(project, "game.json"), first);
  const next = redress(JSON.parse(readFileSync(first, "utf8")), 1);
  writeFileSync(join(project, "game.json"), JSON.stringify(next, null, 2) + "\n");
  const cover = {};
  for (const c of next.map.cover) cover[c[4] ?? "low"] = (cover[c[4] ?? "low"] ?? 0) + 1;
  const props = {};
  for (const p of next.map.props) props[p.kind] = (props[p.kind] ?? 0) + 1;
  const reach = makeNav(solidsOf(next.map), 0.45).region(...next.player.at);
  const lost = [next.exit, ...(next.supplies ?? [])].filter(([x, y]) => !reach(x, y));
  console.log(JSON.stringify({ ok: !lost.length, cover, props, problems: lost.map((p) => `${p} cannot be reached`) }));
} else {
  console.error("usage: level.mjs make PROJECT | check PROJECT OUT | seeds PROJECT N | dress PROJECT");
  process.exit(2);
}
