// A gaming monitor in the gate: the page's frames come at 180 Hz, three to each of the game's 60 Hz steps. On frames
// between steps three's mixer leaves bones alone, so anything added on top of a clip (inertia, leg turns, foot IK)
// can pile up there and nowhere else; the gate machine draws at 60 and would never see it.

export const HZ = 180;
export const HIPS = 3; // metres a hips bone may be from its body (a knockdown moves it ~1.4)
export const SKATE = 25; // cm/s a planted foot may drift on average, as the clip check allows

/** Init script for page.addInitScript: requestAnimationFrame at HZ. */
export function fastFrames() {
  const hz = 180; // HZ: this runs in the page, where the module is not
  let queue = [];
  setInterval(() => {
    const now = performance.now();
    const due = queue;
    queue = [];
    for (const cb of due) cb(now);
  }, 1000 / hz);
  window.requestAnimationFrame = (cb) => (queue.push(cb), queue.length);
}

/** Watch the bodies for ms: the farthest a hips bone went from its body, and how fast planted feet drifted.
 * Needs window.__gf.view.bodies: a Map of bodies with group (or g) and planted ([left, right] or null). */
export function watchBodies(page, ms = 8000) {
  return page.evaluate(async (ms) => {
    const gf = window.__gf;
    const last = new Map();
    let far = 0;
    let slide = 0;
    let still = 0; // seconds of planted foot watched
    let worst = 0;
    const t0 = performance.now();
    let prevT = t0;
    while (performance.now() - t0 < ms) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now();
      const dt = (now - prevT) / 1000;
      prevT = now;
      for (const [id, b] of gf.view.bodies) {
        const root = b.group ?? b.g;
        if (!root?.visible) {
          last.delete(id); // out of the picture it walks on unwatched: coming back is no slide
          continue;
        }
        const feet = [];
        root.traverse((o) => {
          if (!o.isBone) return;
          if (/Hips$/.test(o.name)) {
            const d = o.position.length();
            far = Math.max(far, Number.isFinite(d) ? d : 1e9);
          }
          if (/(Left|Right)Foot$/.test(o.name)) feet.push(o);
        });
        const side = (o) => (/Left/.test(o.name) ? 0 : 1);
        feet.sort((a, c) => side(a) - side(c)); // planted is [left, right]
        const pl = b.planted;
        const at = feet.map((o) => o.getWorldPosition(o.position.clone()));
        const was = last.get(id);
        if (pl && was?.pl) at.forEach((v, k) => {
          if (!pl[k] || !was.pl[k] || !was.at[k]) return;
          const d = Math.hypot(v.x - was.at[k].x, v.z - was.at[k].z);
          slide += d;
          still += dt;
          worst = Math.max(worst, d);
        });
        last.set(id, { at, pl });
      }
    }
    return {
      fps: Math.round(gf.frames / Math.max(1e-3, gf.clock)),
      hips_m: +far.toFixed(2),
      skate_cms: still > 0 ? +((slide / still) * 100).toFixed(1) : null,
      worst_mm: +(worst * 1000).toFixed(1),
      planted_s: +still.toFixed(1),
    };
  }, ms);
}

/** The problems in what watchBodies saw. */
export function judgeBodies(r) {
  const out = [];
  if (r.hips_m > HIPS) out.push(`on a ${HZ} Hz screen a body's hips went ${r.hips_m} m from it: something is added on top of the clip every frame (use inertia.mix, not mixer.update)`);
  if (r.skate_cms == null) out.push(`on a ${HZ} Hz screen no body walked with planted feet: is the anti-slide (gait.js, footlock.js) still wired in?`);
  else if (r.skate_cms > SKATE) out.push(`on a ${HZ} Hz screen planted feet skate ${r.skate_cms} cm/s (at most ${SKATE})`);
  return out;
}
