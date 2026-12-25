// What is wrong with a scene, in words that say what to do. Pure: node check.mjs, the tests and a model that writes scenes use it.
import { PROPS } from "./props.js";

const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const toLine = (p, a, b) => { const d = [b[0] - a[0], b[1] - a[1]], t = Math.min(1, Math.max(0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1))); return Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t); };
const spot = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

export function faults(s) {
  const out = [], say = (t) => out.push(t);
  for (const k of ["roads", "fires", "walls", "posts", "columns", "trees", "people"]) if (!Array.isArray(s[k])) say(`"${k}" has to be a list`);
  if (out.length) return out;
  for (const [k, list] of [["fires", s.fires], ["posts", s.posts], ["columns", s.columns], ["trees", s.trees], ["people", s.people]]) list.forEach((q, i) => spot(q.at) || say(`${k}[${i}].at has to be [x, z]`));
  s.walls.forEach((w, i) => (spot(w.a) && spot(w.b) && spot(w.high)) || say(`walls[${i}] needs a: [x, z], b: [x, z], high: [left, right]`));
  s.roads.forEach((r, i) => (Array.isArray(r.points) && r.points.length > 1 && r.points.every(spot) && r.half > 0) || say(`roads[${i}] needs points: [[x, z], ...] (two or more) and half`));
  if (out.length) return out;
  for (const [k, most] of [["torn", 2], ["holes", 2], ["grass", 2], ["water", 2], ["snow", 1.2]]) if (s[k] !== undefined && !(s[k] >= 0 && s[k] <= most)) say(`${k} is ${s[k]}: 0 to ${most}`);
  for (const p of s.props ?? []) { if (!PROPS[p.what]) say(`props: "${p.what}" does not exist; there are: ${Object.keys(PROPS).join(", ")}`); else if (!spot(p.at)) say(`props ${p.what}: at has to be [x, z]`); }
  for (const g of s.grow ?? []) if (!["crystal", "mushroom", "basalt", "obelisk", "bell"].includes(g.kind)) say(`grow: kind "${g.kind}" does not exist: crystal, mushroom, basalt, obelisk`); else if (!g.at && !(g.scatter > 0)) say(`grow ${g.kind}: needs at: [x, z] or scatter: how many`);
  if (out.length) return out;
  if (s.people.length < 2) say("people: one hero and at least one foe");
  const hero = s.people[0]?.at ?? [0, 0], foes = s.people.slice(1).map((p) => p.at), mid = foes.length ? [0, 1].map((k) => foes.reduce((a, p) => a + p[k], 0) / foes.length) : [0, 0];
  for (const p of s.people) if (Math.abs(p.at[0]) > 12 || p.at[1] < -8 || p.at[1] > 5) say(`${p.who} at ${p.at} stands outside the picture: x -12 to 12, z -8 to 5`);
  if (s.fires.length < 3 || s.fires.length > 5) say(`${s.fires.length} fires: use 3 to 5. Fewer leave the picture dark, each more costs speed`);
  if (!s.fires.some((f) => far(f.at, mid) < 9)) say(`no fire near the foes (their middle is ${mid.map((v) => v.toFixed(1))}): put one within 4 to 8 m`);
  if (!s.fires.some((f) => far(f.at, hero) < 8)) say(`no fire near the hero at ${hero}: put one within 4 to 7 m`);
  if (s.walls.length && s.fires.some((f) => f.look !== "none") && !s.fires.some((f) => s.walls.some((w) => toLine(f.at, w.a, w.b) < 3.2) || s.posts.some((p) => far(f.at, p.at) < 3.2))) say("no fire lights a wall: put one 1.5 to 3 m in FRONT of a wall or post (larger z)");
  s.fires.forEach((f, i) => { if (!(f.power > 0 && f.power <= 1.5)) say(`fires[${i}].power is ${f.power}: 0.5 to 1.2`); for (const g of s.fires.slice(i + 1)) if (far(f.at, g.at) < 5) say(`fires at ${f.at} and ${g.at} are close together: spread them, dark between two lights is what makes depth`); });
  const solid = [...s.posts.map((p) => ({ n: "post", at: p.at, r: p.wide / 2 })), ...s.columns.map((c) => ({ n: "column", at: c.at, r: c.r * 1.6 })), ...s.trees.filter((t) => !t.near).map((t) => ({ n: "tree", at: t.at, r: t.r * 1.6 })), ...s.fires.filter((f) => f.look !== "none").map((f) => ({ n: "fire", at: f.at, r: 0.45 })), ...(s.props ?? []).filter((p) => PROPS[p.what].r).map((p) => ({ n: p.what, at: p.at, r: PROPS[p.what].r * 0.8 })), ...(s.grow ?? []).filter((g) => g.at && g.kind !== "mushroom").map((g) => ({ n: g.kind, at: g.at, r: (g.r ?? 0.5) * 0.7 }))];
  for (const p of s.people) {
    for (const q of solid) if (far(p.at, q.at) < q.r + 0.7) say(`${p.who} at ${p.at} stands inside a ${q.n} at ${q.at}`);
    if (s.walls.some((w) => toLine(p.at, w.a, w.b) < 0.9)) say(`${p.who} at ${p.at} stands in a wall`);
    if (Math.abs(p.at[0]) <= 12 && !s.roads.some((r) => r.points.slice(1).some((e, i) => toLine(p.at, r.points[i], e) < r.half))) say(`${p.who} at ${p.at} stands off the paving: lead a road through the fight`);
  }
  for (const q of solid) if (q.n !== "tree" && s.walls.some((w) => toLine(q.at, w.a, w.b) < q.r + 0.15) && q.n !== "post") say(`the ${q.n} at ${q.at} stands inside a wall: move it 1.5 m in front`);
  solid.forEach((a, i) => solid.slice(i + 1).forEach((b) => far(a.at, b.at) < a.r + b.r && say(`${a.n} and ${b.n} at ${a.at} are in each other`)));
  for (const w of s.walls) for (const e of [w.a, w.b]) if (e[1] > 3.5 && Math.abs(e[0]) < 14) { say(`the wall ${w.a} to ${w.b} stands between camera and fight: walls belong to z -12 to 0`); break; }
  for (const w of s.walls) if (Math.max(...w.high) > 4.5) say(`the wall ${w.a} to ${w.b} is ${Math.max(...w.high)} m high: ruins are 0.5 to 3.5 m`);
  for (const p of s.posts) if (p.at[1] > 1 && Math.abs(p.at[0]) < 13) say(`the post at ${p.at} hides the fight: z -12 to 0`);
  for (const t of s.trees) if (!t.near && t.at[1] > -6 && Math.abs(t.at[0]) < 13) say(`the tree at ${t.at} hides the fight: z below -8, or x beyond 14`);
  if (s.trees.filter((t) => t.near).length !== 1) say("exactly one tree with near: true, thin (r 0.2), around [7.6, 6.6] or [-6.5, 6.6]: the dark shape in front");
  if (s.walls.length + s.posts.length + s.columns.length + (s.props ?? []).length + (s.grow ?? []).filter((g) => g.at).length < 5) say("hardly anything built: 4 to 7 walls, 2 to 4 posts, 2 to 5 columns");
  const back = [-12, -4, 4, 12].filter((x) => ![...s.walls.flatMap((w) => [w.a, w.b, [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2]]), ...s.posts.map((p) => p.at), ...s.trees.map((t) => t.at), ...(s.props ?? []).map((p) => p.at), ...(s.grow ?? []).filter((g) => g.at).map((g) => g.at)].some((p) => Math.abs(p[0] - x) < 4.2 && p[1] < -5));
  if (back.length) say(`nothing stands at the back near x = ${back.join(", ")} (z -13 to -6): add a wall, a post or a tree`);
  return out;
}

