// Anime hit sparks (docs/VFX_AND_COMBAT_JUICE_SPEC.md, "命中爆点"): bold flat shapes over the blow, as a fighting game
// draws them, on top of the particle sparks in vfx.js. White-on-alpha textures from the library (HIT_FX in
// factory/pipelines/web_brawler.py), tinted per fighter; each faces the camera and points along the blow on screen.
// One shader for all of them and a fixed pool of quads: nothing is built or compiled mid-fight. They run on real
// time, so they keep bursting through the hitstop while the fighters stand frozen.
import * as THREE from "three";

// name -> [columns, rows, frames used (all when left out)] of its atlas; a flipbook plays its cells in order, an atlas
// picks one
const SHEETS = {
  // the main sparks, coloured as drawn (Eric VFX Studio): gold and blue blows pointing right, a star burst, a fire splat
  spark_gold: [3, 3, 8], spark_blue: [3, 3, 8], spark_star: [4, 2], spark_splat: [3, 3, 7], spark_rays: [1, 1],
  spark_flare: [1, 1],
  hit_burst_dir: [3, 2], hit_impact_shards: [2, 2], hit_anime_shock: [4, 4], hit_star_four: [1, 1],
  hit_radial_streaks: [1, 1], hit_spiky_ring: [1, 1], hit_ring_soft: [1, 1], hit_dust_burst: [8, 4],
  // the fireballs' sprites (kiball.js draws them; loaded here so they warm up with the sparks)
  ki_core: [1, 1], ki_swirl: [1, 1], ki_tail: [1, 1], ki_crackle: [2, 2], ki_wisp: [2, 2], ki_burst: [1, 1],
  ki_flame: [2, 2], ki_plume: [1, 1], ember_tail: [2, 4], ember_core: [1, 1],
  tele_fan: [1, 1], tele_fan_line: [1, 1], // the foes' telegraphs (vfx.js)
};
const FLIPBOOK = new Set(["hit_anime_shock", "hit_dust_burst", "spark_gold", "spark_blue", "spark_star", "spark_splat"]);
// drawn pointing right: laid along the blow, never jittered
const DIRECTED = new Set(["hit_burst_dir", "spark_gold", "spark_blue", "spark_flare"]);
const POOL = 40;

// what each tier of blow throws up: [texture, size from, size to, seconds, colour ("hot", "core", "white", "dust"),
// turn (radians off the blow's way), additive]
// A fighting game's spark is big (the size of a head on a jab, of the chest on a heavy), sharp and bright for its
// first frames, then gone: these are sized against a 1.8 m fighter.
const RECIPES = {
  light: [
    ["spark_star", 0.95, 1.25, 0.16, "tex", 0, true],
    ["spark_gold", 0.85, 1.05, 0.15, "tex", 0, true],
    ["hit_star_four", 0.6, 0.3, 0.06, "white", 0.4, true],
  ],
  medium: [
    ["spark_gold", 1.35, 1.7, 0.19, "tex", 0, true],
    ["spark_star", 1.15, 1.55, 0.18, "dim", 0, true],
    ["spark_flare", 1.4, 2.2, 0.1, "flare", 0, true],
    ["hit_impact_shards", 0.8, 1.3, 0.12, "core", Math.PI, true],
    ["hit_star_four", 0.9, 0.4, 0.08, "white", 0.4, true],
  ],
  heavy: [
    ["spark_splat", 1.7, 2.3, 0.24, "tex", 0, true],
    ["spark_gold", 1.9, 2.3, 0.22, "tex", 0, true],
    ["spark_star", 1.3, 1.8, 0.2, "dim", 0, true],
    ["spark_rays", 0.8, 2.6, 0.2, "faint", 0, true],
    ["spark_flare", 1.8, 2.8, 0.12, "flare", 0, true],
  ],
  crit_finisher: [
    ["spark_splat", 2.3, 3.1, 0.3, "tex", 0, true],
    ["spark_gold", 2.5, 3.0, 0.26, "tex", 0, true],
    ["spark_gold", 1.8, 2.2, 0.24, "dim", Math.PI * 0.85, true],
    ["spark_star", 1.8, 2.4, 0.24, "dim", 0, true],
    ["spark_rays", 1.0, 3.6, 0.26, "faint", 0, true],
    ["spark_flare", 2.6, 4.0, 0.16, "flare", 0, true],
    ["hit_ring_soft", 0.5, 2.6, 0.26, "ring", 0, true],
  ],
  block: [
    ["spark_blue", 0.8, 1.0, 0.15, "tex", Math.PI, true],
    ["hit_star_four", 0.7, 0.35, 0.08, "block", 0.8, true],
    ["hit_spiky_ring", 0.25, 0.8, 0.12, "block", 0, true],
  ],
  dust: [["hit_dust_burst", 1.2, 2.2, 0.55, "dust", 0, false]],
};

