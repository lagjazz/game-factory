// The mood of the battle: time of day, fill light, warm firelight, tower lamps and colour grading.
// Cool ambient light and many small warm lights, as in Cinderwatch. "battle" lighting runs from
// afternoon through dusk into night as the waves go by.
import * as THREE from "three";
import { boardOf } from "../core/lightboard.js";
import { Effect } from "postprocessing";

const deg = THREE.MathUtils.degToRad;

// one look per time of day; numbers are blended between them
export const TIMES = {
  afternoon: { sun: 0xffd6a0, power: 4.3, up: 30, from: 140, sky: 0x9db4d8, soil: 0x5a4632, fill: 0.55, haze: 0xb4ab95, void: 0x2a3038, near: 80, far: 230, exposure: 1.0, env: 0.45, dark: [0.93, 0.98, 1.07], light: [1.07, 1.0, 0.9], grade: 0.6, lamps: 0 },
  // low warm sun: long shadows that show every rise and step of the land
  golden: { sun: 0xffc080, power: 4.6, up: 19, from: 150, sky: 0x7088d0, soil: 0x3a3a3a, fill: 0.6, haze: 0xa88870, void: 0x2c2630, near: 75, far: 210, exposure: 1.02, env: 0.3, dark: [0.8, 0.92, 1.22], light: [1.12, 1.02, 0.86], grade: 0.85, lamps: 0.3 },
  dusk: { sun: 0xff8a4c, power: 4.2, up: 12, from: 160, sky: 0x5c6cb8, soil: 0x2e2a2a, fill: 0.6, haze: 0x8c6460, void: 0x261c24, near: 70, far: 200, exposure: 1.1, env: 0.28, dark: [0.84, 0.9, 1.16], light: [1.18, 0.98, 0.78], grade: 0.9, lamps: 0.75 },
  night: { sun: 0x8fa8ff, power: 1.5, up: 50, from: 120, sky: 0x34467a, soil: 0x161210, fill: 0.55, haze: 0x141a28, void: 0x0c1018, near: 60, far: 180, exposure: 1.35, env: 0.26, dark: [0.78, 0.9, 1.28], light: [1.22, 1.0, 0.8], grade: 1, lamps: 1 },
};
export const ORDER = { day: ["afternoon"], dusk: ["dusk"], night: ["night"], battle: ["golden", "dusk", "night"] };

// where in the day we are, 0..1 along ORDER[lighting], for the wave about to be fought
export function timeOfWave(wave, waves) {
  return waves > 1 ? Math.min(1, Math.max(0, wave) / (waves - 1)) : 0;
}

// the look at a point along a list of times: numbers and colours blended
export function blend(names, t, times = TIMES) {
  const k = t * (names.length - 1);
  const i = Math.min(names.length - 2, Math.floor(k));
  if (names.length === 1) return { ...times[names[0]] };
  const [a, b, f] = [times[names[i]], times[names[i + 1]], k - i];
  const out = {};
  for (const key of Object.keys(a)) {
    const [x, y] = [a[key], b[key]];
    if (Array.isArray(x)) out[key] = x.map((v, j) => v + (y[j] - v) * f);
    else if (["sun", "sky", "soil", "haze", "void"].includes(key)) out[key] = new THREE.Color(x).lerp(new THREE.Color(y), f).getHex();
    else out[key] = x + (y - x) * f;
  }
  return out;
}

// cool shadows, warm highlights
class Grade extends Effect {
  constructor() {
    super("Grade", `
      uniform vec3 dark; uniform vec3 light; uniform float amount;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        float l = dot(inputColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        vec3 c = inputColor.rgb * mix(dark, light, smoothstep(0.04, 0.55, l));
        outputColor = vec4(mix(inputColor.rgb, c, amount), inputColor.a);
      }`, { uniforms: new Map([["dark", new THREE.Uniform(new THREE.Vector3(1, 1, 1))], ["light", new THREE.Uniform(new THREE.Vector3(1, 1, 1))], ["amount", new THREE.Uniform(0)]]) });
  }
}

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const p = c.getContext("2d");
  const g = p.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.35)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  p.fillStyle = g;
  p.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const POOL = 10;
const POSTS = 7; // lamp posts along the roads

// where lamp posts stand: spread along the roads, beside them, on the slab; [x, y, z, towards the road x, y]
export function roadLamps(roads, slab, groundAt, count = POSTS) {
  const pts = [];
  for (const line of roads)
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let d = 0; d < len; d += 1) pts.push([a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len, (b[0] - a[0]) / len, (b[1] - a[1]) / len]);
    }
  const out = [];
  for (let k = 0; k < count && pts.length; k++) {
    const [x, y, dx, dy] = pts[Math.floor(((k + 0.5) / count) * pts.length)];
    const s = k % 2 ? 1 : -1;
    const [px, py] = [x - dy * 2.4 * s, y + dx * 2.4 * s];
    if (px < slab[0] + 1 || px > slab[2] - 1 || py < slab[1] + 1 || py > slab[3] - 1) continue;
    out.push([px, py, groundAt(px, py), dy * s, -dx * s]);
  }
  return out;
}
const LAMPS = 64;

