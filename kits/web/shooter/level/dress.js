// Dressing a town: every prop is put where something in the town explains it, and says why (`why`).
// Rubble lies where a wall came down, a crater where a car burnt, wire in front of a gun pit, ammunition behind
// it, stores by a warehouse door, drums by the fuel tanks, power poles and lamps along the pavements.
// Nothing is put in a doorway or a cross street. Solid things are map.cover segments; the rest, map.town.props.
// See docs/guides/20-level-layout.md ("摆放规则").
import { CROSS, ROAD, STREET } from "./sizes.js";

const OUT = { n: [0, 1], s: [0, -1], w: [-1, 0], e: [1, 0] };
const DOOR_CLEAR = 1.6; // nothing within this of a doorway's middle
const POLE_EVERY = 26;
const LAMP_EVERY = 18;
const r2 = (v) => Math.round(v * 100) / 100;

function seg(x, y, yaw, len, kind) {
  const [dx, dy] = [(Math.cos(yaw) * len) / 2, (Math.sin(yaw) * len) / 2];
  return [r2(x - dx), r2(y - dy), r2(x + dx), r2(y + dy), kind];
}

/** Everywhere a doorway or breach opens, with which way it faces. */
function doorways(town) {
  return town.buildings.flatMap((b) => b.doors.map(([x, y, side, kind, wide]) => ({ x, y, side, kind, wide })));
}

function makeRules(town, zones, rnd) {
  const doors = doorways(town);
  const crossX = zones.slice(1).map((z) => z.x0);
  const clear = (x, y, room = DOOR_CLEAR) => doors.every((d) => Math.hypot(d.x - x, d.y - y) > room) && crossX.every((cx) => Math.abs(cx - x) > CROSS + 0.8);
  const props = [];
  const cover = [];
  const put = (kind, x, y, why, extra = {}) => props.push({ kind, at: [r2(x), r2(y)], why, ...extra });
  const solid = (s, why) => {
    const [ax, ay, bx, by] = s;
    if (!clear(ax, ay) || !clear(bx, by) || !clear((ax + bx) / 2, (ay + by) / 2)) return false;
    cover.push(s);
    props.push({ kind: s[4], at: [r2((ax + bx) / 2), r2((ay + by) / 2)], yaw: r2(Math.atan2(by - ay, bx - ax)), why, solid: true });
    return true;
  };
  const debris = (x0, y0, x1, y1, n, why) => {
    for (let k = 0; k < n; k++) put("debris", x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0), why, { yaw: r2(rnd() * Math.PI) });
  };
  return { doors, clear, props, cover, put, solid, debris };
}

/** Rubble: beside each breach (outside, so the hole stays open), inside ruins, on empty lots. */
function rubble(town, k, rnd) {
  for (const d of k.doors.filter((d) => d.kind === "breach")) {
    const [nx, ny] = OUT[d.side];
    const along = Math.atan2(nx, -ny); // the wall's direction
    const side = rnd() < 0.5 ? 1 : -1;
    const off = d.wide / 2 + 1.1;
    const [x, y] = [d.x + nx * 1.1 + Math.cos(along) * off * side, d.y + ny * 1.1 + Math.sin(along) * off * side];
    k.solid(seg(x, y, along + (rnd() - 0.5) * 0.4, 1.6, "rubble"), "fell out of the breach");
    k.debris(d.x - 1.5 + nx * 1.5, d.y - 1.5 + ny * 1.5, d.x + 1.5 + nx * 1.5, d.y + 1.5 + ny * 1.5, 5, "fell out of the breach");
  }
  for (const b of town.buildings.filter((b) => b.state === "ruin")) {
    const [x0, y0, x1, y1] = b.foot;
    for (let n = 0, tries = 0; n < 2 && tries < 10; tries++) {
      const [x, y] = [x0 + 1.2 + rnd() * (x1 - x0 - 2.4), y0 + 1.2 + rnd() * (y1 - y0 - 2.4)];
      if (k.cover.some(([ax, ay, bx, by, kind]) => kind === "rubble" && Math.hypot((ax + bx) / 2 - x, (ay + by) / 2 - y) < 2.2)) continue; // heaps apart: no pockets
      if (k.solid(seg(x, y, rnd() * Math.PI, 1.6, "rubble"), "the roof and floors fell in")) n++;
    }
    k.debris(x0, y0, x1, y1, 8, "the roof and floors fell in");
  }
  for (const [x0, y0, x1, y1] of town.empty) {
    // heaps at the sides, a path down the middle to the back lane
    for (const x of [x0 + 1.4, x1 - 1.4]) if (x1 - x0 > 5.5) k.solid(seg(x, (y0 + y1) / 2 + (rnd() - 0.5) * 2, Math.PI / 2 + (rnd() - 0.5) * 0.5, 1.6, "rubble"), "a house came down here");
    k.debris(x0, y0, x1, y1, 10, "a house came down here");
  }
}

