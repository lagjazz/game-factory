// The fighting floor's shape: a circle (arena.radius, the plateau) or a rectangle (arena.bounds = [width, depth]
// in metres, centred on the origin — a street, a courtyard, a hall), or a chapter's walk (level.js walkOf: kind
// "walk"). Pure; the sim and the view both read it.
import { clampWalk, offWalk } from "./level.js";

/** @param {{radius?: number, bounds?: [number, number]}} arena */
export function arenaShape(arena) {
  if (Array.isArray(arena?.bounds)) return { kind: "rect", hw: arena.bounds[0] / 2, hd: arena.bounds[1] / 2 };
  return { kind: "circle", r: arena?.radius ?? 9 };
}

/** The point (x, y) pulled inside the floor, `margin` metres from its edge. */
export function clampInto(shape, x, y, margin) {
  if (shape.kind === "walk") return clampWalk(shape, x, y, margin);
  if (shape.kind === "rect") {
    const mx = shape.hw - margin;
    const my = shape.hd - margin;
    return [Math.max(-mx, Math.min(mx, x)), Math.max(-my, Math.min(my, y))];
  }
  const max = shape.r - margin;
  const r = Math.hypot(x, y);
  return r > max ? [(x * max) / r, (y * max) / r] : [x, y];
}

/** Has (x, y) gone more than `pad` metres past the floor's edge? */
export function isOutside(shape, x, y, pad) {
  if (shape.kind === "walk") return offWalk(shape, x, y) > pad;
  if (shape.kind === "rect") return Math.abs(x) > shape.hw + pad || Math.abs(y) > shape.hd + pad;
  return Math.hypot(x, y) > shape.r + pad;
}

/** Where enemy n of count starts: spread over the far (+y) side, 1.6 m in from the edge. */
export function spawnAt(shape, n, count) {
  const off = n - (count - 1) / 2;
  if (shape.kind === "rect") {
    const step = Math.min(1.8, ((shape.hw - 1.6) * 2) / Math.max(1, count - 1));
    const y = shape.hd - 1.6 - Math.abs(off) * 0.5;
    return [off * step, Math.max(0.5, y)];
  }
  const a = Math.PI / 2 + off * 0.55;
  const r = shape.r - 1.6;
  return [Math.cos(a) * r, Math.sin(a) * r];
}

/** The farthest floor point from the centre. */
export function reachOfArena(shape) {
  if (shape.kind === "walk") return 60; // a long chapter: no edge to speak of
  return shape.kind === "rect" ? Math.hypot(shape.hw, shape.hd) : shape.r;
}