export function makeMood({ scene, renderer, sun, lighting, game, ground, centre, backdrop, air = {}, times = TIMES }) {
  const names = ORDER[lighting] ?? ORDER.day;
  const fill = new THREE.HemisphereLight(0xffffff, 0x000000, 0);
  scene.add(fill);
  const grade = new Grade();

  // warm lights that come and go: blasts, muzzle flashes, burning wrecks
  const pool = Array.from({ length: POOL }, () => {
    const l = boardOf(scene).lamp(0xff8a3c, 0, 14, 1.6);
    return { l, power: 0, life: 0, age: 0, fire: null };
  });
  const free = () => pool.reduce((a, b) => (b.power * (1 - b.age / Math.max(b.life, 1e-3)) < a.power * (1 - a.age / Math.max(a.life, 1e-3)) ? b : a));
  const place = (s, [x, y, z], power, life, colour, range) => {
    s.l.position.set(x, z + ground.groundAt(x, y), -y);
    s.l.color.set(colour);
    s.l.distance = range;
    Object.assign(s, { power, life, age: 0 });
  };

  // a soft warm pool of light on the ground under every tower once the sun is low
  const lampMat = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffb870, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  const lamps = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), lampMat, LAMPS);
  lamps.frustumCulled = false;
  lamps.count = 0;
  scene.add(lamps);

  // lamp posts along the roads: lights, lit as the sun goes down
  const posts = roadLamps(ground.roads, ground.slab, ground.groundAt);
  const bulb = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffb060, emissiveIntensity: 0 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.6, metalness: 0.6 });
  const postLights = posts.map(([x, y, z, ax, ay]) => {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 2.1, 6), iron);
    pole.position.y = 1.05;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.6), iron);
    arm.position.set(0, 2.08, 0.28);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.24), bulb);
    head.position.set(0, 2.03, 0.58);
    g.add(pole, arm, head);
    g.traverse((o) => (o.castShadow = true));
    g.position.set(x, z, -y);
    g.rotation.y = Math.atan2(ax, -ay);
    scene.add(g);
    const l = boardOf(scene).lamp(0xffa860, 0, 8, 1.6);
    l.position.set(x + ax * 0.6, z + 1.9, -(y + ay * 0.6));
    return l;
  });

  let t = timeOfWave(0, game.waves.length);
  let look = Object.assign(blend(names, t, times), air); // air: a theme's own light (a snowfield's cold pale hour), winning over the time-of-day table
  const m = new THREE.Matrix4();

  function apply() {
    sun.color.set(look.sun);
    sun.intensity = look.power;
    const [az, el] = [deg(look.from), deg(look.up)];
    sun.position.set(centre.x + Math.cos(az) * Math.cos(el) * 70, Math.sin(el) * 70, -centre.y - Math.sin(az) * Math.cos(el) * 70);
    fill.color.set(look.sky);
    fill.groundColor.set(look.soil);
    fill.intensity = look.fill;
    backdrop?.paint(look.void);
    scene.fog.color.set(look.haze);
    Object.assign(scene.fog, { near: look.near, far: look.far });
    scene.environmentIntensity = look.env;
    renderer.toneMappingExposure = look.exposure;
    // what falls on the pictures of trees far off (beyond.js)
    if (ground.far) ground.far.value.copy(sun.color).multiplyScalar(look.power * 0.17 * Math.max(0.5, Math.sin(deg(look.up)) + 0.35)).add(fill.color.clone().multiplyScalar(look.fill * 0.22 + look.env * 0.2));
    grade.uniforms.get("dark").value.set(...look.dark);
    grade.uniforms.get("light").value.set(...look.light);
    grade.uniforms.get("amount").value = look.grade;
    lampMat.opacity = 0.32 * look.lamps;
    bulb.emissiveIntensity = 4 * look.lamps;
    for (const l of postLights) l.intensity = 9 * look.lamps;
  }
  apply();

  return {
    grade,
    get lamps() { return look.lamps; },
    // a blast or a muzzle flash: bright, short
    flash(at, r = 1, colour = 0xffa050) {
      place(free(), at, 18 * Math.min(2.5, r), 0.18 + 0.08 * r, colour, 6 + r * 5);
    },
    // a burning wreck: call every frame while it burns
    fire(key, x, y, z, heat) {
      let s = pool.find((p) => p.fire === key);
      if (!s) {
        s = free();
        s.fire = key;
      }
      place(s, [x, y, z + 0.8], 5 * heat, 0.4, 0xff6a20, 9);
    },
    reset() {
      for (const s of pool) Object.assign(s, { power: 0, fire: null });
    },
    update(dt, sim, towers) {
      const goal = timeOfWave(sim.wave + (sim.rest !== null ? 1 : 0), game.waves.length);
      if (Math.abs(goal - t) > 1e-4) {
        t += Math.sign(goal - t) * Math.min(Math.abs(goal - t), dt * 0.05); // the sun sinks over a few seconds
        look = Object.assign(blend(names, t, times), air);
        apply();
      }
      for (const s of pool) {
        s.age += dt;
        const left = Math.max(0, 1 - s.age / s.life);
        if (!left) s.fire = null;
        s.l.intensity = s.fire ? s.power * (0.75 + 0.25 * Math.sin(s.age * 31 + s.l.id) * Math.sin(s.age * 17)) : s.power * left * left;
      }
      lamps.count = 0;
      if (look.lamps > 0.01)
        for (const w of towers) {
          if (lamps.count >= LAMPS) break;
          lamps.setMatrixAt(lamps.count++, m.makeScale(4.5, 1, 4.5).setPosition(w.x, ground.groundAt(w.x, w.y) + 0.09, -w.y));
        }
      lamps.instanceMatrix.needsUpdate = true;
    },
  };
}
