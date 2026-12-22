// The map seen straight from above as an SVG: streets, floors, walls by kind, the player's and the enemies'
// cover, the routes the check found into each fight. For looking at a layout before anything is modelled.
import { TALL } from "../map.js";

const PX = 8; // pixels per metre
const COLOR = { wall: "#3b342e", high: "#4a3f36", sill: "#8a7a68", ruin: "#9b8b77", low: "#a9a39a", car: "#4d6a8a", sandbag: "#a08a5a", planter: "#6c8a4a", rubble: "#9a8f80", crate: "#5d6a40", wire: "#c03050", fence: "#b0a080", hedge: "#3f7a34", grave: "#777", pew: "#7a5030", stall: "#c0503a", bank: "#30607a", solid: "#4a5136" };
const PROP = { crater: ["#4a4038", 0.6], scorch: ["#222", 0.5], pole: ["#5b4a3a", 0.25], lamp: ["#3d4044", 0.2], barrel: ["#8a4a2a", 0.35], debris: ["#9a8f80", 0.15], tree: ["#4f7a3a", 1.2] };
const ROUTE = ["#2fbf71", "#e0b030", "#c060d0"];

export function planSvg(game, report) {
  const [X0, Y0, X1, Y1] = game.map.size;
  const [w, h] = [(X1 - X0) * PX, (Y1 - Y0) * PX];
  const X = (x) => ((x - X0) * PX).toFixed(1);
  const Y = (y) => ((Y1 - y) * PX).toFixed(1);
  const rect = ([a, b, c, d], fill, extra = "") => `<rect x="${X(a)}" y="${Y(d)}" width="${((c - a) * PX).toFixed(1)}" height="${((d - b) * PX).toFixed(1)}" fill="${fill}" ${extra}/>`;
  const t = game.map.town ?? {};
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h + 40}" font-family="sans-serif" font-size="12">`, rect([X0, Y0, X1, Y1], "#c9c2b0")];
  for (const r of t.lanes ?? []) out.push(rect(r, "#b5ad9a"));
  for (const r of t.yards ?? []) out.push(rect(r, "#bdb7a0"));
  for (const r of t.plazas ?? []) out.push(rect(r, "#d8d2c2"));
  for (const r of t.lawns ?? []) out.push(rect(r, "#9db67c"));
  for (const r of t.paths ?? []) out.push(rect(r, "#d8d2c2"));
  for (const r of t.streets ?? []) out.push(rect(r, "#77736c"));
  for (const r of t.water ?? []) out.push(rect(r, "#6d9fb5"));
  for (const r of t.bridges ?? []) out.push(rect(r, "#9a948a"));
  for (const { at: [x, y], yaw, len, wide } of t.models ?? []) out.push(rect(Math.abs(Math.sin(yaw)) > 0.7 ? [x - wide / 2, y - len / 2, x + wide / 2, y + len / 2] : [x - len / 2, y - wide / 2, x + len / 2, y + wide / 2], "#7f8a5c"));
  for (const b of t.buildings ?? []) out.push(rect(b.foot, b.state === "ruin" ? "#c4b29a" : b.state === "breached" ? "#d9c7ab" : "#e6d6bb"));
  for (const [x, y, r] of t.rounds ?? []) out.push(`<circle cx="${X(x)}" cy="${Y(y)}" r="${r * PX}" fill="#6b655c"/>`);
  for (const p of t.props ?? []) {
    const [color, r] = PROP[p.kind] ?? [];
    if (color) out.push(`<circle cx="${X(p.at[0])}" cy="${Y(p.at[1])}" r="${((p.size ?? 1) * r * PX).toFixed(1)}" fill="${color}"/>`);
  }
  for (const [ax, ay, bx, by, kind = "low"] of game.map.cover) {
    const width = (TALL.has(kind) ? 0.55 : kind === "car" ? 1.8 : kind === "rubble" ? 1.1 : kind === "crate" ? 0.8 : 0.5) * PX;
    out.push(`<line x1="${X(ax)}" y1="${Y(ay)}" x2="${X(bx)}" y2="${Y(by)}" stroke="${COLOR[kind] ?? "#999"}" stroke-width="${width}" stroke-linecap="butt"/>`);
  }
  for (const [i, f] of (report?.fights ?? []).entries()) {
    const z = game.fights[i].zone;
    out.push(rect(z, "none", `stroke="#c03030" stroke-dasharray="8 6" stroke-width="2"`));
    out.push(`<text x="${+X(z[0]) + 6}" y="${+Y(z[3]) + 16}" fill="#801010">${f.name}: cover ${f.playerCover}, ways ${f.routes}, gap ${f.gap} m</text>`);
    f.ways.forEach((pts, k) => out.push(`<polyline points="${pts.map(([x, y]) => `${X(x)},${Y(y)}`).join(" ")}" fill="none" stroke="${ROUTE[k]}" stroke-width="2.5" ${k ? `stroke-dasharray="6 4" ` : ""}opacity="0.9"/>`));
  }
  for (const f of game.fights) for (const g of f.groups) out.push(`<circle cx="${X(g.at[0])}" cy="${Y(g.at[1])}" r="${game.units?.[g.unit]?.vehicle ? 10 : 5}" fill="#d02020" stroke="#fff"/>`);
  for (const s of game.supplies ?? []) out.push(`<rect x="${+X(s[0]) - 4}" y="${+Y(s[1]) - 4}" width="8" height="8" fill="#30c060"/>`);
  for (const a of game.pickups ?? []) out.push(`<rect x="${+X(a.at[0]) - 5}" y="${+Y(a.at[1]) - 3}" width="10" height="6" fill="#e0b020"/>`);
  out.push(`<circle cx="${X(game.player.at[0])}" cy="${Y(game.player.at[1])}" r="6" fill="#20a0ff" stroke="#fff"/>`);
  out.push(`<circle cx="${X(game.exit[0])}" cy="${Y(game.exit[1])}" r="${game.exit[2] * PX}" fill="none" stroke="#20d090" stroke-width="3"/>`);
  const verdict = report ? (report.ok ? "OK" : `${report.problems.length} problems`) : "";
  out.push(`<text x="8" y="${h + 26}" font-size="16" fill="#222">blue: player · red: enemies · green squares: supplies · yellow: weapon cases · lines: ways into each fight · ${verdict}</text>`);
  out.push("</svg>");
  return out.join("\n");
}