/** Power poles on one pavement, lamps on the other; a crater and scorch under every wreck. */
function street(town, zones, k, rnd) {
  for (const z of zones) {
    const [pn, ln] = [z.sy + STREET - 0.45, z.sy - STREET + 0.45];
    if (z.type !== "square") for (let x = z.x0 + 4 + rnd() * 6; x < z.x1 - 3; x += POLE_EVERY * (0.85 + rnd() * 0.3)) if (k.clear(x, pn, 1.3)) k.put("pole", x, pn, "power line along the street");
    for (let x = z.x0 + 3 + rnd() * 6; x < z.x1 - 3; x += LAMP_EVERY * (0.85 + rnd() * 0.3)) if (k.clear(x, ln, 1.3)) k.put("lamp", x, ln, "street lighting", { fallen: rnd() < (z.damage ?? 0.4) * 0.5 });
    const shelled = z.type === "square" ? 2 : Math.round((z.damage ?? 0.4) * 2 * rnd());
    for (let n = 0; n < shelled; n++) k.put("crater", z.x0 + 4 + rnd() * (z.x1 - z.x0 - 8), z.sy + (rnd() - 0.5) * 2 * ROAD, "shelling", { size: r2(1.2 + rnd() * 1.2) });
  }
  for (const [x, y, turn] of town.cars) {
    if (turn === 0) continue;
    k.put("crater", x + Math.cos(turn) * 1.5, y + Math.sin(turn) * 0.8, "the car was hit", { size: 1.8 });
    k.put("scorch", x, y, "the car burnt", { size: 3.2 });
  }
}

/** A gun pit: wire 3 m in front (west, where the enemy comes from), ammunition behind it. */
function checkpoint(town, k, rnd) {
  for (const [x, y] of town.pits) {
    // in front, wherever a door does not stop it: a little nearer or further, a little shorter
    [[3.2, 3], [4.2, 3], [2.6, 2.4], [5.2, 2.4], [6.2, 2.4], [7.2, 2.4], [3.2, 1.6], [8.2, 2]].some(([d, len]) => k.solid(seg(x - d, y, Math.PI / 2, len, "wire"), "wire in front of the gun pit"));
    k.solid(seg(x + 2.4, y + (rnd() - 0.5), Math.PI / 2, 1, "crate"), "ammunition for the gun pit");
  }
}

/** Stores stacked beside the warehouse door (not in it), drums by the fuel tanks. */
function yard(town, k, rnd) {
  for (const b of town.buildings.filter((b) => b.kind === "warehouse")) {
    const d = k.doors.find((d) => d.side === b.front && d.kind === "door") ?? k.doors.find((d) => d.side === b.front);
    if (!d) continue;
    const [nx, ny] = OUT[d.side];
    for (const s of [1, -1]) {
      const [x, y] = [d.x + s * (d.wide / 2 + 1.6), d.y + ny * 1.1];
      k.solid(seg(x, y, 0, 1.2, "crate"), "stores by the warehouse door");
      if (rnd() < 0.6) k.solid(seg(x + s * 1.5, y + ny * 0.2 + nx, 0, 1.2, "crate"), "stores by the warehouse door");
    }
  }
  for (const [x, y, r, kind] of town.rounds) {
    if (kind !== "tank") continue;
    for (let n = 0; n < 3; n++) {
      const a = rnd() * Math.PI * 2;
      k.put("barrel", x + Math.cos(a) * (r + 0.8), y + Math.sin(a) * (r + 0.8), "fuel drums by the tanks");
    }
  }
}

/** Add the dressing to a town (props and solid cover), in place. */
export function dressTown(town, zones, brief, rnd) {
  const k = makeRules(town, zones, rnd);
  rubble(town, k, rnd);
  street(town, zones, k, rnd);
  checkpoint(town, k, rnd);
  yard(town, k, rnd);
  const [X0, Y0, X1, Y1] = brief.size;
  const inside = (x, y) => x > X0 + 0.5 && x < X1 - 0.5 && y > Y0 + 0.5 && y < Y1 - 0.5;
  town.cover.push(...k.cover.filter(([ax, ay, bx, by]) => inside(ax, ay) && inside(bx, by)));
  town.props.push(...k.props.filter((p) => inside(...p.at)));
}
