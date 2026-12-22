// The fireballs, built from pack sprites instead of a shaded sphere: a ki blast is a white-hot heart in a blue halo,
// a vortex and curling wisps spinning round it, electric crackle flickering over it and a comet tail streaming
// behind; it bursts in a blue blast. The ember lance is a fire comet with a hot heart. Each layer is a quad facing
// the camera; the tail turns to the way the ball flies on screen. One shader (the hit sparks' own: hitfx.js) and a
// fixed pool of balls, so nothing is built mid-fight. Textures: HIT_FX in factory/pipelines/web_brawler.py.
import * as THREE from "three";
import { stand } from "./ground.js";
import { toWorld } from "./rules.js";

// a layer: [texture, columns, rows, width (x the ball's radius), colour, spin (rad/s), flipbook fps (0: one cell
// picked at random, re-picked flick times a second), what it does]
const LOOKS = {
  tide: [
    // deep blues that only reach white where layers cross in the heart: summed paler layers made a milky globe
    ["ki_core", 1, 1, 5.0, [0.02, 0.07, 0.36], 0, 0, "halo"],
    ["ki_flame", 2, 2, 3.8, [0.1, 0.28, 0.95], 0, 18, "lick"],
    ["ki_swirl", 1, 1, 3.3, [0.03, 0.16, 0.7], 11, 0, "spin"],
    ["ki_wisp", 2, 2, 3.0, [0.05, 0.22, 0.8], -8, 16, "spin"],
    ["ki_crackle", 2, 2, 3.4, [0.3, 0.6, 1.2], 0, 0, "flick"],
    ["ki_core", 1, 1, 1.2, [0.5, 0.72, 1.05], 0, 0, "core"],
  ],
  // the heavy punch's ball: the same layers in blood red and orange, white-hot only in the heart
  crimson: [
    ["ki_core", 1, 1, 5.0, [0.4, 0.03, 0.02], 0, 0, "halo"],
    ["ki_flame", 2, 2, 3.8, [1.0, 0.16, 0.05], 0, 18, "lick"],
    ["ki_swirl", 1, 1, 3.3, [0.75, 0.07, 0.03], 11, 0, "spin"],
    ["ki_wisp", 2, 2, 3.0, [0.9, 0.2, 0.05], -8, 16, "spin"],
    ["ki_crackle", 2, 2, 3.4, [1.25, 0.4, 0.18], 0, 0, "flick"],
    ["ki_core", 1, 1, 1.2, [1.05, 0.6, 0.42], 0, 0, "core"],
  ],
  // Yan's feather dart: the blue ki's sprites in jade, a cutting wind
  jade: [
    ["ki_core", 1, 1, 4.2, [0.02, 0.3, 0.12], 0, 0, "halo"],
    ["ki_flame", 2, 2, 3.4, [0.08, 0.85, 0.35], 0, 18, "lick"],
    ["ki_swirl", 1, 1, 3.0, [0.04, 0.6, 0.25], 14, 0, "spin"],
    ["ki_wisp", 2, 2, 2.8, [0.1, 0.8, 0.4], -10, 16, "spin"],
    ["ki_crackle", 2, 2, 3.0, [0.4, 1.2, 0.6], 0, 0, "flick"],
    ["ki_core", 1, 1, 1.1, [0.6, 1.05, 0.75], 0, 0, "core"],
  ],
  ember: [
    ["ember_core", 1, 1, 3.8, [0.55, 0.3, 0.12], 0, 0, "halo"],
    ["ember_core", 1, 1, 2.0, [1.4, 1.0, 0.6], 0, 0, "core"],
  ],
};
// the tails: [texture, columns, rows, length and width (x radius), colour, flipbook fps, where its head is along
// the axis (0 .. 1), axis the tail runs along away from the head ("+x", "-x" or "+y" of the texture)]
const TAILS = {
  tide: [
    ["ki_plume", 1, 1, 8, 4.2, [0.2, 0.45, 1.0], 0, 0.12, "+y"],
    ["ki_tail", 1, 1, 7, 2.0, [0.3, 0.5, 0.85], 0, 0.18, "+x"],
  ],
  crimson: [
    ["ki_plume", 1, 1, 8, 4.2, [1.0, 0.12, 0.04], 0, 0.12, "+y"],
    ["ki_tail", 1, 1, 7, 2.0, [0.95, 0.22, 0.1], 0, 0.18, "+x"],
  ],
  jade: [
    ["ki_plume", 1, 1, 8, 3.6, [0.1, 0.9, 0.4], 0, 0.12, "+y"],
    ["ki_tail", 1, 1, 7, 1.7, [0.2, 0.85, 0.45], 0, 0.18, "+x"],
  ],
  ember: [["ember_tail", 2, 4, 8, 2.6, [1.3, 0.9, 0.55], 18, 0.85, "-x"]],
};
// the wake: wisps that peel off the ball and stream back, curling and fading, so the ball flows instead of sliding
// [colour, spawned a second, life (s)]
const WAKE = { tide: [[0.08, 0.3, 1.0], 90, 0.3], crimson: [[1.0, 0.1, 0.03], 90, 0.3], ember: [[1.2, 0.5, 0.15], 70, 0.28], jade: [[0.1, 0.9, 0.35], 90, 0.3] };
const WAKE_POOL = 72;
const BURST = { tide: [0.9, 1.25, 1.6], crimson: [1.7, 0.75, 0.4], ember: [1.5, 0.8, 0.35], jade: [0.6, 1.6, 0.9] };
/** A look the balls know, else the blue ki. */
export const lookOf = (look) => (look in LOOKS ? look : "tide");
const BALLS = 4;
// the ki gathering at the palms through a fireball's start-up: [texture, columns, rows, width (m, at full), colour,
// spin (rad/s)]
const CHARGE = {
  tide: [
    ["ki_core", 1, 1, 0.9, [0.03, 0.12, 0.55], 0],
    ["ki_wisp", 2, 2, 0.6, [0.08, 0.3, 1.0], 9],
    ["ki_crackle", 2, 2, 0.55, [0.35, 0.65, 1.3], 0],
    ["ki_core", 1, 1, 0.22, [0.5, 0.75, 1.1], 0],
  ],
  crimson: [
    ["ki_core", 1, 1, 0.9, [0.55, 0.05, 0.03], 0],
    ["ki_wisp", 2, 2, 0.6, [1.0, 0.25, 0.06], 9],
    ["ki_crackle", 2, 2, 0.55, [1.3, 0.6, 0.3], 0],
    ["ki_core", 1, 1, 0.22, [1.1, 0.75, 0.5], 0],
  ],
  jade: [
    ["ki_core", 1, 1, 0.8, [0.03, 0.4, 0.15], 0],
    ["ki_wisp", 2, 2, 0.55, [0.1, 0.9, 0.4], 11],
    ["ki_crackle", 2, 2, 0.5, [0.45, 1.3, 0.7], 0],
    ["ki_core", 1, 1, 0.2, [0.65, 1.1, 0.8], 0],
  ],
  ember: [
    ["ember_core", 1, 1, 0.9, [0.6, 0.28, 0.08], 0],
    ["ember_core", 1, 1, 0.3, [1.3, 0.9, 0.5], 0],
  ],
};