/** The same for its colours: known names, three numbers, not many times stronger or weaker than what is known to work. */
export function lookFaults(usual, own, path = "look") {
  const out = [];
  for (const [k, v] of Object.entries(own ?? {})) {
    const at = `${path}.${k}`, u = usual[k];
    if (u === undefined) out.push(`${at} does not exist; there are: ${Object.keys(usual).join(", ")}`);
    else if (Array.isArray(u)) {
      if (!Array.isArray(v) || v.length !== u.length || !v.every(Number.isFinite)) out.push(`${at} has to be ${u.length} numbers like [${u}]`);
      else if (/fog\.colour|sky\.(above|below)|mist\.cold|water\.mirror/.test(at) && Math.max(...v) > 4 * Math.max(...u)) out.push(`${at} = [${v}] is far too bright for a night: its largest number is ${Math.max(...u)} usually, at most ${+(4 * Math.max(...u)).toFixed(3)}`);
      else if (/colour|stone|bark|ground|grass|warm|above|below|mirror|cold/.test(at) && v.some((q) => q < 0 || q > 1.6)) out.push(`${at}: colours are 0 to 1 (like [${u}]), not 0 to 255`);
    } else if (typeof u === "object") out.push(...lookFaults(u, v, at));
    else if (!Number.isFinite(v)) out.push(`${at} has to be a number like ${u}`);
    else if (v > u * 2.2 || v < u * 0.4) out.push(`${at} = ${v} is too far from ${u}: use ${+(u * 0.4).toFixed(3)} to ${+(u * 2.2).toFixed(3)}`);
  }
  return out;
}
