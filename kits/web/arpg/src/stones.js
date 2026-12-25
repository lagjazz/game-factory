// Ruins laid block by block: every stone has its own size, chipped edges, tone, moss on top and dirt at its foot.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { fbm, noise, rng, step } from "./noise.js";
import { SCENE } from "./scene.js";
import { COLUMNS, POSTS, WALLS, height, paved } from "./yard.js";

const TONES = [[0.98, 0.92, 0.82], [0.86, 0.82, 0.77], [1.08, 0.98, 0.84], [0.76, 0.74, 0.72], [0.94, 0.86, 0.74]];

/** One stone of w x h x d metres, middle at 0. */
export function block(w, h, d, chance, wear = 1) {
  const cut = (v) => Math.max(2, Math.min(12, Math.round(v / 0.085)));
  const g = new THREE.BoxGeometry(w, h, d, cut(w), cut(h), cut(d));
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  const half = [w / 2, h / 2, d / 2], r = Math.min(0.055 * wear + 0.012, 0.28 * Math.min(w, h, d));
  const small = Math.min(1, Math.min(w, h, d) / 0.3);       // on a pebble the same damage would turn it inside out
  const s = chance() * 99, su = chance(), sv = chance(), tone = TONES[Math.floor(chance() * TONES.length)], light = 0.72 + 0.45 * chance();
  const colour = new Float32Array(p.count * 3);
  const v = new THREE.Vector3(), core = new THREE.Vector3(), out = new THREE.Vector3(), face = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    face.fromBufferAttribute(n, i);
    const [a, b] = Math.abs(face.x) > 0.5 ? [v.z, v.y] : Math.abs(face.y) > 0.5 ? [v.x, v.z] : [v.x, v.y];
    uv.setXY(i, a / 1.35 + su, b / 1.35 + sv);
    core.set(...v.toArray().map((q, k) => Math.min(half[k] - r, Math.max(-half[k] + r, q))));
    out.subVectors(v, core);
    const edge = out.length() / (r * 1.7);                    // 1 at a corner
    if (out.lengthSq() < 1e-9) out.copy(face);
    out.normalize();
    v.copy(core).addScaledVector(out, r);
    const chip = Math.max(0, noise(v.x * 5 + s, v.y * 5, v.z * 5) - 0.46) * edge * 0.34 * wear;
    const rough = small * (fbm(v.x * 4 + s, v.y * 4, v.z * 4, 3) - 0.5) * 0.085 * wear;
    v.addScaledVector(out, rough - chip * small);
    p.setXYZ(i, v.x, v.y, v.z);
    n.setXYZ(i, out.x, out.y, out.z);
    const shade = light * (0.86 + 0.28 * noise(v.x * 3 + s, v.y * 3, v.z * 3 + 5)) * (1 - 0.8 * Math.min(0.25, chip * 4));
    colour.set(tone.map((c) => c * shade), i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colour, 3));
  const flat = g.clone();
  flat.computeVertexNormals();                                // a little of the real, chipped surface in the soft normals
  for (let i = 0; i < p.count; i++) {
    out.fromBufferAttribute(n, i).lerp(v.fromBufferAttribute(flat.attributes.normal, i), 0.65).normalize();
    n.setXYZ(i, out.x, out.y, out.z);
  }
  return g;
}

const place = (g, x, y, z, yaw = 0, tilt = 0, roll = 0) => g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, roll, "YXZ")), new THREE.Vector3(1, 1, 1)));

/** Where the stones of a wall lie: [along, up, width, height] in metres, broken off above a ragged line. */
export function courses(length, high, broken, chance) {
  const rows = [];
  const s = chance() * 50;
  let y = 0;
  while (y < Math.max(...high)) {
    const h = 0.32 + 0.14 * chance();
    let x = -0.25 * chance();
    while (x < length) {
      const w = 0.48 + 0.55 * chance();
      const mid = Math.min(length, Math.max(0, x + w / 2)), k = mid / length;
      const top = (high[0] + (high[1] - high[0]) * k) * (1 - broken * 1.3 * Math.max(0, noise(mid * 0.75 + s, 3) - 0.28));
      if (y + h * 0.6 < top) rows.push([x + w / 2, y + h / 2, w - 0.018, h - 0.016]);
      x += w;
    }
    y += h;
  }
  return rows;
}