/** A fireball being gathered: {at: [x, y, z] in the sim's space, k: 0 .. 1 through the start-up, look}, or null. At
 * the hand that throws it (the move's baked limb track), or in front of the chest. */
export function chargeOf(f) {
  const shot = f.move?.projectile;
  if (f.state !== "attack" || !shot || f.spawned || !f.row?.hits?.length) return null;
  const blow = f.row.hits[0];
  const k = Math.max(0, Math.min(1, f.t / Math.max(0.05, blow.window[0])));
  const track = blow.limb && f.row.limbs?.[blow.limb];
  const fps = f.row.fps ?? 30;
  const at = track ? toWorld(f, track[Math.min(track.length - 1, Math.floor(f.t * fps + 1e-3))], f.scale ?? 1) : toWorld(f, [0.55, 0, 1.1], f.scale ?? 1);
  return { at, k, look: lookOf(shot.by_button?.[f.button]?.look ?? shot.look) };
}
const FLICK = 14;

const VERT = `uniform vec4 uCell; varying vec2 vUv;
  void main() { vUv = uCell.xy + uv * uCell.zw; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// uMono 1: the texture's own tint is dropped for its brightness, so a blue-painted sprite can burn red
const FRAG = `uniform sampler2D uMap; uniform vec3 uColor; uniform float uAlpha; uniform float uMono; varying vec2 vUv;
  void main() { vec4 t = texture2D(uMap, vUv); float a = t.a * uAlpha; if (a < 0.004) discard;
    vec3 c = mix(t.rgb, vec3(max(t.r, max(t.g, t.b))), uMono);
    gl_FragColor = vec4(uColor * c * a, a); }`;
// looks painted with the blue ki's sprites in another colour
const MONO = new Set(["crimson", "jade"]);
const mono = (m, look) => (m.material.uniforms.uMono.value = MONO.has(look) ? 1 : 0);

function quad(geo, map) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map }, uCell: { value: new THREE.Vector4(0, 0, 1, 1) }, uColor: { value: new THREE.Color() }, uAlpha: { value: 1 }, uMono: { value: 0 } },
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 18;
  return mesh;
}

function cell(mesh, cols, rows, k) {
  const c = k % cols;
  const r = Math.floor(k / cols) % rows;
  mesh.material.uniforms.uCell.value.set(c / cols, 1 - (r + 1) / rows, 1 / cols, 1 / rows);
}

/** Which way, on screen, a step along (dx, dz) in the world points from p: radians, 0 to the right. */
export function screenAngle(camera, p, dx, dz) {
  const a = p.clone().project(camera);
  const b = new THREE.Vector3(p.x + dx, p.y, p.z + dz).project(camera);
  return Math.atan2(b.y - a.y, (b.x - a.x) * camera.aspect);
}

/** maps: {name: texture} (hitfx.maps). Returns {track(projectiles, dt), burst(p), stand(), clear()}; null without
 * the textures (then vfx.js draws its own sphere). */
export function makeKiBalls(scene, camera, maps) {
  if (!maps?.ki_core || !maps?.ki_tail) return null;
  const geo = new THREE.PlaneGeometry(1, 1);
  const balls = Array.from({ length: BALLS }, () => {
    const g = new THREE.Group();
    const layers = {};
    for (const look of Object.keys(LOOKS)) {
      layers[look] = {
        tails: TAILS[look].map(([name]) => g.add(quad(geo, maps[name] ?? null)).children.at(-1)),
        parts: LOOKS[look].map(([name]) => g.add(quad(geo, maps[name] ?? null)).children.at(-1)),
      };
    }
    g.visible = false;
    scene.add(g);
    return { g, layers, id: null, look: "tide", age: 0, seed: Math.random() * 10 };
  });
  // the blasts: a few quads that flash out and fade where a ball went off
  const blasts = Array.from({ length: 6 }, () => {
    const m = quad(geo, maps.ki_burst ?? maps.ki_core);
    m.visible = false;
    scene.add(m);
    return { m, age: 1, life: 1, size: 1, spin: 0 };
  });
  let nextBlast = 0;
  const wake = Array.from({ length: WAKE_POOL }, () => {
    const m = quad(geo, maps.ki_flame ?? maps.ki_core); // licks of flame, not the ring-shaped wisps
    m.visible = false;
    scene.add(m);
    return { m, age: 1, life: 1, v: new THREE.Vector3(), size: 0.3, spin: 0, turn: 0, colour: [1, 1, 1] };
  });
  let nextWake = 0;
  /** Wisps shed by ball b (projectile p) over dt seconds, streaming back along its flight. */
  function shed(b, p, dt) {
    const [colour, rate, life] = WAKE[b.look];
    b.owed = (b.owed ?? 0) + rate * dt;
    const speed = Math.hypot(p.vx, p.vy) || 1;
    const back = new THREE.Vector3(-p.vx / speed, 0, p.vy / speed); // world: x, up, -y
    const side = new THREE.Vector3(back.z, 0, -back.x);
    for (; b.owed >= 1; b.owed--) {
      const w = wake[nextWake];
      nextWake = (nextWake + 1) % wake.length;
      const r = p.size;
      w.m.position.copy(stand(p.x, p.y, p.z)).addScaledVector(side, (Math.random() - 0.5) * r * 1.2).addScaledVector(back, Math.random() * r * 0.8);
      w.m.position.y += (Math.random() - 0.5) * r;
      // drift back (slower than the ball, so they trail), swirl out to a side, rise a little like heat
      w.v.copy(back).multiplyScalar(speed * (0.15 + 0.2 * Math.random())).addScaledVector(side, (Math.random() - 0.5) * 2.2);
      w.v.y = 0.3 + Math.random() * 0.6;
      Object.assign(w, { age: 0, life: life * (0.75 + 0.5 * Math.random()), size: r * (0.9 + 0.7 * Math.random()), spin: Math.random() * 6.28,
        turn: (Math.random() - 0.5) * 9, colour, frame: Math.floor(Math.random() * 4) });
      mono(w.m, b.look);
      w.m.visible = !!w.m.material.uniforms.uMap.value;
    }
  }
  const charges = Array.from({ length: 2 }, () => {
    const g = new THREE.Group();
    const parts = {};
    for (const look of Object.keys(CHARGE)) parts[look] = CHARGE[look].map(([name]) => g.add(quad(geo, maps[name] ?? null)).children.at(-1));
    g.visible = false;
    scene.add(g);
    return { g, parts, age: 0 };
  });

  function show(b, look) {
    for (const [k, l] of Object.entries(b.layers)) {
      const on = k === look;
      [...l.parts, ...l.tails].forEach((m) => (m.visible = on && !!m.material.uniforms.uMap.value));
    }
  }

  function place(b, p, dt) {
    b.age += dt;
    const r = p.size;
    const at = stand(p.x, p.y, p.z);
    b.g.position.copy(at);
    const pulse = 1 + 0.1 * Math.sin(b.age * 34 + b.seed) + 0.05 * Math.sin(b.age * 57);
    const L = b.layers[b.look];
    LOOKS[b.look].forEach(([, cols, rows, w, colour, spin, fps, kind], i) => {
      const m = L.parts[i];
      m.quaternion.copy(camera.quaternion);
      m.rotateZ(spin * b.age + i * 1.3 + b.seed);
      const grow = Math.min(1, b.age / 0.08); // it bursts out of the palms
      const wob = kind === "halo" ? pulse * 1.05 : kind === "core" ? 2 - pulse : pulse;
      m.scale.setScalar(w * r * wob * (0.4 + 0.6 * grow));
      const n = cols * rows;
      if (fps) cell(m, cols, rows, Math.floor(b.age * fps + i) % n);
      else if (kind === "flick") {
        cell(m, cols, rows, Math.floor(b.age * FLICK + b.seed * 7) % n);
        m.rotation.z += Math.floor(b.age * FLICK) * 2.1;
      } else cell(m, 1, 1, 0);
      const c = m.material.uniforms.uColor.value.setRGB(...colour);
      mono(m, b.look);
      if (kind === "flick") c.multiplyScalar(0.6 + 0.4 * Math.random());
    });
    // the tails stream behind, along the way the ball flies on screen
    const speed = Math.hypot(p.vx, p.vy) || 1;
    const back = screenAngle(camera, at, p.vx / speed, -p.vy / speed) + Math.PI;
    TAILS[b.look].forEach(([, cols, rows, len, wid, colour, fps, head, axis], i) => {
      const t = L.tails[i];
      // turn the quad so that its tail axis points back along the flight
      const turn = axis === "+x" ? back : axis === "-x" ? back + Math.PI : back - Math.PI / 2;
      t.quaternion.copy(camera.quaternion);
      t.rotateZ(turn);
      const stretch = len * r * (0.85 + 0.15 * Math.sin(b.age * 41 + i));
      const width = wid * r * pulse;
      const along = axis === "+y" ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(axis === "+x" ? 1 : -1, 0, 0);
      t.scale.set(axis === "+y" ? width : stretch, axis === "+y" ? stretch : width, 1);
      // shift it so that its head sits on the ball (in the quad's own rotated frame)
      const off = (0.5 - head) * stretch;
      t.position.copy(along.multiplyScalar(off).applyQuaternion(t.quaternion));
      t.material.uniforms.uColor.value.setRGB(...colour);
      mono(t, b.look);
      cell(t, cols, rows, fps ? Math.floor(b.age * fps) % (cols * rows) : 0);
    });
  }

  return {
    /** Draw these projectiles; dt real seconds. */
    track(projectiles, dt) {
      const live = new Set(projectiles.map((p) => p.id));
      for (const b of balls) if (b.id !== null && !live.has(b.id)) ((b.id = null), (b.g.visible = false));
      for (const p of projectiles) {
        let b = balls.find((x) => x.id === p.id);
        if (!b) {
          b = balls.find((x) => x.id === null);
          if (!b) continue;
          Object.assign(b, { id: p.id, look: lookOf(p.look), age: 0, seed: Math.random() * 10, owed: 0 });
          show(b, b.look);
          b.g.visible = true;
          if (dt > 0) this.burst(p, false); // a flash at the palms as it leaves them
        }
        place(b, p, dt);
        if (dt > 0) shed(b, p, dt);
      }
    },
    /** The balls being gathered (chargeOf), drawn at the palms; dt real seconds. */
    charge(list, dt) {
      charges.forEach((c, i) => {
        const w = list[i];
        c.g.visible = !!w;
        if (!w) return void (c.age = 0);
        c.age += dt;
        c.g.position.copy(stand(...w.at));
        const grow = 0.25 + 0.75 * w.k ** 1.4;
        const flick = 1 + 0.12 * Math.sin(c.age * 47) + 0.06 * Math.sin(c.age * 83);
        for (const [look, ms] of Object.entries(c.parts)) {
          ms.forEach((m, j) => {
            m.visible = look === w.look && !!m.material.uniforms.uMap.value;
            if (!m.visible) return;
            const [, cols, rows, width, colour, spin] = CHARGE[look][j];
            m.quaternion.copy(camera.quaternion);
            m.rotateZ(spin * c.age + j * 1.7);
            m.scale.setScalar(width * grow * (j === 0 ? flick : 2 - flick));
            cell(m, cols, rows, cols * rows > 1 ? Math.floor(c.age * FLICK + j) % (cols * rows) : 0);
            m.material.uniforms.uColor.value.setRGB(...colour.map((x) => x * (0.5 + 0.5 * w.k)));
            mono(m, look);
          });
        }
      });
    },
    /** A ball going off (on a body, on a guard, or at the end of its flight). */
    burst(p, big = true) {
      const s = blasts[nextBlast];
      nextBlast = (nextBlast + 1) % blasts.length;
      Object.assign(s, { age: 0, life: big ? 0.32 : 0.2, size: p.size * (big ? 9 : 5), spin: Math.random() * 6.28 });
      s.m.position.copy(stand(p.x, p.y, p.z));
      s.m.material.uniforms.uColor.value.setRGB(...BURST[lookOf(p.look)]);
      mono(s.m, lookOf(p.look));
      s.m.visible = true;
    },
    update(dt) {
      for (const w of wake) {
        if (!w.m.visible) continue;
        w.age += dt;
        const k = w.age / w.life;
        if (k >= 1) {
          w.m.visible = false;
          continue;
        }
        w.m.position.addScaledVector(w.v, dt);
        w.v.multiplyScalar(Math.exp(-3 * dt)); // the air slows them
        w.m.quaternion.copy(camera.quaternion);
        w.m.rotateZ(w.spin + w.turn * w.age);
        w.m.scale.setScalar(w.size * (0.6 + 1.1 * k));
        cell(w.m, 2, 2, (w.frame + Math.floor(w.age * 16)) % 4);
        w.m.material.uniforms.uColor.value.setRGB(...w.colour);
        w.m.material.uniforms.uAlpha.value = (k < 0.12 ? k / 0.12 : 1) * (1 - k) ** 1.4 * 0.85;
      }
      for (const s of blasts) {
        if (!s.m.visible) continue;
        s.age += dt;
        const k = s.age / s.life;
        if (k >= 1) {
          s.m.visible = false;
          continue;
        }
        s.m.quaternion.copy(camera.quaternion);
        s.m.rotateZ(s.spin + k * 0.8);
        s.m.scale.setScalar(s.size * (0.35 + 0.65 * (1 - (1 - k) ** 3)));
        s.m.material.uniforms.uAlpha.value = k < 0.15 ? 1 : (1 - (k - 0.15) / 0.85) ** 1.6;
      }
    },
    /** For the warm-up: a ball of each look and a blast, shown so every texture is on the card. */
    stand() {
      const shots = [{ id: -11, look: "tide", x: 0, y: 0, z: 1, vx: 1, vy: 0, size: 0.3 }, { id: -12, look: "ember", x: 1, y: 0, z: 1, vx: 1, vy: 0, size: 0.3 },
        { id: -13, look: "crimson", x: 2, y: 0, z: 1, vx: 1, vy: 0, size: 0.3 }, { id: -14, look: "jade", x: 3, y: 0, z: 1, vx: 1, vy: 0, size: 0.3 }];
      this.track(shots, 0.016);
      this.burst(shots[0]);
      this.charge([{ at: [0, 0, 1], k: 1, look: "tide" }, { at: [1, 0, 1], k: 1, look: "ember" }], 0.016);
      return () => {
        this.track([], 0);
        this.charge([], 0);
        blasts.forEach((s) => (s.m.visible = false));
        wake.forEach((w) => (w.m.visible = false));
      };
    },
    clear() {
      this.track([], 0);
      this.charge([], 0);
      wake.forEach((w) => (w.m.visible = false));
    },
  };
}
