// What moves or is touched on a works map, and what the machines' bosses and the player's gadgets put on the field: gates,
// switches, key cards, pads, fences of light, belts; field nodes, the core, blows about to land, sweeping beams, domes, pulses,
// heavy guns on their stands. All made at the start, so nothing is built in the middle of a fight.
// Do not edit: change game.json instead.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { beamsOf, warded } from "./arts.js";
import { PRESS } from "./gates.js";
import { LOOKS } from "./looks.js";

const RED = [5.0, 0.5, 0.25];
const GREEN = [0.4, 4.0, 1.4];
const AMBER = [5.0, 2.6, 0.4];
const CYAN = [0.5, 3.2, 4.6];
const KEYS = { west: 0x4aa8ff, east: 0xffb23a };
const rgb = (c, k = 1) => new THREE.Color(c[0] * k, c[1] * k, c[2] * k);
const lit = (c, k = 1, more = {}) => new THREE.MeshBasicMaterial({ color: rgb(c, k), toneMapped: false, ...more });
const soft = (c, k, opacity) => lit(c, k, { transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
const flatRing = (a, b, n = 48) => new THREE.RingGeometry(a, b, n).rotateX(-Math.PI / 2);
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

function sign(text, colour) {
  const c = Object.assign(document.createElement("canvas"), { width: 256, height: 128 });
  const p = c.getContext("2d");
  p.fillStyle = "#04121a";
  p.fillRect(0, 0, 256, 128);
  p.strokeStyle = p.fillStyle = colour;
  p.lineWidth = 5;
  p.strokeRect(8, 8, 240, 112);
  p.font = "bold 40px sans-serif";
  p.textAlign = "center";
  p.fillText(text, 128, 78);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeWorksThings(scene, map, { lift, fx, guns = {} }) {
  const look = LOOKS[map.works?.look] ?? null;
  const steel = new THREE.MeshStandardMaterial({ color: 0x4b525a, roughness: 0.42, metalness: 0.75 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1f2327, roughness: 0.5, metalness: 0.6 });
  const shadowed = (m) => {
    m.castShadow = m.receiveShadow = true;
    return m;
  };
  const add = (o, x = 0, y = 0, z = 0) => {
    o.position.set(x, z, -y);
    scene.add(o);
    return o;
  };
  const w = map.works;
  const things = w ? worksParts() : null;

  function worksParts() {
    const gates = w.gates.map((g) => {
      const [ax, ay, bx, by] = g.line;
      const len = Math.hypot(bx - ax, by - ay);
      const high = Math.min(2.3, (look.high ?? 2.5) - 0.15);
      const root = add(new THREE.Group(), (ax + bx) / 2, (ay + by) / 2);
      root.rotation.y = Math.atan2(by - ay, bx - ax);
      const n = Math.max(1, Math.round(len / 1.6));
      const each = len / n;
      const leaf = shadowed(new THREE.Mesh(mergeGeometries(Array.from({ length: n }, (_, i) => [box(each - 0.05, high, 0.3, (i + 0.5) * each - len / 2, high / 2), box(each * 0.7, 0.12, 0.4, (i + 0.5) * each - len / 2, high * 0.3), box(each * 0.7, 0.12, 0.4, (i + 0.5) * each - len / 2, high * 0.62)]).flat()), new THREE.MeshStandardMaterial({ color: 0x565d64, roughness: 0.45, metalness: 0.7 })));
      const bar = new THREE.Mesh(mergeGeometries([box(len * 0.94, 0.09, 0.36, 0, high * 0.86), box(len * 0.94, 0.05, 0.34, 0, 0.1)]), lit(RED));
      const posts = shadowed(new THREE.Mesh(mergeGeometries([box(0.35, high + 0.35, 0.62, -len / 2 + 0.05, (high + 0.35) / 2), box(0.35, high + 0.35, 0.62, len / 2 - 0.05, (high + 0.35) / 2)]), dark));
      const sill = new THREE.Mesh(box(len, 0.03, 0.7, 0, 0.015), dark);
      root.add(leaf, bar, posts, sill);
      return { g, leaf, bar, high, down: 0 };
    });
    const pressed = w.switches.map((s) => {
      const root = add(new THREE.Group(), ...s.at);
      root.add(shadowed(new THREE.Mesh(mergeGeometries([box(0.7, 0.12, 0.5, 0, 0.06), box(0.28, 0.75, 0.24, 0, 0.45), box(0.78, 0.09, 0.5, 0, 0.88).rotateX(0)]), steel)));
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.34).rotateX(-1.0).translate(0, 1.02, 0.02), new THREE.MeshBasicMaterial({ map: sign((s.name ?? s.id).split(" ").at(-1).toUpperCase(), "#ffb84a"), toneMapped: false }));
      const ring = new THREE.Mesh(flatRing(PRESS.reach - 0.1, PRESS.reach), lit(AMBER, 0.6));
      const fill = new THREE.Mesh(new THREE.CircleGeometry(PRESS.reach - 0.14, 40).rotateX(-Math.PI / 2), soft(AMBER, 0.5, 0.35));
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 5, 8, 1, true).translate(0, 3.4, 0), soft(AMBER, 0.7, 0.5));
      ring.position.y = 0.03;
      fill.position.y = 0.025;
      root.add(screen, ring, fill, beam);
      return { s, root, ring, fill, beam };
    });
    const keys = w.keys.map((k) => {
      const hex = KEYS[k.id] ?? 0x9dff7a;
      const root = add(new THREE.Group(), ...k.at);
      const c = new THREE.Color(hex);
      const tone = [c.r * 4, c.g * 4, c.b * 4];
      const card = new THREE.Group();
      card.add(shadowed(new THREE.Mesh(box(0.5, 0.34, 0.03), new THREE.MeshStandardMaterial({ color: hex, roughness: 0.3, metalness: 0.4, emissive: hex, emissiveIntensity: 0.6 }))), new THREE.Mesh(box(0.4, 0.05, 0.036, 0, -0.08), lit(tone)));
      const ring = new THREE.Mesh(flatRing(0.6, 0.7), lit(tone, 0.8));
      ring.position.y = 0.03;
      root.add(card, ring, new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6, 8, 1, true).translate(0, 3, 0), soft(tone, 0.7, 0.5)));
      return { k, root, card };
    });
    const pads = w.pads.flatMap((p) => p.ends.map((e, i) => {
      const root = add(new THREE.Group(), ...e);
      root.add(shadowed(new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.1, 40).translate(0, 0.05, 0), steel)));
      const rings = [1.1, 0.8, 0.5].map((r) => new THREE.Mesh(flatRing(r - 0.06, r), lit(CYAN, 0.8)));
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 4, 36, 1, true).translate(0, 2, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, uniforms: { uT: { value: 0 }, uK: { value: 0.2 } },
        vertexShader: "varying vec2 vP; void main() { vP = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "uniform float uT, uK; varying vec2 vP; void main() { float l = pow(0.5 + 0.5 * sin(vP.y * 26.0 - uT * 7.0), 6.0); gl_FragColor = vec4(vec3(0.3, 1.8, 2.6) * (1.0 - vP.y) * (0.12 + l * 0.6) * uK, 1.0); }" }));
      rings.forEach((r) => (r.position.y = 0.12));
      root.add(...rings, pillar);
      return { p, i, rings, pillar };
    }));
    const fences = w.lasers.map((l) => {
      const [ax, ay, bx, by] = l.at;
      const len = Math.hypot(bx - ax, by - ay);
      const root = add(new THREE.Group(), (ax + bx) / 2, (ay + by) / 2);
      root.rotation.y = Math.atan2(by - ay, bx - ax);
      root.add(shadowed(new THREE.Mesh(mergeGeometries([box(0.3, 1.9, 0.3, -len / 2 + 0.12, 0.95), box(0.3, 1.9, 0.3, len / 2 - 0.12, 0.95)]), dark)));
      const beams = new THREE.Mesh(mergeGeometries([0.35, 0.8, 1.25, 1.7].map((y) => box(len - 0.3, 0.035, 0.035, 0, y))), lit([6, 0.5, 3.2]));
      const veil = new THREE.Mesh(new THREE.PlaneGeometry(len - 0.3, 1.7).translate(0, 1, 0), soft([2.6, 0.2, 1.4], 0.35, 0.5));
      const mark = new THREE.Mesh(box(len, 0.02, 0.1, 0, 0.012), lit([3, 0.3, 1.6], 0.7));
      root.add(beams, veil, mark);
      return { l, beams, veil, mark };
    });
    const belts = w.belts.map(({ at: [x0, y0, x1, y1], v }) => {
      const mat = new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uV: { value: new THREE.Vector2(...v) } }, toneMapped: false,
        vertexShader: "varying vec2 vG; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vG = vec2(w.x, -w.z); gl_Position = projectionMatrix * viewMatrix * w; }",
        fragmentShader: "uniform float uT; uniform vec2 uV; varying vec2 vG; void main() { float s = length(uV); vec2 d = uV / s, n = vec2(-d.y, d.x); float a = dot(vG, d) - uT * s, b = dot(vG, n); float slat = smoothstep(0.42, 0.48, abs(fract(a * 2.5) - 0.5)); float ch = step(0.62, fract(a * 0.5 + abs(fract(b / 3.0) - 0.5) * 1.2)); vec3 c = mix(vec3(0.05), vec3(0.018), slat); c += vec3(0.42, 0.24, 0.03) * ch * (1.0 - slat); gl_FragColor = vec4(c, 1.0); }" });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2), mat);
      add(m, (x0 + x1) / 2, (y0 + y1) / 2, 0.02);
      const side = v[0] ? [box(x1 - x0, 0.1, 0.12, 0, 0.03, (y1 - y0) / 2), box(x1 - x0, 0.1, 0.12, 0, 0.03, -(y1 - y0) / 2)] : [box(0.12, 0.1, y1 - y0, (x1 - x0) / 2, 0.03), box(0.12, 0.1, y1 - y0, -(x1 - x0) / 2, 0.03)];
      m.add(shadowed(new THREE.Mesh(mergeGeometries(side), steel)));
      return mat;
    });
    return { gates, pressed, keys, pads, fences, belts };
  }

  // ---- field nodes and the core ----
  const nodeGeo = { body: mergeGeometries([new THREE.CylinderGeometry(0.55, 0.7, 0.25, 6).translate(0, 0.12, 0), new THREE.CylinderGeometry(0.12, 0.2, 1.3, 6).translate(0, 0.85, 0), ...[0, 1, 2].map((k) => box(0.1, 1.1, 0.24, 0.42, 1.2).rotateY((k * Math.PI * 2) / 3))]), heart: new THREE.OctahedronGeometry(0.3).translate(0, 1.62, 0) };
  const nodes = Array.from({ length: 6 }, () => {
    const root = add(new THREE.Group());
    const heart = new THREE.Mesh(nodeGeo.heart, lit([3, 1.2, 5.5]));
    root.add(shadowed(new THREE.Mesh(nodeGeo.body, steel)), heart);
    root.visible = false;
    return { root, heart };
  });
  const core = makeCore();
  function makeCore() {
    const root = add(new THREE.Group());
    const gold = new THREE.MeshStandardMaterial({ color: 0xcaa35a, roughness: 0.25, metalness: 0.9 });
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.95, 40, 28), lit([6, 3.4, 1.0], 0.9));
    const shell = shadowed(new THREE.Mesh(mergeGeometries(Array.from({ length: 8 }, (_, i) => new THREE.SphereGeometry(1.5, 8, 14, 0, 0.5, 0.5, 2.1).rotateY((i * Math.PI) / 4))), Object.assign(gold.clone(), { side: THREE.DoubleSide })));
    const rings = [2.3, 2.75].map((r, i) => shadowed(new THREE.Mesh(new THREE.TorusGeometry(r, 0.09 + i * 0.03, 10, 72), gold)));
    const foot = shadowed(new THREE.Mesh(mergeGeometries([new THREE.CylinderGeometry(1.2, 1.7, 0.35, 8).translate(0, 0.17, 0), ...[0, 1, 2, 3].map((k) => box(0.25, 1.6, 0.4, 1.15, 0.8).rotateZ(0).rotateY((k * Math.PI) / 2))]), dark));
    const head = new THREE.Group();
    head.position.y = 2.1;
    head.add(eye, shell, ...rings);
    root.add(foot, head);
    root.visible = false;
    return { root, head, eye, shell, rings };
  }

  // ---- blows about to land: a ring that fills ----
  const blowMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, uniforms: {},
    vertexShader: "attribute float grow; varying vec2 vP; varying float vK; void main() { vP = uv * 2.0 - 1.0; vK = grow; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec2 vP; varying float vK; void main() { float r = length(vP); if (r > 1.0) discard; float edge = smoothstep(0.93, 0.96, r); float fill = step(r, vK); float hatch = step(0.5, fract((vP.x + vP.y) * 5.0)); vec3 c = mix(vec3(4.0, 1.5, 0.25), vec3(6.0, 3.4, 1.0), vK); gl_FragColor = vec4(c, edge * 0.95 + fill * (0.16 + 0.12 * hatch) + smoothstep(0.04, 0.0, abs(r - vK)) * 0.7); }",
  });
  const blowGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const grow = new THREE.InstancedBufferAttribute(new Float32Array(24), 1);
  blowGeo.setAttribute("grow", grow);
  const blows = new THREE.InstancedMesh(blowGeo, blowMat, 24);
  blows.frustumCulled = false;
  blows.renderOrder = 2;
  scene.add(blows);

  // ---- domes, pulses ----
  const domeMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 }, uK: { value: 1 } },
    vertexShader: "varying vec3 vN2, vV, vO; void main() { vO = position; vec4 v = modelViewMatrix * vec4(position, 1.0); vN2 = normalize(normalMatrix * normal); vV = normalize(-v.xyz); gl_Position = projectionMatrix * v; }",
    fragmentShader: "uniform float uT, uK; varying vec3 vN2, vV, vO; void main() { float f = pow(1.0 - abs(dot(normalize(vN2), normalize(vV))), 2.5); vec2 h = vec2(atan(vO.z, vO.x) * 6.0, vO.y * 7.0); vec2 g = abs(fract(h) - 0.5); float hex = smoothstep(0.44, 0.5, max(g.x, g.y)); float sweep = pow(0.5 + 0.5 * sin(vO.y * 6.0 - uT * 4.0), 8.0); gl_FragColor = vec4(vec3(0.3, 1.5, 2.6) * (f * 0.5 + hex * 0.07 + sweep * 0.06 + 0.01) * uK, 1.0); }" });
  const domes = Array.from({ length: 2 }, () => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
    m.visible = false;
    scene.add(m);
    return m;
  });
  const waves = Array.from({ length: 5 }, () => {
    const m = new THREE.Mesh(flatRing(0.9, 1, 64), soft(CYAN, 1, 1));
    m.visible = false;
    scene.add(m);
    return { m, t: 1, r: 1, life: 0.5 };
  });
  const wave = (x, y, r, c, life = 0.55) => {
    const o = waves.reduce((a, b) => (b.t / b.life > a.t / a.life ? b : a));
    Object.assign(o, { t: 0, r, life });
    o.m.position.set(x, lift(x, y) + 0.12, -y);
    o.m.material.color.copy(rgb(c));
  };

  // ---- heavy guns on their stands ----
  const mounts = [];
  const mountFor = (r) => {
    let m = mounts.find((o) => o.r === r);
    if (m) return m;
    const root = add(new THREE.Group(), r.x, r.y);
    root.add(shadowed(new THREE.Mesh(mergeGeometries([new THREE.CylinderGeometry(0.62, 0.72, 0.14, 24).translate(0, 0.07, 0), new THREE.CylinderGeometry(0.1, 0.16, 0.9, 12).translate(0, 0.55, 0)]), steel)));
    const top = new THREE.Group();
    top.position.y = 1.08;
    const shield = shadowed(new THREE.Mesh(mergeGeometries([box(0.05, 0.62, 0.5, 0.32, 0.05, 0.42), box(0.05, 0.62, 0.5, 0.32, 0.05, -0.42), box(0.05, 0.2, 0.36, 0.32, -0.18, 0)]), new THREE.MeshStandardMaterial({ color: 0x5c6552, roughness: 0.6, metalness: 0.4 })));
    top.add(shield);
    if (guns.heavygun) {
      const gun = guns.heavygun.clone(); // its barrel is +Y in its own frame
      gun.rotation.set(0, 0, -Math.PI / 2);
      gun.scale.multiplyScalar(1.25);
      top.add(gun);
    } else top.add(shadowed(new THREE.Mesh(box(1.5, 0.12, 0.12, 0.45), dark)));
    const ring = new THREE.Mesh(flatRing(1.25, 1.35), lit(GREEN, 0.5));
    ring.position.y = 0.03;
    root.add(top, ring);
    m = { r, root, top, ring };
    mounts.push(m);
    return m;
  };

  const arcs = []; // {from, to, t}
  const tmp = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  const tint = new THREE.Color();

  return {
    /** Something happened in the rules that wants a picture. */
    event(e) {
      if (e.type === "arcs") arcs.push({ from: e.from, to: e.to, t: 0 });
      if (e.type === "gadget" && e.kind === "emp") (wave(...e.at, 10, [1.2, 3.4, 5.5], 0.6), wave(...e.at, 6, [2.5, 4, 5.5], 0.45));
      if (e.type === "pad") for (const p of [e.at, e.to]) (wave(...p, 3.5, CYAN, 0.6), fx.hit([...p, 1], "vehicle"));
      if (e.type === "blink") for (const p of [e.from, e.to]) (wave(...p, 2, [2.4, 1.6, 5.5], 0.4), fx.hit([...p, 1.2], "vehicle"));
      if (e.type === "dive") (wave(...e.at, 3.4, AMBER, 0.6), fx.boom([...e.at, 0.1], e.down ? 1.3 : 1.8));
      if (e.type === "switch") wave(...e.at, 5, GREEN, 0.7);
      if (e.type === "key") wave(...e.at, 4, CYAN, 0.7);
      if (e.type === "gate" && e.open && !e.clock) wave(...e.at, 5, GREEN, 0.8);
      if (e.type === "zap") fx.hit([...e.at, 1.1], "vehicle");
    },
    /** line(from, to, width, colour): the view's glowing beams ([x, y, z] in game metres). */
    draw(sim, dt, shown, line) {
      const t = sim.time;
      const now = sim.works;
      if (things && now) {
        things.gates.forEach((o, i) => {
          const g = now.gates[i];
          const want = g.up ? 1 : 0;
          o.down += Math.max(-dt * 2.6, Math.min(dt * 1.5, want - o.down));
          o.leaf.position.y = -o.down * (o.high + 0.02);
          o.leaf.visible = o.down < 0.99;
          o.bar.position.y = o.leaf.position.y;
          o.bar.visible = o.down < 0.9;
          const soon = g.clock && !g.up && (t + (g.clock[2] ?? 0)) % (g.clock[0] + g.clock[1]) > g.clock[0] - 0.6;
          o.bar.material.color.copy(rgb(g.up || soon ? GREEN : g.clock ? AMBER : RED));
        });
        things.pressed.forEach((o, i) => {
          const s = now.switches[i];
          const ready = !s.needs || s.needs.split("&").every((n) => now.have.has(n));
          const c = s.on ? GREEN : ready ? AMBER : RED;
          o.ring.material.color.copy(rgb(c, s.on ? 0.3 : 0.5 + 0.25 * Math.sin(t * 4)));
          o.fill.scale.setScalar(Math.max(0.001, s.on ? 0 : s.held / PRESS.hold));
          o.beam.visible = ready && !s.on;
        });
        things.keys.forEach((o, i) => {
          const k = now.keys[i];
          o.root.visible = !k.taken && (!k.needs || k.needs.split("&").every((n) => now.have.has(n)));
          o.card.position.y = 1.0 + 0.1 * Math.sin(t * 2.2);
          o.card.rotation.y = t * 1.5;
        });
        for (const o of things.pads) {
          const p = now.pads[w.pads.indexOf(o.p)];
          const ready = !p.needs || p.needs.split("&").every((n) => now.have.has(n));
          o.pillar.material.uniforms.uT.value = t;
          o.pillar.material.uniforms.uK.value = ready ? 1 + p.held * 2.4 : 0.08;
          o.rings.forEach((r, k) => {
            r.material.color.copy(rgb(ready ? CYAN : RED, ready ? 0.5 + 0.5 * Math.max(0, Math.sin(t * 4 - k * 1.2)) : 0.2));
            r.position.y = 0.12 + (ready ? p.held * (0.4 + k * 0.4) : 0);
          });
        }
        things.fences.forEach((o, i) => {
          const l = now.lasers[i];
          const soon = !l.live && (t + l.phase) % (l.on + l.off) > l.on + l.off - 0.5;
          o.beams.visible = l.live || (soon && Math.sin(t * 60) > 0.2);
          o.veil.visible = l.live;
          o.mark.material.color.copy(rgb([3, 0.3, 1.6], l.live ? 1 : soon ? 0.8 : 0.2));
        });
        for (const b of things.belts) b.uniforms.uT.value = t;
      }
      // nodes, the core, the thread from a node to the one it wards
      let n = 0;
      core.root.visible = false;
      for (const u of sim.units) {
        if (u.def.node && n < nodes.length) {
          const o = nodes[n++];
          o.root.visible = u.alive;
          o.root.position.set(u.x, lift(u.x, u.y), -u.y);
          o.heart.rotation.y = t * 2;
          o.heart.material.color.copy(rgb([3, 1.2, 5.5], t - u.hurtAt < 0.1 ? 2 : 0.8 + 0.3 * Math.sin(t * 5 + u.id)));
          const ward = u.alive && sim.units.find((x) => x.alive && x.fight === u.fight && warded(sim, x));
          if (ward && shown(ward)) line([u.x, u.y, 1.7], [ward.x, ward.y, sim.chest(ward)], 0.045 + 0.02 * Math.sin(t * 14 + u.id), tint.setRGB(2.2, 0.8, 4.4));
        }
        if (u.def.role === "core" && u.def.boss && (u.alive || t - u.diedAt < 1.6)) {
          core.root.visible = true;
          const fall = u.alive ? 0 : (t - u.diedAt) / 1.6;
          core.root.position.set(u.x, lift(u.x, u.y), -u.y);
          core.head.position.y = 2.1 + 0.12 * Math.sin(t * 1.6) - fall * 1.6;
          core.head.rotation.y = u.aimYaw;
          core.rings[0].rotation.set(t * (u.angry ? 2.2 : 0.9), t * 0.5, 0);
          core.rings[1].rotation.set(0.6, t * (u.angry ? -2.0 : -0.7), t * 0.4);
          core.shell.rotation.y = t * 0.5;
          core.shell.scale.setScalar(1 + 0.05 * Math.sin(t * 3) + fall * 0.6);
          core.eye.material.color.copy(u.angry ? rgb([7, 0.9, 0.4]) : rgb([6, 3.4, 1.0], t - u.hurtAt < 0.08 ? 1.8 : 0.85));
        }
        if (u.def.arts && u.alive && shown(u)) {
          const { beams, warn } = beamsOf(sim, u);
          for (const b of beams) line([...b.from, 1.25], [...b.to, 1.25], warn ? 0.02 : 0.16 + 0.04 * Math.sin(t * 40), warn ? tint.setRGB(4, 1.2, 0.3) : tint.setRGB(6, 2.6, 0.7));
          if (warded(sim, u)) {
            // the ward itself: a shell about him, brighter where it has just been struck
            domes[1].visible = true;
            domes[1].position.set(u.x, lift(u.x, u.y), -u.y);
            domes[1].scale.setScalar(sim.tall(u) * 0.75);
          }
        }
      }
      for (let i = n; i < nodes.length; i++) nodes[i].root.visible = false;
      if (!sim.units.some((u) => u.def.arts && u.alive && shown(u) && warded(sim, u))) domes[1].visible = false;
      n = 0;
      for (const r of sim.rings.slice(0, 24)) {
        blows.setMatrixAt(n, tmp.compose(at.set(r.x, lift(r.x, r.y) + 0.07, -r.y), q.identity(), size.set(r.r, 1, r.r)));
        grow.setX(n++, Math.min(1, (t - r.from) / Math.max(0.01, r.at - r.from)));
      }
      blows.count = n;
      blows.instanceMatrix.needsUpdate = grow.needsUpdate = true;
      const d = sim.domes?.[0];
      domes[0].visible = Boolean(d);
      domeMat.uniforms.uT.value = t;
      if (d) {
        domes[0].position.set(d.x, lift(d.x, d.y), -d.y);
        domes[0].scale.setScalar(d.r * Math.min(1, (t - d.from) * 5) * (d.until - t < 0.25 ? Math.max(0.01, (d.until - t) * 4) : 1));
      }
      for (const o of waves) {
        o.t += dt;
        const k = Math.min(1, o.t / o.life);
        o.m.visible = k < 1;
        o.m.scale.setScalar(o.r * (1 - (1 - k) ** 2) + 0.01);
        o.m.material.opacity = 1 - k;
      }
      for (const a of arcs) {
        a.t += dt;
        let from = a.from;
        for (let i = 1; i <= 5; i++) {
          const k = i / 5;
          const to = i === 5 ? a.to : a.from.map((v, j) => v + (a.to[j] - v) * k + (Math.random() - 0.5) * 0.5);
          line(from, to, 0.05 * (1 - a.t / 0.22), tint.setRGB(3.4, 1.4, 6));
          from = to;
        }
      }
      arcs.splice(0, arcs.length, ...arcs.filter((a) => a.t < 0.2));
      for (const r of sim.rides) {
        if (!r.fixed) continue;
        const m = mountFor(r);
        const u = r.by;
        m.top.rotation.y = u ? u.aimYaw : r.yaw;
        m.top.position.x = u && t - u.firedAt < 0.05 ? -0.05 : 0;
        m.ring.visible = !u && !r.gone;
        m.ring.material.color.copy(rgb(GREEN, 0.35 + 0.2 * Math.sin(t * 3)));
        m.root.visible = !r.gone;
      }
      for (const m of mounts) if (!sim.rides.includes(m.r)) scene.remove(m.root);
      mounts.splice(0, mounts.length, ...mounts.filter((m) => sim.rides.includes(m.r)));
    },
  };
}
