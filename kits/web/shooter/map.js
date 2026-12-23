// What stands on a shooter map and what it stops: ruins, woods and walls stop everything, low cover
// (sandbags, barriers) stops bullets that pass below its top. Paths for the computer's soldiers.
// Game coordinates in metres: x to the right, y up the screen (north). Do not edit: change game.json instead.

export const LOW = 1.05; // top of low cover
export const HIGH = 2.8;
export const THICK = 0.55; // cover is this thick
export const RUIN_FILL = 0.8; // a ruin stops what is inside this share of its circle
const GRID = 0.5;
// kinds of cover (the fifth value of a map.cover segment). Tall ones stop everything; the rest stop what passes
// below LOW: a sill is the wall under a window, a ruin a wall knocked down to knee height.
// A hedge, a gravestone, a pew, a market stall: low cover. "solid": tall, drawn by the model laid over it (town.models).
// Wire and a river's bank stop nobody's bullets, only their feet: it is no cover. A fence is a garden wall, waist high.
export const TALL = new Set(["high", "wall", "container", "solid", "gate"]);
export const KINDS = ["low", "high", "wall", "sill", "ruin", "car", "sandbag", "planter", "rubble", "crate", "wire", "fence", "container", "hedge", "grave", "pew", "stall", "bank", "solid", "bulwark", "gate"];
export const topOf = (kind) => (TALL.has(kind) ? HIGH : kind === "wire" || kind === "bank" ? 0 : LOW);

/** Distance from (px, py) to the segment a-b, and where along it (0..1). */
export function segDistance(ax, ay, bx, by, px, py) {
  const [dx, dy] = [bx - ax, by - ay];
  const len2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return { d: Math.hypot(ax + dx * t - px, ay + dy * t - py), t };
}

/** Where segment p-q first meets segment a-b widened by `half` (as a fraction along p-q), or null. */
export function crossAt(px, py, qx, qy, ax, ay, bx, by, half = 0) {
  const [rx, ry, sx, sy] = [qx - px, qy - py, bx - ax, by - ay];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) > 1e-9) {
    const t = ((ax - px) * sy - (ay - py) * sx) / den;
    const u = ((ax - px) * ry - (ay - py) * rx) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return t;
  }
  if (half <= 0) return null;
  // the line passes close to the wall without crossing it: the thickness still stops it
  const len = Math.hypot(rx, ry) || 1e-9;
  let best = null;
  for (const [cx, cy] of [[ax, ay], [bx, by]]) {
    const t = circleAt(px, py, qx, qy, cx, cy, half);
    if (t !== null && (best === null || t < best)) best = t;
  }
  for (const s of [1, -1]) {
    const n = Math.hypot(sx, sy) || 1e-9;
    const [ox, oy] = [(-sy / n) * half * s, (sx / n) * half * s];
    const t = crossAt(px, py, qx, qy, ax + ox, ay + oy, bx + ox, by + oy);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best !== null && best * len >= 0 ? best : null;
}

/** Where segment p-q first enters the circle (cx, cy, r), as a fraction along p-q, or null. 0 if it starts inside. */
export function circleAt(px, py, qx, qy, cx, cy, r) {
  const [dx, dy] = [qx - px, qy - py];
  const [fx, fy] = [px - cx, py - cy];
  const a = dx * dx + dy * dy || 1e-9;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : null;
}

/** A wall's bounds [x0, y0, x1, y1], kept on it: a quick no before the exact test, on a map of hundreds of walls. */
const boxOf = (w) => (w.box ??= [Math.min(w.ax, w.bx), Math.min(w.ay, w.by), Math.max(w.ax, w.bx), Math.max(w.ay, w.by)]);
/** True when the segment p-q, widened by m, cannot touch wall w. */
export const apart = (w, px, py, qx, qy, m) => {
  const b = boxOf(w);
  return Math.max(px, qx) < b[0] - m || Math.min(px, qx) > b[2] + m || Math.max(py, qy) < b[1] - m || Math.min(py, qy) > b[3] + m;
};

/**
 * Everything solid on the map, from game.map. In works (map.works, level/works.js) a gate is a wall with its `gate`, and the
 * bank of water that can be drained one with its `drain`; shut(gate) and wet(id) say which stand now (all, if left out).
 */