function wall(w, chance, parts, rubble) {
  const dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1], length = Math.hypot(dx, dz), yaw = -Math.atan2(dz, dx);
  const foot = (t) => height(w.a[0] + dx * t, w.a[1] + dz * t);
  for (const [x, y, wide, high] of courses(length, w.high, w.broken, chance)) {
    const t = x / length, loose = chance() < 0.12 ? 0.06 : 0.012;
    parts.push(place(block(wide, high, 0.5 + 0.08 * chance(), chance), w.a[0] + dx * t + (chance() - 0.5) * loose, foot(Math.min(1, Math.max(0, t))) - 0.08 + y, w.a[1] + dz * t + (chance() - 0.5) * loose, yaw + (chance() - 0.5) * loose, 0, (chance() - 0.5) * loose));
  }
  for (let i = 0; i < length * 5; i++) {
    const t = chance(), side = chance() < 0.75 ? 1 : -1, off = (0.35 + 1.5 * chance() ** 1.7) * side;
    rubble.push([w.a[0] + dx * t - (dz / length) * off, w.a[1] + dz * t + (dx / length) * off, chance() < 0.3 ? 0.36 + 0.2 * chance() : 0.08 + 0.2 * chance()]);
  }
}

function post(q, chance, parts, rubble) {
  const y0 = height(...q.at) - 0.1;
  let y = 0;
  const base = q.wide + 0.36;
  parts.push(place(block(base, 0.34, base, chance), q.at[0], y0 + 0.17, q.at[1]));
  y = 0.34;
  for (let c = 0; y < q.high; c++) {
    const h = 0.4 + 0.1 * chance(), w = q.wide;
    const split = 0.38 + 0.24 * chance(), last = y > q.high - 1.1;
    for (const [m, wide] of [[(split - 1) / 2, split], [split / 2, 1 - split]]) {
      if (last && chance() < 0.45) continue;
      const g = c % 2 ? block(w * wide - 0.02, h - 0.02, w, chance) : block(w, h - 0.02, w * wide - 0.02, chance);
      parts.push(place(g, q.at[0] + (c % 2 ? m * w : 0) + (chance() - 0.5) * 0.03, y0 + y + h / 2, q.at[1] + (c % 2 ? 0 : m * w), (chance() - 0.5) * 0.03));
    }
    y += h;
  }
  for (let i = 0; i < 9; i++) { const a = chance() * 7, r = 0.9 + 1.3 * chance(); rubble.push([q.at[0] + Math.cos(a) * r, q.at[1] + Math.sin(a) * r, 0.12 + 0.3 * chance()]); }
}

/** A fluted shaft, broken at the top (and below, when it lies). */
export function shaft(radius, long, chance, both = false) {
  const around = 84, up = Math.max(6, Math.round(long / 0.08)), s = chance() * 50;
  const side = new THREE.CylinderGeometry(radius, radius, long, around, up, true);
  const lid = (y) => { const g = new THREE.RingGeometry(0.002, radius, around, 9).rotateX(y > 0 ? -Math.PI / 2 : Math.PI / 2); return g.translate(0, y, 0); };
  const parts = [side, lid(long / 2), lid(-long / 2)];
  parts.forEach((g, part) => {
    const p = g.attributes.position, uv = g.attributes.uv, colour = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), r0 = Math.hypot(x, z) / radius, cx = Math.cos(a), cz = Math.sin(a);
      let y = p.getY(i);
      const k = y / long + 0.5, end = both ? Math.max(0.2 - k, k - 0.8, 0) * 5 : Math.max(0, k - 0.8) * 5;
      const crag = fbm(cx * r0 * 1.5 + s, cz * r0 * 1.5, k > 0.5 ? 7 : 3, 4), fine = part ? 0.05 * (fbm(cx * r0 * 9 + s, cz * r0 * 9, 2, 3) - 0.5) : 0;
      const flute = 0.05 * Math.abs(Math.sin(a * 9)) ** 0.7;
      const worn = 0.24 * Math.max(0, fbm(cx * 2 + s, y * 1.6, cz * 2, 4) - 0.5) + 0.03 * (noise(cx * 6 + s, y * 6, cz * 6) - 0.5);
      const joint = 0.025 * step(0.05, 0, Math.abs(((y + long / 2) % 0.85) - 0.02));
      const r = radius * r0 * (1 - 0.04 + (flute - worn - joint - 0.1 * end * noise(a * 3 + s, 4)) * r0 ** 6);
      y += (k > 0.5 ? -1 : 1) * end * radius * Math.max(0, 1.5 * (crag - 0.3)) + fine;
      p.setXYZ(i, cx * r, y, cz * r);
      if (part) uv.setXY(i, x / 1.1 + s, z / 1.1); else uv.setXY(i, (a * radius) / 1.1 + s, y / 1.1);
      const shade = (0.72 + 0.45 * fbm(cx * 1.5 + s, y * 1.2, cz * 1.5)) * (part ? 0.95 : 0.7 + 6.5 * flute);
      colour.set([shade, shade * 0.96, shade * 0.88], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colour, 3));
    g.computeVertexNormals();
  });
  return mergeGeometries(parts);
}