const VERT = `uniform vec4 uCell; varying vec2 vUv;
  void main() { vUv = uCell.xy + uv * uCell.zw; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `uniform sampler2D uMap; uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv;
  void main() { vec4 t = texture2D(uMap, vUv); float a = t.a * uAlpha; if (a < 0.004) discard;
    gl_FragColor = vec4(uColor * t.rgb * a, a); }`;

/** urls: {name: url} from game.hitfx. Returns {spawn(tier, at, angle, pal), dust(at), stand(), update(dt)}. */
export async function makeHitFx(scene, camera, urls = {}) {
  const loader = new THREE.TextureLoader();
  const maps = {};
  await Promise.all(Object.entries(urls).filter(([n]) => SHEETS[n]).map(async ([name, url]) => {
    const t = await loader.loadAsync(url);
    t.colorSpace = THREE.SRGBColorSpace;
    maps[name] = t;
  }));
  const geo = new THREE.PlaneGeometry(1, 1);
  const slots = Array.from({ length: POOL }, () => {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: null }, uCell: { value: new THREE.Vector4(0, 0, 1, 1) }, uColor: { value: new THREE.Color() }, uAlpha: { value: 0 } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, // additive, premultiplied
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 20; // over the bodies: the spark is the blow
    scene.add(mesh);
    return { mesh, mat, life: 0, age: 0, from: 1, to: 1, name: "", cell: 0, turn: 0 };
  });
  let next = 0;
  const frames = (name) => SHEETS[name][2] ?? SHEETS[name][0] * SHEETS[name][1];

  function setCell(s, k) {
    const [cols, rows] = SHEETS[s.name];
    const c = k % cols;
    const r = Math.floor(k / cols) % rows;
    s.mat.uniforms.uCell.value.set(c / cols, 1 - (r + 1) / rows, 1 / cols, 1 / rows);
  }

  function one(name, at, size0, size1, life, color, turn, additive) {
    if (!maps[name]) return;
    const s = slots[next];
    next = (next + 1) % POOL;
    Object.assign(s, { name, life, age: 0, from: size0, to: size1, turn });
    s.mat.uniforms.uMap.value = maps[name];
    s.mat.uniforms.uColor.value.setRGB(...color);
    s.mat.blendDst = additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
    s.cell = FLIPBOOK.has(name) ? 0 : Math.floor(Math.random() * frames(name));
    setCell(s, s.cell);
    s.mesh.position.copy(at);
    s.mesh.visible = true;
    place(s, 0);
  }

  function place(s, k) {
    s.mesh.quaternion.copy(camera.quaternion);
    s.mesh.rotateZ(s.turn);
    const ease = 1 - (1 - k) ** 3; // out fast, then hang: a burst, not a balloon
    s.mesh.scale.setScalar(s.from + (s.to - s.from) * ease);
  }

  // kept under ~1.6: the bloom pass makes more than that a white blob, and a white-out hides the blow (the spec
  // forbids full-screen white)
  const COLOURS = (pal) => ({
    hot: pal.hot.map((c) => Math.min(1.6, c * 0.6)),
    core: (pal.core ?? [2.4, 2.2, 1.9]).map((c) => Math.min(1.5, c * 0.55)),
    white: [1.3, 1.25, 1.15],
    // the coloured sparks as drawn: only their hottest pixels reach the bloom, layers stacked on one point add up
    // to a white-out otherwise
    tex: [1.0, 0.95, 0.9],
    dim: [0.6, 0.58, 0.55],
    flare: [0.7, 0.62, 0.5],
    faint: pal.hot.map((c) => Math.min(0.7, c * 0.25)),
    ring: pal.core ? pal.core.map((c) => Math.min(0.6, c * 0.2)) : [0.5, 0.5, 0.5],
    block: [0.7, 1.0, 1.5],
    dust: [0.55, 0.5, 0.46],
  });

  return {
    /** name -> texture, for the fireballs (kiball.js) */
    maps,
    /** A blow of this tier at at (THREE.Vector3), pointing angle radians on screen (0: to the right). */
    spawn(tier, at, angle, pal) {
      const cs = COLOURS(pal);
      for (const [name, a, b, life, colour, turn, add] of RECIPES[tier] ?? RECIPES.light) {
        one(name, at, a, b, life, cs[colour], angle + turn + (DIRECTED.has(name) ? 0 : (Math.random() - 0.5) * 0.6), add);
      }
    },
    /** A cloud of dust where a body hits the floor. */
    dust(at) {
      const [name, a, b, life, , turn, add] = RECIPES.dust[0];
      one(name, at, a, b, life, COLOURS({ hot: [1, 1, 1] }).dust, turn + Math.random() * 6.28, add);
    },
    /** For the warm-up: one of each shown, so the shader and every texture are on the card before play. */
    stand() {
      const at = new THREE.Vector3(0, 1, 0);
      Object.keys(maps).forEach((name, k) => one(name, at, 0.5, 0.5, 1, [1, 1, 1], k, k % 2 === 0));
      return () => slots.forEach((s) => ((s.mesh.visible = false), (s.age = s.life = 0)));
    },
    update(dt) {
      for (const s of slots) {
        if (!s.mesh.visible) continue;
        s.age += dt;
        const k = s.age / s.life;
        if (k >= 1) {
          s.mesh.visible = false;
          continue;
        }
        if (FLIPBOOK.has(s.name)) {
          const n = frames(s.name);
          setCell(s, Math.min(n - 1, Math.floor(k * n)));
        }
        place(s, k);
        // full on for the first frames (the impact frame), then out
        s.mat.uniforms.uAlpha.value = k < 0.18 ? 1 : (1 - (k - 0.18) / 0.82) ** 1.5;
      }
    },
  };
}