export function solidsOf(map, { shut = () => true, wet = () => true, open = false } = {}) {
  const walls = (map.cover ?? []).map(([ax, ay, bx, by, kind = "low"], i) => ({ id: i, ax, ay, bx, by, kind, top: topOf(kind), low: topOf(kind) === LOW }));
  if (map.works && !open) {
    for (const gate of map.works.gates) if (shut(gate)) walls.push({ id: walls.length, ax: gate.line[0], ay: gate.line[1], bx: gate.line[2], by: gate.line[3], kind: "gate", top: HIGH, low: false, gate: gate.id });
    for (const { id, wall: [ax, ay, bx, by] } of map.works.banks) if (wet(id)) walls.push({ id: walls.length, ax, ay, bx, by, kind: "bank", top: 0, low: false, drain: id });
  }
  const rounds = [
    ...(map.town?.rounds ?? []).map(([x, y, r]) => ({ x, y, r })),
    ...(map.ruins ?? []).map(([x, y, r]) => ({ x, y, r: r * RUIN_FILL })),
    ...(map.woods ?? []).map(([x, y, r]) => ({ x, y, r: r * 0.75 })),
    ...(map.rocks ?? []).map(([x, y, r]) => ({ x, y, r })),
    ...(map.town ? [] : (map.props ?? []).filter((p) => p.r).map(({ at: [x, y], r }) => ({ x, y, r }))), // scenery on a hand-made map (gf map-dress)
  ];
  return { walls, rounds, size: map.size };
}

/**
 * The first thing a shot from p (height hp) towards q (height hq) runs into.
 * Low cover stops it only where the shot is below the cover's top there.
 * Returns {t, wall} or {t, round} or null; t is the fraction along p-q.
 */
export function blockedAt(solids, px, py, hp, qx, qy, hq, skip = null) {
  let best = null;
  for (const w of solids.walls) {
    if (w === skip || apart(w, px, py, qx, qy, THICK)) continue;
    const t = crossAt(px, py, qx, qy, w.ax, w.ay, w.bx, w.by, THICK / 2);
    if (t === null || (best && t >= best.t)) continue;
    if (hp + (hq - hp) * t < w.top) best = { t, wall: w };
  }
  for (const c of solids.rounds) {
    const t = circleAt(px, py, qx, qy, c.x, c.y, c.r);
    if (t !== null && (!best || t < best.t)) best = { t, round: c };
  }
  return best;
}

/** Push a circle (x, y, r) out of everything solid. Returns the new [x, y]. */
export function pushOut(solids, x, y, r) {
  for (let pass = 0; pass < 2; pass++) {
    const need = r + THICK / 2;
    for (const w of solids.walls) {
      if (apart(w, x, y, x, y, need)) continue;
      const { d, t } = segDistance(w.ax, w.ay, w.bx, w.by, x, y);
      if (d >= need) continue;
      const [cx, cy] = [w.ax + (w.bx - w.ax) * t, w.ay + (w.by - w.ay) * t];
      const [nx, ny] = d > 1e-6 ? [(x - cx) / d, (y - cy) / d] : [-(w.by - w.ay), w.bx - w.ax].map((v) => v / (Math.hypot(w.bx - w.ax, w.by - w.ay) || 1));
      x = cx + nx * need;
      y = cy + ny * need;
    }
    for (const c of solids.rounds) {
      const d = Math.hypot(x - c.x, y - c.y);
      const need = r + c.r;
      if (d >= need) continue;
      const [nx, ny] = d > 1e-6 ? [(x - c.x) / d, (y - c.y) / d] : [1, 0];
      x = c.x + nx * need;
      y = c.y + ny * need;
    }
    const [x0, y0, x1, y1] = solids.size;
    x = Math.max(x0 + r, Math.min(x1 - r, x));
    y = Math.max(y0 + r, Math.min(y1 - r, y));
  }
  return [x, y];
}

/** True when nothing solid stands between a and b for a body of radius r walking it. */
export function walkable(solids, ax, ay, bx, by, r) {
  for (const w of solids.walls) if (!apart(w, ax, ay, bx, by, THICK + r) && crossAt(ax, ay, bx, by, w.ax, w.ay, w.bx, w.by, THICK / 2 + r) !== null) return false;
  for (const c of solids.rounds) if (circleAt(ax, ay, bx, by, c.x, c.y, c.r + r) !== null) return false;
  return true;
}