function column(c, chance, parts, rubble) {
  const [x, z] = c.at, y0 = height(x, z) - 0.05;
  parts.push(place(block(c.r * 3.1, 0.24, c.r * 3.1, chance), x, y0 + 0.12, z, 0.2));
  const ring = shaft(c.r * 1.28, 0.2, chance);
  parts.push(place(ring, x, y0 + 0.33, z), place(shaft(c.r, c.high, chance), x, y0 + 0.4 + c.high / 2, z, chance() * 6));
  for (const [ox, oz, turn, long] of c.fallen) parts.push(place(shaft(c.r * 0.98, long, chance, true), x + ox, height(x + ox, z + oz) + c.r * 0.8, z + oz, turn, 0, Math.PI / 2 + 0.05));
  for (let i = 0; i < 12; i++) { const a = chance() * 7, r = 0.7 + 1.3 * chance(); rubble.push([x + Math.cos(a) * r, z + Math.sin(a) * r, 0.05 + 0.13 * chance()]); }
}

/** Six-sided pillars of cooled lava, packed like honeycomb, high in the middle of their group. */
function basalt(q, chance, parts) {
  const r = 0.36, n = Math.ceil(q.r / r);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const ox = (i + (j % 2 ? 0.5 : 0)) * r * 1.76, oz = j * r * 1.52, d = Math.hypot(ox, oz) / q.r;
    if (d > 1 || chance() < 0.06) continue;
    const high = Math.max(0.15, q.high * (1 - d ** 1.6) * (0.65 + 0.6 * noise(ox * 0.9 + q.at[0], oz * 0.9 + q.at[1]))), x = q.at[0] + ox, z = q.at[1] + oz;
    const g = new THREE.CylinderGeometry(r * 0.985, r * 1.0, high + 0.6, 6, 4).toNonIndexed(), p = g.attributes.position, c = new Float32Array(p.count * 3), uv = g.attributes.uv, tone = 0.42 + 0.3 * chance(), s = chance() * 9, tip = (chance() - 0.5) * 0.3, tap = (chance() - 0.5) * 0.3;
    for (let k = 0; k < p.count; k++) { const y = p.getY(k), top = y > high / 2; if (top) p.setY(k, y + p.getX(k) * tip + p.getZ(k) * tap); uv.setXY(k, uv.getX(k) * 1.5 + s, y / 1.3 + s); const v = tone * (top ? 1.25 : 0.8) * (0.9 + 0.2 * noise(y * 3 + s, k)); c.set([v, v * 0.97, v * 0.95], k * 3); }
    g.setAttribute("color", new THREE.BufferAttribute(c, 3)); g.computeVertexNormals();
    g.setIndex([...Array(p.count).keys()]);
    parts.push(place(g, x, height(x, z) + high / 2 - 0.3, z));
  }
}
/** A tall tapering needle on a foot, its point broken off or not. */
function obelisk(q, chance, parts, rubble) {
  const [x, z] = q.at, y0 = height(x, z), w = q.high * 0.14, n = Math.max(3, Math.round(q.high / 0.9)), lean = (q.lean ?? 0);
  parts.push(place(block(w * 2.1, 0.34, w * 2.1, chance), x, y0 + 0.12, z), place(block(w * 1.6, 0.3, w * 1.6, chance), x, y0 + 0.42, z));
  for (let i = 0; i < n; i++) { const h = q.high / n, a = 1 - 0.42 * (i / n), b = block(w * a, h - 0.015, w * a, chance, 0.6); if (i === n - 1 && !q.broken) { const p = b.attributes.position; for (let k = 0; k < p.count; k++) { const t = Math.max(0, p.getY(k) / h + 0.5); p.setX(k, p.getX(k) * (1 - t * 0.96)); p.setZ(k, p.getZ(k) * (1 - t * 0.96)); } b.computeVertexNormals(); } const y = 0.57 + h * (i + 0.5); parts.push(place(b, x + Math.sin(lean) * y, y0 + y * Math.cos(lean), z, 0, 0, -lean)); }
  for (let i = 0; i < 7; i++) { const a = chance() * 7, r = 0.8 + chance(); rubble.push([x + Math.cos(a) * r, z + Math.sin(a) * r, 0.08 + 0.22 * chance()]); }
}

