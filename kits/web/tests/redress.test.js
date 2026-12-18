import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { makeNav, solidsOf, segDistance } from "../shooter/map.js";
import { redress, SCENERY } from "../shooter/level/redress.js";
import example from "../specs/shooter.json";

// an older hand-made map: low cover with no kind, two walls, ruins, one road
const before = example;
const after = redress(before, 1);
const cover = (g) => g.map.cover;

describe("dressing a hand-made map", () => {
  it("keeps every piece of cover where it was, only its look changes; the only new pieces close the road off the map", () => {
    const extra = cover(after).slice(cover(before).length);
    expect(extra.length).toBeGreaterThan(0); // the street comes in from off the map behind the player
    for (const [ax, , bx] of extra) expect(Math.max(ax, bx)).toBeLessThan(before.map.size[0] + 1.5);
    cover(before).forEach((c, i) => expect(cover(after)[i].slice(0, 4)).toEqual(c.slice(0, 4)));
    cover(before).forEach((c, i) => { if (c[4] && c[4] !== "low") expect(cover(after)[i][4]).toBe(c[4]); }); // walls stay walls
  });

  it("turns the plain low cover into a mix, some barriers kept", () => {
    const kinds = cover(after).slice(0, cover(before).length).filter((c, i) => !cover(before)[i][4] || cover(before)[i][4] === "low").map((c) => c[4] ?? "low");
    expect(new Set(kinds).size).toBeGreaterThanOrEqual(4);
    expect(kinds.filter((k) => k === "low").length).toBeGreaterThanOrEqual(Math.floor(kinds.length / 5));
    for (const k of kinds) expect(["low", "sandbag", "car", "crate", "rubble"]).toContain(k);
  });

  it("does not change the original", () => {
    expect(before).toEqual(JSON.parse(readFileSync(new URL("../specs/shooter.json", import.meta.url))));
  });

  it("is the same every time", () => {
    expect(redress(before, 1)).toEqual(after);
  });

  it("puts scenery on open ground: off the road, clear of cover and of everything one walks to", () => {
    const props = after.map.props;
    expect(props.length).toBeGreaterThanOrEqual(6);
    for (const p of props) expect(SCENERY).toContain(p.kind);
    expect(props.filter((p) => p.kind === "barrel").length).toBeGreaterThan(props.filter((p) => p.kind === "barrel" && props.every((q) => q === p || Math.hypot(q.at[0] - p.at[0], q.at[1] - p.at[1]) > 1)).length); // drums stand in groups
    const [x0, y0, x1, y1] = after.map.size;
    const keep = [after.player.at, after.exit, ...(after.supplies ?? []), ...(after.pickups ?? []).map((p) => p.at), ...after.fights.flatMap((f) => f.groups.map((g) => g.at))];
    for (const { at: [x, y], r } of props) {
      expect(x > x0 + 1 && x < x1 - 1 && y > y0 + 1 && y < y1 - 1).toBe(true);
      for (const [ax, ay, bx, by] of cover(after)) expect(segDistance(ax, ay, bx, by, x, y).d).toBeGreaterThan(r + 2);
      for (const road of Object.values(after.map.roads)) for (let i = 1; i < road.length; i++) expect(segDistance(...road[i - 1], ...road[i], x, y).d).toBeGreaterThan(r + 3);
      for (const [kx, ky] of keep) expect(Math.hypot(kx - x, ky - y)).toBeGreaterThan(r + 3);
    }
  });

  it("scenery is solid, and every place one must reach is still reached", () => {
    const solids = solidsOf(after.map);
    expect(solids.rounds.length).toBe(solidsOf(before.map).rounds.length + after.map.props.filter((p) => p.r).length);
    const reach = makeNav(solids, 0.45).region(...after.player.at);
    for (const p of [after.exit, ...(after.supplies ?? []), ...(after.pickups ?? []).map((q) => q.at), ...after.fights.flatMap((f) => f.groups.map((g) => g.at))]) expect(reach(p[0], p[1])).toBe(true);
  });
});

describe("dressing closes a road that runs off the map", () => {
  it("puts a barricade across the road where it leaves the map, as cover", async () => {
    const { closeEdges } = await import("../shooter/level/edges.js");
    const g = structuredClone(example);
    g.map.roads = { street: [[g.map.size[0] - 8, g.player.at[1]], [g.map.size[2] - 4, g.player.at[1]]] };
    g.exit = [g.map.size[2] - 4, g.player.at[1], 3];
    const out = redress(g, 1);
    const { cover } = closeEdges(g.map, g.exit);
    expect(cover.length).toBeGreaterThan(0);
    for (const c of cover) expect(out.map.cover).toContainEqual(c);
  });
});
