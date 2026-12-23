// A level brief (level.json) -> the town and the made parts of game.json (map, fights, player, exit...).
// Shared by gf level-make (level.mjs, in node) and the operation mode (op/, in the browser): the same brief
// and seed give the same map in both.
import { makeTown } from "./town.js";
import { placeFights } from "./fights.js";
import { makeRoute } from "./route.js";
import { withClosedEdges } from "./edges.js";
import { makePort } from "./port.js";
import { buildWorks } from "./works.js";

// a brief with "rows" is a winding route (route.js); with "zones", one street
// roads that run off the map get a barricade across them (edges.js)
export function buildLevel(brief, units) {
  if (brief.theme === "works") return { town: null, made: buildWorks(brief, units) }; // rooms, pits and gates drawn by hand
  if (brief.rows) {
    const { town, made } = makeRoute(brief, units);
    return { town, made: withClosedEdges(made) };
  }
  const town = brief.theme === "port" ? makePort(brief) : makeTown(brief); // a container port, or houses
  const { nav, ...made } = placeFights(brief, town, units);
  return { town, made: withClosedEdges(made) };
}