/** Places to hide: both sides of every wall, every metre or so, and round the ruins. */
export function coverSpots(solids, r = 0.45) {
  const out = [];
  for (const w of solids.walls) {
    if (w.top <= 0) continue; // wire: no cover behind it
    const len = Math.hypot(w.bx - w.ax, w.by - w.ay);
    const [ux, uy] = [(w.bx - w.ax) / len, (w.by - w.ay) / len];
    const off = THICK / 2 + r + 0.12;
    const n = Math.max(1, Math.round(len / 1.3));
    for (let i = 0; i < n; i++) {
      const along = (i + 0.5) / n;
      const [x, y] = [w.ax + (w.bx - w.ax) * along, w.ay + (w.by - w.ay) * along];
      for (const s of [1, -1]) out.push({ x: x - uy * off * s, y: y + ux * off * s, wall: w, nx: -uy * s, ny: ux * s });
    }
  }
  for (const c of solids.rounds) {
    const n = Math.max(6, Math.round((2 * Math.PI * c.r) / 2));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      out.push({ x: c.x + Math.cos(a) * (c.r + r + 0.15), y: c.y + Math.sin(a) * (c.r + r + 0.15), round: c, nx: Math.cos(a), ny: Math.sin(a) });
    }
  }
  const [x0, y0, x1, y1] = solids.size;
  return out.filter((s) => s.x > x0 + r && s.x < x1 - r && s.y > y0 + r && s.y < y1 - r && pushOut(solids, s.x, s.y, r).every((v, i) => Math.abs(v - [s.x, s.y][i]) < 0.05));
}

const BUCKET = 4;
/** Only what is near (x, y): solids sorted into 4 m squares, so a big map is quick to test cell by cell. */
function buckets(solids, r) {
  const [x0, y0, x1, y1] = solids.size;
  const [w, h] = [Math.ceil((x1 - x0) / BUCKET) + 1, Math.ceil((y1 - y0) / BUCKET) + 1];
  const cells = Array.from({ length: w * h }, () => ({ walls: [], rounds: [], size: solids.size }));
  const put = (a, b, c, d, list, item) => {
    for (let j = Math.max(0, Math.floor((b - y0) / BUCKET)); j <= Math.min(h - 1, Math.floor((d - y0) / BUCKET)); j++)
      for (let i = Math.max(0, Math.floor((a - x0) / BUCKET)); i <= Math.min(w - 1, Math.floor((c - x0) / BUCKET)); i++) cells[j * w + i][list].push(item);
  };
  const m = r + THICK;
  for (const wl of solids.walls) put(Math.min(wl.ax, wl.bx) - m, Math.min(wl.ay, wl.by) - m, Math.max(wl.ax, wl.bx) + m, Math.max(wl.ay, wl.by) + m, "walls", wl);
  for (const c of solids.rounds) put(c.x - c.r - r, c.y - c.r - r, c.x + c.r + r, c.y + c.r + r, "rounds", c);
  return (x, y) => cells[Math.max(0, Math.min(h - 1, Math.floor((y - y0) / BUCKET))) * w + Math.max(0, Math.min(w - 1, Math.floor((x - x0) / BUCKET)))];
}

