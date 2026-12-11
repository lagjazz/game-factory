// Where fighters can stand. Metres. x right, y into the screen / away, z up.

const GRAVITY = 32;

// 2D side view: solid ground columns, one-way platforms, pits.
export class SideWorld {
  constructor(level) {
    this.side = true;
    this.ground = level.ground.map(([x0, x1, top]) => ({ x0, x1, top }));
    this.platforms = (level.platforms ?? []).map(([x0, x1, top]) => ({ x0, x1, top }));
    this.x0 = Math.min(...this.ground.map((g) => g.x0));
    this.x1 = Math.max(...this.ground.map((g) => g.x1));
    this.killZ = Math.min(...this.ground.map((g) => g.top)) - 6;
  }
  groundAt(x) {
    let top = -Infinity;
    for (const g of this.ground) if (x >= g.x0 && x <= g.x1) top = Math.max(top, g.top);
    return top;
  }
  // Highest surface at x that feet at height z could be standing on.
  floorUnder(x, z) {
    let top = -Infinity;
    for (const g of this.ground) if (x >= g.x0 && x <= g.x1 && g.top <= z + 0.3) top = Math.max(top, g.top);
    for (const p of this.platforms) if (x >= p.x0 && x <= p.x1 && p.top <= z + 0.01) top = Math.max(top, p.top);
    return top;
  }
  safeAhead(f, dir, look = 0.9) {
    const floor = this.floorUnder(f.x + dir * look, f.z + 0.2);
    return floor > f.z - 0.8;
  }
  wallAhead(f, dir) {
    return this.groundAt(f.x + dir * 0.9) > f.z + 0.3;
  }
  move(f, dt) {
    const r = f.radius;
    const nx = f.x + f.vx * dt;
    const probe = nx + Math.sign(f.vx) * r;
    const blocked = this.groundAt(probe) > f.z + 0.3 || nx < this.x0 + r || nx > this.x1 - r;
    if (!blocked) f.x = nx;
    f.y = 0;
    f.vz -= GRAVITY * dt;
    const nz = f.z + f.vz * dt;
    const floor = this.floorUnder(f.x, f.z);
    if (f.vz <= 0 && nz <= floor) {
      f.z = floor;
      f.vz = 0;
      f.onGround = true;
      f.safe = { x: f.x, z: f.z };
    } else {
      f.z = nz;
      f.onGround = false;
    }
    return f.z < this.killZ ? "fell" : null;
  }
}

// 2.5D and 3D: flat ground, walls and trees as boxes [x0,y0,x1,y1] and circles [x,y,r].
export class FlatWorld {
  constructor(level) {
    this.side = false;
    this.arena = level.arena;
    this.boxes = level.boxes ?? [];
    this.circles = level.circles ?? [];
  }
  safeAhead() {
    return true;
  }
  move(f, dt) {
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.z = 0;
    f.onGround = true;
    const r = f.radius;
    for (const [x0, y0, x1, y1] of this.boxes) {
      const px = Math.max(x0, Math.min(f.x, x1));
      const py = Math.max(y0, Math.min(f.y, y1));
      let dx = f.x - px;
      let dy = f.y - py;
      let d = Math.hypot(dx, dy);
      if (d >= r) continue;
      if (d > 1e-6) {
        f.x = px + (dx / d) * r;
        f.y = py + (dy / d) * r;
      } else {
        // centre is inside: leave through the nearest face
        const out = [f.x - x0, x1 - f.x, f.y - y0, y1 - f.y];
        const k = out.indexOf(Math.min(...out));
        if (k === 0) f.x = x0 - r;
        else if (k === 1) f.x = x1 + r;
        else if (k === 2) f.y = y0 - r;
        else f.y = y1 + r;
      }
    }
    for (const [cx, cy, cr] of this.circles) {
      const dx = f.x - cx;
      const dy = f.y - cy;
      const d = Math.hypot(dx, dy);
      if (d < r + cr && d > 1e-6) {
        f.x = cx + (dx / d) * (r + cr);
        f.y = cy + (dy / d) * (r + cr);
      }
    }
    const [x0, y0, x1, y1] = this.arena;
    f.x = Math.max(x0 + r, Math.min(x1 - r, f.x));
    f.y = Math.max(y0 + r, Math.min(y1 - r, f.y));
    return null;
  }
}