export function buildRuins(scene, stone) {
  const chance = rng(7), parts = [], rubble = [];
  for (const w of WALLS) wall(w, chance, parts, rubble);
  for (const q of POSTS) post(q, chance, parts, rubble);
  for (const c of COLUMNS) column(c, chance, parts, rubble);
  for (const g of SCENE.grow) if (g.kind === "basalt") basalt(g, chance, parts); else if (g.kind === "obelisk") obelisk(g, chance, parts, rubble);
  for (let i = 0; i < 260; i++) {                              // small stones all over the yard, fewer on the paving
    const x = (chance() - 0.5) * 40, z = (chance() - 0.5) * 34;
    if (chance() > 0.75 * paved(x, z)) rubble.push([x, z, 0.03 + 0.09 * chance() ** 2]);
  }
  for (const [x, z, size] of rubble) {
    const big = size > 0.3;
    parts.push(place(block(size * (1 + 0.7 * chance()), size * (0.6 + 0.3 * chance()), size * (0.8 + 0.4 * chance()), chance, big ? 1 : 1.5), x, height(x, z) + size * 0.2, z, chance() * 6.3, (chance() - 0.5) * 0.6, (chance() - 0.5) * 0.6));
  }
  stone.vertexColors = true;
  stone.onBeforeCompile = weather;
  const mesh = new THREE.Mesh(mergeGeometries(parts.map((g) => { for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color"].includes(k)) g.deleteAttribute(k); return g; })), stone);
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

/** Moss where a stone looks up, damp earth near the ground. */
export function weather(s) {
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW; varying vec3 vWN;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.)).xyz; vWN = mat3(modelMatrix) * normal;");
  s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
    varying vec3 vW; varying vec3 vWN;
    float hh(vec3 p){ p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float vn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
      return mix(mix(mix(hh(i), hh(i+vec3(1,0,0)), f.x), mix(hh(i+vec3(0,1,0)), hh(i+vec3(1,1,0)), f.x), f.y), mix(mix(hh(i+vec3(0,0,1)), hh(i+vec3(1,0,1)), f.x), mix(hh(i+vec3(0,1,1)), hh(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
    .replace("#include <color_fragment>", `#include <color_fragment>
    { float n = .6 * vn3(vW * 2.1) + .4 * vn3(vW * 7.); float up = normalize(vWN).y;
      diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.35,.45,.2))) * vec3(1.04,1.,.92), diffuseColor.rgb, .3);
      float moss = smoothstep(.62, .95, n + .42 * up);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.075,.078,.03) * (.6 + n), moss * .55);
      diffuseColor.rgb *= mix(vec3(.42,.36,.31), vec3(1.), smoothstep(0., .75, vW.y + .35 * (n - .5)));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.21, .235, .28), smoothstep(.45, .75, up + .35 * (n - .5)) * ${Math.min(1, SCENE.snow * 1.2).toFixed(3)}); }`);
}
