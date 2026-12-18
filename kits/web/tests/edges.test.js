import { describe, expect, it } from "vitest";
import { closeEdges, edgeOpenings } from "../shooter/level/edges.js";
import { makeRoute } from "../shooter/level/route.js";
import { makeTown } from "../shooter/level/town.js";
import { placeFights } from "../shooter/level/fights.js";
import { makeNav, segDistance, solidsOf } from "../shooter/map.js";
import { KINDS } from "../shooter/map.js";
import routeBrief from "../specs/level_route.json";
import streetBrief from "../specs/level.json";
import example from "../specs/shooter.json";

const routed = makeRoute(routeBrief, example.units).made;
const street = (() => {
  const town = makeTown(streetBrief);
  const { nav, ...made } = placeFights(streetBrief, town, example.units);
  return made;
})();

/** How much of an opening [side, a, b] the barricade pieces lying along it cover. */
function covered(cover, [side, a, b], size) {
  const [X0, Y0, X1, Y1] = size;
  const across = side === "w" || side === "e";
  const edge = { w: X0, e: X1, s: Y0, n: Y1 }[side];
  const spans = cover
    .filter(([ax, ay, bx, by]) => {
      const d = across ? Math.min(Math.abs(ax - edge), Math.abs(bx - edge)) : Math.min(Math.abs(ay - edge), Math.abs(by - edge));
      return d < 2.5;
    })
    .map(([ax, ay, bx, by]) => (across ? [Math.min(ay, by), Math.max(ay, by)] : [Math.min(ax, bx), Math.max(ax, bx)]))
    .map(([p, q]) => [Math.max(p, a), Math.min(q, b)])
    .filter(([p, q]) => q > p);
  return spans.reduce((s, [p, q]) => s + q - p, 0) / (b - a);
}

describe("roads that lead off the map", () => {
  for (const [name, made] of [["winding route", routed], ["one street", street]]) {
    describe(name, () => {
      const openings = edgeOpenings(made.map);
      const { cover, props } = closeEdges(made.map, made.exit);
      const nearExit = ([side, a, b]) => {
        const [X0, Y0, X1, Y1] = made.map.size;
        const mid = (a + b) / 2;
        const at = { w: [X0, mid], e: [X1, mid], s: [mid, Y0], n: [mid, Y1] }[side];
        return Math.hypot(at[0] - made.exit[0], at[1] - made.exit[1]) < 14;
      };

      it("finds the streets and lanes that run into the edge", () => {
        expect(openings.length).toBeGreaterThan(2);
        for (const [side, a, b] of openings) {
          expect(["n", "s", "w", "e"]).toContain(side);
          expect(b - a).toBeGreaterThan(1);
        }
      });

      it("blocks every one of them with something one can see, except where the exit is", () => {
        for (const o of openings.filter((o) => !nearExit(o))) expect(covered(cover, o, made.map.size)).toBeGreaterThan(0.75);
      });

      it("leaves the road on past the exit open", () => {
        const exitEnds = openings.filter(nearExit);
        for (const o of exitEnds) expect(covered(cover, o, made.map.size)).toBe(0);
      });

      it("builds the barricades from wrecks, sandbags, rubble and wire, inside the map", () => {
        const [X0, Y0, X1, Y1] = made.map.size;
        const kinds = new Set(cover.map((c) => c[4]));
        for (const k of kinds) expect(KINDS).toContain(k);
        expect(kinds.size).toBeGreaterThan(2);
        for (const [ax, ay, bx, by] of cover) for (const [x, y] of [[ax, ay], [bx, by]]) {
          expect(x).toBeGreaterThanOrEqual(X0);
          expect(x).toBeLessThanOrEqual(X1);
          expect(y).toBeGreaterThanOrEqual(Y0);
          expect(y).toBeLessThanOrEqual(Y1);
        }
        expect(props.length).toBe(cover.length);
        for (const p of props) expect(p.why).toMatch(/road/);
      });

      it("puts no barricade on anyone's starting place", () => {
        const starts = [made.player.at, ...made.allies.map((a) => a.at), ...made.fights.flatMap((f) => f.groups.map((g) => g.at))];
        for (const [ax, ay, bx, by] of cover) for (const [x, y] of starts) expect(segDistance(ax, ay, bx, by, x, y).d).toBeGreaterThan(1);
      });

      it("is the same for the same map", () => {
        expect(closeEdges(made.map, made.exit)).toEqual({ cover, props });
      });

      it("keeps the exit and the supplies in reach of the player", () => {
        const map = { ...made.map, cover: [...made.map.cover, ...cover] };
        const reach = makeNav(solidsOf(map), 0.45).region(...made.player.at);
        for (const [x, y] of [made.exit, ...made.supplies]) expect(reach(x, y)).toBe(true);
      });
    });
  }
});

describe("level-make closes the edges", () => {
  it("adds the barricades to the map's cover and props, leaving the input as it was", async () => {
    const { withClosedEdges } = await import("../shooter/level/edges.js");
    const before = JSON.stringify(routed);
    const out = withClosedEdges(routed);
    expect(JSON.stringify(routed)).toBe(before);
    const { cover, props } = closeEdges(routed.map, routed.exit);
    expect(out.map.cover).toEqual([...routed.map.cover, ...cover]);
    expect(out.map.town.props).toEqual([...routed.map.town.props, ...props]);
    expect(out.fights).toBe(routed.fights);
  });
});

describe("a hand-made map's road off the edge", () => {
  const map = { size: [-50, -12, 50, 12], roads: { street: [[-58, 0], [-30, 0], [-30, -6], [10, -6], [10, 4], [44, 4]] }, cover: [] };
  it("is an opening where the road crosses the edge, as wide as the road", () => {
    const o = edgeOpenings(map);
    expect(o).toEqual([["w", -3.5, 3.5]]);
  });
  it("gets a barricade unless the exit is there", () => {
    expect(closeEdges(map, [46, 4]).cover.length).toBeGreaterThan(0);
    expect(closeEdges(map, [-46, 0]).cover.length).toBe(0);
  });
});
