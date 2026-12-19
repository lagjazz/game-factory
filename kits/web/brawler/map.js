// The chapter's map in the HUD (game.json "level"): a small map in the corner with the walkable ground, the route,
// the fights ahead and who is where, and an arrow at the screen's edge toward the next fight while exploring.

const SIZE = 168; // css pixels of the map square
const PAD = 8;

/** The bounding box of every walk piece and the route, in metres. */
function boundsOf(level) {
  const xs = [];
  const ys = [];
  const add = (x, y, r = 0) => {
    xs.push(x - r, x + r);
    ys.push(y - r, y + r);
  };
  for (const q of level.route) add(q[0], q[1], 4);
  for (const w of level.walk ?? []) {
    if (w.circle) add(w.circle[0], w.circle[1], w.r);
    if (w.rect) (add(w.rect[0], w.rect[1]), add(w.rect[2], w.rect[3]));
    if (w.path) for (const q of w.path) add(q[0], q[1], w.width / 2);
  }
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

export class ChapterMap {
  constructor(root, level) {
    this.level = level;
    const b = boundsOf(level);
    this.scale = (SIZE - PAD * 2) / Math.max(b.x1 - b.x0, b.y1 - b.y0, 1);
    this.ox = PAD + ((SIZE - PAD * 2) - (b.x1 - b.x0) * this.scale) / 2 - b.x0 * this.scale;
    this.oy = PAD + ((SIZE - PAD * 2) - (b.y1 - b.y0) * this.scale) / 2 + b.y1 * this.scale; // +y north is up
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    this.canvas = Object.assign(document.createElement("canvas"), { className: "bw-map", width: SIZE * dpr, height: SIZE * dpr });
    this.ctx = this.canvas.getContext("2d");
    this.ctx.scale(dpr, dpr);
    this.base = this.drawBase(dpr);
    this.arrow = Object.assign(document.createElement("div"), { className: "bw-arrow", hidden: true });
    this.arrow.innerHTML = "<i></i><span></span>";
    root.append(this.canvas, this.arrow);
  }

  px(x, y) {
    return [this.ox + x * this.scale, this.oy - y * this.scale];
  }

  /** The ground and the route, drawn once. */
  drawBase(dpr) {
    const c = Object.assign(document.createElement("canvas"), { width: SIZE * dpr, height: SIZE * dpr });
    const g = c.getContext("2d");
    g.scale(dpr, dpr);
    g.fillStyle = "rgba(8,10,16,0.62)";
    g.fillRect(0, 0, SIZE, SIZE);
    g.fillStyle = g.strokeStyle = "rgba(190,200,215,0.32)";
    g.lineCap = g.lineJoin = "round";
    const lane = (pts, width) => {
      g.lineWidth = width * this.scale;
      g.beginPath();
      pts.forEach((q, i) => g[i ? "lineTo" : "moveTo"](...this.px(q[0], q[1])));
      g.stroke();
    };
    for (const w of this.level.walk ?? [{ route: true, width: 8 }]) {
      if (w.route) lane(this.level.route, w.width);
      else if (w.path) lane(w.path, w.width);
      else if (w.circle) {
        g.beginPath();
        g.arc(...this.px(w.circle[0], w.circle[1]), w.r * this.scale, 0, Math.PI * 2);
        g.fill();
      } else if (w.rect) {
        const [ax, ay] = this.px(w.rect[0], w.rect[1]);
        const [bx, by] = this.px(w.rect[2], w.rect[3]);
        g.fillRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
      }
    }
    g.strokeStyle = "rgba(255,214,120,0.55)";
    g.setLineDash([3, 3]);
    lane(this.level.route, 0.6 / this.scale);
    return c;
  }

  /** Every frame: fights ahead, foes, the hero, and the arrow toward the next fight. */
  update(sim, view) {
    const g = this.ctx;
    g.clearRect(0, 0, SIZE, SIZE);
    g.drawImage(this.base, 0, 0, SIZE, SIZE);
    this.level.encounters.forEach((enc, i) => {
      if (i < sim.wave) return;
      const [x, y] = this.px(enc.at[0], enc.at[1]);
      g.fillStyle = enc.boss ? "#ff5a3a" : i === sim.wave ? "#ffd46a" : "rgba(255,212,106,0.5)";
      g.beginPath();
      g.arc(x, y, enc.boss ? 5 : 3.5, 0, Math.PI * 2);
      g.fill();
    });
    for (const f of sim.fighters) {
      if (f.state === "ko") continue;
      const [x, y] = this.px(f.x, f.y);
      g.fillStyle = f.team === "player" ? "#9ff0ff" : "#ff7a6a";
      g.beginPath();
      if (f.team === "player") {
        const a = -f.yaw;
        g.moveTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
        g.lineTo(x + Math.cos(a + 2.5) * 4, y + Math.sin(a + 2.5) * 4);
        g.lineTo(x + Math.cos(a - 2.5) * 4, y + Math.sin(a - 2.5) * 4);
      } else g.arc(x, y, 2.2, 0, Math.PI * 2);
      g.fill();
    }
    this.pointTo(sim, view);
  }

  /** While exploring, an arrow at the screen's edge toward the next fight (hidden once it is on screen). */
  pointTo(sim, view) {
    const enc = this.level.encounters[sim.wave];
    const p = sim.player;
    if (sim.phase !== "explore" || !enc || sim.state !== "fight") return void (this.arrow.hidden = true);
    const at = view.project(enc.at[0], enc.at[1], 0.5);
    const w = innerWidth;
    const h = innerHeight;
    const m = 70;
    const onScreen = at.x > m && at.x < w - m && at.y > m && at.y < h - m;
    const dist = Math.hypot(enc.at[0] - p.x, enc.at[1] - p.y);
    this.arrow.hidden = false;
    this.arrow.classList.toggle("near", onScreen);
    const me = view.project(p.x, p.y, 1);
    const [tx, ty] = [at.x, at.y];
    const a = Math.atan2(ty - me.y, tx - me.x);
    // on the screen's edge along the line from the hero toward the fight, or above the fight itself when visible
    const k = Math.min((w / 2 - m) / Math.abs(Math.cos(a) || 1e-6), (h / 2 - m) / Math.abs(Math.sin(a) || 1e-6));
    const x = onScreen ? tx : w / 2 + Math.cos(a) * k;
    const y = onScreen ? ty - 40 : h / 2 + Math.sin(a) * k;
    this.arrow.style.transform = `translate(${x}px, ${y}px)`;
    this.arrow.firstChild.style.transform = `rotate(${onScreen ? 90 : (a * 180) / Math.PI}deg)`;
    this.arrow.lastChild.textContent = `${enc.name ?? "Fight"} · ${Math.round(dist)} m`;
  }
}
