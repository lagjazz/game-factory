// Pictures of a works map worked out once, before play: how far each spot of floor is from a wall and from a pit, and what light
// the lamps throw where, with the shadows of walls. The view (worksview.js) paints with them, so a hall may have twenty lamps
// and cost what one costs. No three.js here. Do not edit: change game.json instead.
import { blockedAt } from "./map.js";

export const FINE = 4; // dots per metre of the distance picture
export const COARSE = 2; // and of the light
export const FAR = 4; // metres at which a distance counts as far

const inside = ([x0, y0, x1, y1], x, y) => x >= x0 && x < x1 && y >= y0 && y < y1;

/** Distances for every dot: {w, h, data: RGBA bytes}: R = from rock, G = from a pit (0..FAR metres), B = 255 on floor, A = 255. */
export function distancePicture(map) {
  const [X0, Y0, X1, Y1] = map.size;
  const [w, h] = [(X1 - X0) * FINE, (Y1 - Y0) * FINE];
  const kind = new Uint8Array(w * h); // 0 rock, 1 floor, 2 pit
  const fill = (rects, v) => {
    for (const [x0, y0, x1, y1] of rects) for (let j = (y0 - Y0) * FINE; j < (y1 - Y0) * FINE; j++) kind.fill(v, j * w + (x0 - X0) * FINE, j * w + (x1 - X0) * FINE);
  };
  fill(map.works.floors, 1);
  fill(map.works.pits.filter((p) => !p.drain).map((p) => p.at), 2);
  fill(map.works.pits.filter((p) => p.drain).map((p) => p.at), 1); // drained it is floor: its water is drawn over it
  const field = (v) => {
    const d = new Float32Array(w * h).fill(1e6);
    for (let i = 0; i < d.length; i++) if (kind[i] === v) d[i] = 0;
    const relax = (i, j, a, b, c) => {
      if (a < 0 || b < 0 || a >= w || b >= h) return;
      const t = d[b * w + a] + c;
      if (t < d[j * w + i]) d[j * w + i] = t;
    };
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) (relax(i, j, i - 1, j, 1), relax(i, j, i, j - 1, 1), relax(i, j, i - 1, j - 1, 1.414), relax(i, j, i + 1, j - 1, 1.414));
    for (let j = h - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) (relax(i, j, i + 1, j, 1), relax(i, j, i, j + 1, 1), relax(i, j, i + 1, j + 1, 1.414), relax(i, j, i - 1, j + 1, 1.414));
    return d;
  };
  const [rock, pit] = [field(0), field(2)];
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = Math.min(255, (rock[i] / FINE / FAR) * 255);
    data[i * 4 + 1] = Math.min(255, (pit[i] / FINE / FAR) * 255);
    data[i * 4 + 2] = kind[i] === 1 ? 255 : 0;
    data[i * 4 + 3] = 255;
  }
  return { w, h, data };
}

/** Where a look's lamps hang: spread over every room and hall about `every` metres apart: [{x, y, colour, r}]. */
export function lampsOf(map, look) {
  const { every, colour, mix } = look.lamp;
  if (!every) return [];
  const areas = map.works.rooms.map((r) => r.at);
  const out = [];
  const add = (x, y, c, r) => {
    if (map.works.floors.some((f) => inside(f, x, y)) && out.every((l) => Math.hypot(l.x - x, l.y - y) > every * 0.6)) out.push({ x, y, colour: c, r });
  };
  const over = ([x0, y0, x1, y1]) => {
    const [nx, ny] = [Math.max(1, Math.round((x1 - x0) / every)), Math.max(1, Math.round((y1 - y0) / every))];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) add(x0 + ((i + 0.5) / nx) * (x1 - x0), y0 + ((j + 0.5) / ny) * (y1 - y0), mix && (i + j + out.length) % 3 === 0 ? mix : colour, every * 0.95);
  };
  areas.forEach(over);
  map.works.floors.filter(([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0) > 24).forEach(over);
  return out;
}

/** The lamps' light on the floor: {w, h, data: RGBA bytes} (255 = `top`), each lamp's shadow cast by what is tall. */
export function lightPicture(map, solids, lamps, top = 2) {
  const [X0, Y0, X1, Y1] = map.size;
  const [w, h] = [(X1 - X0) * COARSE, (Y1 - Y0) * COARSE];
  const sum = new Float32Array(w * h * 3);
  for (const l of lamps) {
    const near = { ...solids, walls: solids.walls.filter((s) => s.top > 2 && Math.min(s.ax, s.bx) < l.x + l.r && Math.max(s.ax, s.bx) > l.x - l.r && Math.min(s.ay, s.by) < l.y + l.r && Math.max(s.ay, s.by) > l.y - l.r), rounds: [] };
    for (let j = Math.max(0, Math.floor((l.y - l.r - Y0) * COARSE)); j < Math.min(h, (l.y + l.r - Y0) * COARSE); j++) for (let i = Math.max(0, Math.floor((l.x - l.r - X0) * COARSE)); i < Math.min(w, (l.x + l.r - X0) * COARSE); i++) {
      const [x, y] = [X0 + (i + 0.5) / COARSE, Y0 + (j + 0.5) / COARSE];
      const d = Math.hypot(x - l.x, y - l.y) / l.r;
      if (d >= 1) continue;
      const lit = (1 - d * d) ** 2 * (blockedAt(near, l.x, l.y, 1.6, x, y, 1.6) ? 0.12 : 1);
      for (let c = 0; c < 3; c++) sum[(j * w + i) * 3 + c] += lit * l.colour[c];
    }
  }
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.min(255, (sum[i * 3 + c] / top) * 255);
    data[i * 4 + 3] = 255;
  }
  return { w, h, data };
}