/** A grid for walking round things: A* on half metres, then straightened. */
export function makeNav(first, r = 0.45) {
  let solids = first;
  const [x0, y0, x1, y1] = solids.size;
  const [w, h] = [Math.ceil((x1 - x0) / GRID), Math.ceil((y1 - y0) / GRID)];
  const open = new Uint8Array(w * h);
  let near = buckets(solids, r + 0.05);
  const look = (i0, j0, i1, j1) => {
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      const [x, y] = [x0 + (i + 0.5) * GRID, y0 + (j + 0.5) * GRID];
      const [px, py] = pushOut(near(x, y), x, y, r + 0.05);
      open[j * w + i] = Math.hypot(px - x, py - y) < GRID / 2 ? 1 : 0; // one fits somewhere in the cell: a 2 m doorway is never missed
    }
  };
  look(0, 0, w, h);
  /** Something was opened or shut inside [x0, y0, x1, y1]: look at the squares round it again, and only at them. */
  const update = (now, [ax, ay, bx, by]) => {
    solids = now;
    near = buckets(solids, r + 0.05);
    const m = r + THICK + GRID;
    const [i0, j0] = cellOf(ax - m, ay - m);
    const [i1, j1] = cellOf(bx + m, by + m);
    look(i0, j0, i1 + 1, j1 + 1);
  };
  const cellOf = (x, y) => [Math.max(0, Math.min(w - 1, Math.floor((x - x0) / GRID))), Math.max(0, Math.min(h - 1, Math.floor((y - y0) / GRID)))];
  const centre = (i, j) => [x0 + (i + 0.5) * GRID, y0 + (j + 0.5) * GRID];
  /** The open square nearest to (x, y) with no wall between: one pressed against cover is not on its other side. */
  const squareOf = (x, y) => {
    const [i, j] = cellOf(x, y);
    if (open[j * w + i]) return [i, j];
    const list = [];
    for (let b = Math.max(0, j - 3); b <= Math.min(h - 1, j + 3); b++) for (let a = Math.max(0, i - 3); a <= Math.min(w - 1, i + 3); a++) {
      if (open[b * w + a]) list.push([Math.hypot(centre(a, b)[0] - x, centre(a, b)[1] - y), a, b]);
    }
    list.sort((p, q) => p[0] - q[0]);
    const near1 = list.find(([, a, b]) => walkable(solids, x, y, ...centre(a, b), 0));
    return near1 ? near1.slice(1) : nearestOpen(i, j);
  };
  const nearestOpen = (i, j) => {
    for (let k = 0; k < 12; k++)
      for (let dj = -k; dj <= k; dj++)
        for (let di = -k; di <= k; di++) {
          const [a, b] = [i + di, j + dj];
          if (a >= 0 && b >= 0 && a < w && b < h && open[b * w + a]) return [a, b];
        }
    return null;
  };
  const costs = new Float32Array(w * h);
  const from = new Int32Array(w * h);
  const closed = new Uint8Array(w * h);
  /** Corner points from (ax, ay) to (bx, by), the last one (bx, by) itself; [] if there is no way. */
  function path(ax, ay, bx, by) {
    if (walkable(solids, ax, ay, bx, by, r)) return [[bx, by]];
    const s = squareOf(ax, ay);
    const g = squareOf(bx, by);
    if (!s || !g) return [];
    costs.fill(Infinity);
    closed.fill(0);
    from.fill(-1);
    const start = s[1] * w + s[0];
    const goal = g[1] * w + g[0];
    costs[start] = 0;
    const heap = [[0, start]];
    const push = (f, k) => {
      heap.push([f, k]);
      for (let i = heap.length - 1; i > 0; ) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ; ) {
          const [l, rr] = [i * 2 + 1, i * 2 + 2];
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (rr < heap.length && heap[rr][0] < heap[m][0]) m = rr;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    const [gi, gj] = g;
    let found = false;
    for (let n = 0; heap.length && n < w * h; ) {
      const [, k] = pop();
      if (closed[k]) continue; // a stale entry: does not count against the search
      closed[k] = 1;
      n++;
      if (k === goal) {
        found = true;
        break;
      }
      const [i, j] = [k % w, Math.floor(k / w)];
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const [a, b] = [i + di, j + dj];
          if (a < 0 || b < 0 || a >= w || b >= h || !open[b * w + a]) continue;
          if (di && dj && (!open[j * w + a] || !open[b * w + i])) continue; // no cutting corners
          const kk = b * w + a;
          const c = costs[k] + (di && dj ? 1.414 : 1);
          if (c >= costs[kk]) continue;
          costs[kk] = c;
          from[kk] = k;
          push(c + Math.hypot(a - gi, b - gj), kk);
        }
    }
    if (!found) return [];
    const cells = [];
    for (let k = goal; k !== -1; k = from[k]) cells.push(centre(k % w, Math.floor(k / w)));
    cells.reverse();
    cells.push([bx, by]);
    // straighten: from each corner, jump to the furthest point still in plain walking line
    const out = [];
    let [cx, cy] = [ax, ay];
    for (let i = 0; i < cells.length; ) {
      let j = cells.length - 1;
      while (j > i && !walkable(solids, cx, cy, cells[j][0], cells[j][1], r)) j--;
      out.push(cells[j]);
      [cx, cy] = cells[j];
      i = j + 1;
    }
    return out;
  }
  /** Every cell one can walk to from (x, y): a test (px, py) => true or false. */
  function region(x, y) {
    const seen = new Uint8Array(w * h);
    const s = squareOf(x, y);
    if (s) {
      const todo = [s[1] * w + s[0]];
      seen[todo[0]] = 1;
      while (todo.length) {
        const k = todo.pop();
        const [i, j] = [k % w, Math.floor(k / w)];
        for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
          const kk = b * w + a;
          if (a < 0 || b < 0 || a >= w || b >= h || seen[kk] || !open[kk]) continue;
          seen[kk] = 1;
          todo.push(kk);
        }
      }
    }
    // a soldier standing against a wall is in a closed cell: any reached cell next to his counts
    return (px, py) => {
      const [i, j] = cellOf(px, py);
      for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) if (seen[b * w + a]) return true;
      return false;
    };
  }
  return { path, region, update, open, w, h, cellOf, isOpen: (x, y) => open[cellOf(x, y)[1] * w + cellOf(x, y)[0]] === 1 };
}
