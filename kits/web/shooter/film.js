// Short scenes with the game's own world and machines: the camera leaves the player, black bars close in, a line of text at
// most, and it is over in ten seconds; any key or click ends it. Data, not code (game.scenes):
//   {when: "start" | "boss:ROOM" | "win", shots: [{for: seconds, eye: [[x, y, z], [x, y, z]], at: [[x, y, z], [x, y, z]], say, title, shake}],
//    actors: [{mech, scale, tint, clip, rate, path: [[t, x, y, z], ...], yaw (degrees; else along its way), from, until}],
//    cues: [{t, do: "boom" | "spark" | "flash" | "sound", at: [x, y, z], r, name}]}
// Seen from a distance, never into a face, no voices. Do not edit: change game.json instead.

const ease = (k) => k * k * (3 - 2 * k);
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

/** Where the camera is t seconds into a scene: {eye, at, shot, into} or null when it is over. */
export function cameraAt(scene, t) {
  let from = 0;
  for (const shot of scene.shots) {
    if (t < from + shot.for) {
      const k = ease((t - from) / shot.for);
      return { eye: mix(shot.eye[0], shot.eye.at(-1), k), at: mix(shot.at[0], shot.at.at(-1), k), shot, into: t - from };
    }
    from += shot.for;
  }
  return null;
}

/** Where an actor is at t: [x, y, z] along its path, and the way it goes. */
export function actorAt(path, t) {
  if (t <= path[0][0] || path.length === 1) return { at: path[0].slice(1), way: path[1] ? Math.atan2(path[1][2] - path[0][2], path[1][1] - path[0][1]) : null, going: t > path[0][0] };
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    if (t < b[0]) return { at: mix(a.slice(1), b.slice(1), ease((t - a[0]) / (b[0] - a[0]))), way: Math.hypot(b[1] - a[1], b[2] - a[2]) > 0.1 ? Math.atan2(b[2] - a[2], b[1] - a[1]) : null, going: true };
  }
  return { at: path.at(-1).slice(1), way: null, going: false };
}

export const lengthOf = (scene) => scene.shots.reduce((s, x) => s + x.for, 0);

export function makeFilm(view, hud, { sound = () => {} } = {}) {
  const panel = hud.q("[data-film]");
  const words = panel.querySelector("p");
  let now = null;
  const stop = () => {
    if (!now) return;
    const { end, actors } = now;
    for (const a of actors) view.scene.remove(a.m.g);
    now = null;
    view.film(null);
    panel.hidden = true;
    panel.className = "film";
    hud.root.classList.remove("filming");
    end();
  };
  const skip = (e) => {
    if (!now || now.t < 0.5 || (e.type === "keydown" && e.repeat)) return;
    e.preventDefault?.();
    stop();
  };
  addEventListener("keydown", skip);
  addEventListener("pointerdown", skip);
  return {
    get playing() {
      return Boolean(now);
    },
    /** Play a scene; resolves when it ends or is skipped. */
    play(scene) {
      if (!scene || now) return Promise.resolve();
      return new Promise((end) => {
        const actors = (scene.actors ?? []).map((spec) => ({ spec, m: view.machine(spec.mech, { tint: spec.tint, scale: spec.scale ?? 1 }), yaw: ((spec.yaw ?? 0) * Math.PI) / 180 })).filter((a) => a.m);
        for (const a of actors) (view.scene.add(a.m.g), (a.m.g.visible = false));
        now = { scene, t: 0, end, actors, without: new Set(actors.map((a) => a.spec.mech)), cues: [...(scene.cues ?? [])].sort((p, q) => p.t - q.t), shot: null };
        panel.hidden = false;
        hud.root.classList.add("filming");
        this.update(0);
      });
    },
    stop,
    /** Every frame, whether the game runs or not. */
    update(dt) {
      if (!now) return;
      now.t += dt;
      const { scene, t } = now;
      const c = cameraAt(scene, t);
      if (!c) return stop();
      const wobble = c.shot.shake ? c.eye.map(() => (Math.random() - 0.5) * c.shot.shake) : [0, 0, 0];
      view.film({ eye: c.eye.map((v, i) => v + wobble[i]), at: c.at, without: now.without });
      if (now.shot !== c.shot) {
        now.shot = c.shot;
        words.textContent = c.shot.say ?? c.shot.title ?? "";
        words.className = c.shot.title ? "title" : "";
      }
      // black for a breath at both ends and at each cut
      const left = lengthOf(scene) - t;
      panel.style.setProperty("--dark", String(Math.max(0, 1 - c.into / 0.35, scene.when === "boss" ? 0 : 1 - left / 0.4).toFixed(3)));
      words.style.opacity = Math.min(1, Math.max(0, (c.into - 0.4) * 2.5), Math.max(0, (c.shot.for - c.into) * 2.5));
      for (const a of now.actors) {
        const { spec, m } = a;
        const on = t >= (spec.from ?? 0) && t < (spec.until ?? Infinity);
        m.g.visible = on;
        if (!on) continue;
        const { at, way, going } = actorAt(spec.path, t);
        if (spec.yaw === undefined && way !== null) a.yaw = way;
        m.g.position.set(at[0], at[2], -at[1]);
        m.g.rotation.y = a.yaw + Math.PI / 2;
        if (spec.hover) (m.g.position.y += Math.sin(t * 1.9 + at[0]) * 0.15), (m.g.rotation.z = Math.sin(t * 1.3) * 0.04);
        m.play((going ? spec.clip : spec.rest) ?? spec.clip ?? "idle", spec.rate ?? 1, Boolean(spec.once));
        m.mixer.update(dt);
      }
      while (now?.cues.length && now.cues[0].t <= t) {
        const q = now.cues.shift();
        if (q.do === "boom") (view.fx.boom(q.at, q.r ?? 2), sound("boom", q.at));
        if (q.do === "spark") view.fx.hit(q.at, "vehicle");
        if (q.do === "sound") sound(q.name, q.at);
      }
    },
  };
}

/** Is this a scene for `when`, and the one of that name? */
export const sceneFor = (game, when) => (game.scenes ?? []).find((s) => s.when === when) ?? null;
