// The ground of a generated town: roads, pavements, kerbs, squares, yards, back lanes and gardens in scanned
// materials (assets/town: factory/workers/town_kit.py), with what years and a war leave on them drawn by the shader:
// lane markings worn thin, tyre tracks, patched asphalt, dust blown off broken houses, puddles that mirror the sky.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { metreUVs } from "./townkit.js";

const KERB = 0.16; // metres wide
const TOP = { road: 0.05, walk: 0.14, kerb: 0.16, lane: 0.03, yard: 0.035, garden: 0.04, plaza: 0.06, lawn: 0.055, path: 0.075 };
const EPS = 1e-6;

/** Rectangle a without what b covers: up to four rectangles. */
export function cutRect(a, b) {
  const [x0, y0, x1, y1] = a;
  const [u0, v0, u1, v1] = [Math.max(x0, b[0]), Math.max(y0, b[1]), Math.min(x1, b[2]), Math.min(y1, b[3])];
  if (u1 - u0 < EPS || v1 - v0 < EPS) return [a];
  return [[x0, y0, u0, y1], [u1, y0, x1, y1], [u0, y0, u1, v0], [u0, v1, u1, y1]].filter(([p, q, r, s]) => r - p > EPS && s - q > EPS);
}
const cutAll = (rects, by) => by.reduce((list, b) => list.flatMap((r) => cutRect(r, b)), rects);

/**
 * Streets ([x0, y0, x1, y1], long side along the street) as what is drawn, nothing over anything else:
 * roads [{box, along: "x" | "y", mid, half, meets: [start, end]}] (meets: that end runs into another road),
 * walks and kerbs (boxes).
 */
export function streetPlan(streets) {
  const all = streets.map((box) => {
    const [x0, y0, x1, y1] = box;
    const along = x1 - x0 < y1 - y0 ? "y" : "x";
    const wide = along === "y" ? x1 - x0 : y1 - y0;
    const walk = Math.min(1.5, wide / 4);
    const road = along === "y" ? [x0 + walk, y0, x1 - walk, y1] : [x0, y0 + walk, x1, y1 - walk];
    const walks = along === "y" ? [[x0, y0, x0 + walk, y1], [x1 - walk, y0, x1, y1]] : [[x0, y0, x1, y0 + walk], [x0, y1 - walk, x1, y1]];
    return { box, along, road, walks, mid: along === "y" ? (x0 + x1) / 2 : (y0 + y1) / 2, half: wide / 2 - walk };
  });
  // a cross street's road runs through; the main street's stops at it, and its pavements at the whole cross street
  const [mains, crosses] = [all.filter((s) => s.along === "x"), all.filter((s) => s.along === "y")];
  const roads = [];
  const add = (s, boxes, stops) => {
    for (const box of boxes) {
      const [a, b] = s.along === "x" ? [box[0], box[2]] : [box[1], box[3]];
      const touch = (v) => stops.some(({ road }) => (s.along === "x" ? Math.min(Math.abs(road[0] - v), Math.abs(road[2] - v)) : 1) < EPS && road[1] < box[3] && road[3] > box[1]);
      roads.push({ box, along: s.along, mid: s.mid, half: s.half, meets: [touch(a), touch(b)] });
    }
  };
  const taken = [];
  for (const s of crosses) {
    add(s, cutAll([s.road], taken), []);
    taken.push(s.road);
  }
  for (const s of mains) {
    add(s, cutAll([s.road], taken), crosses);
    taken.push(s.road);
  }
  const walks = [];
  for (const s of [...crosses, ...mains]) for (const w of s.walks) walks.push(...cutAll([w], [...taken, ...walks]));
  return { roads, walks, kerbs: kerbsOf(walks, roads.map((r) => r.box)) };
}

/** A strip on every pavement edge that a road lies against. */
function kerbsOf(walks, roads) {
  const out = [];
  for (const [x0, y0, x1, y1] of walks)
    for (const [a, b, c, d] of roads) {
      const [u0, u1, v0, v1] = [Math.max(x0, a), Math.min(x1, c), Math.max(y0, b), Math.min(y1, d)];
      if (u1 - u0 > 0.05 && Math.abs(y1 - b) < EPS) out.push([u0, y1 - KERB, u1, y1]);
      if (u1 - u0 > 0.05 && Math.abs(y0 - d) < EPS) out.push([u0, y0, u1, y0 + KERB]);
      if (v1 - v0 > 0.05 && Math.abs(x1 - a) < EPS) out.push([x1 - KERB, v0, x1, v1]);
      if (v1 - v0 > 0.05 && Math.abs(x0 - c) < EPS) out.push([x0, v0, x0 + KERB, v1]);
    }
  return out;
}

const NOISE = `
  float gh(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }
  float gf(vec2 p) { return gn(p) * 0.5 + gn(p * 2.1 + 7.3) * 0.27 + gn(p * 4.3 + 1.7) * 0.15 + gn(p * 9.1) * 0.08; }`;

// what each kind of ground carries. dust: 0-1; wet: how readily water stands on it; tint: over the scan
const KINDS = {
  road: { surface: "asphalt", tint: 0xf2f0ea, dust: 0.45, wet: 1, road: true },
  walk: { surface: "pavers", tint: 0xffffff, dust: 0.75, wet: 0.45 },
  kerb: { surface: "concrete", tint: 0xd6d4ce, dust: 0.3, wet: 0 },
  plaza: { surface: "setts", tint: 0xd9d4cb, dust: 0.6, wet: 0.7 },
  lane: { surface: "cobble", tint: 0xb9b2a6, dust: 0.6, wet: 0.9 },
  yard: { surface: "slabs", tint: 0xc9c4ba, dust: 0.6, wet: 0.8 },
  garden: { surface: "weeds", tint: 0x9a9f8c, dust: 0.25, wet: 0.3 },
  lawn: { surface: "weeds", tint: 0x8fa888, dust: 0.2, wet: 0.25 },
  path: { surface: "pavers", tint: 0xf0e8d6, dust: 0.7, wet: 0.4 },
};

/** The scan `s` (townkit.js) as ground of this kind; wet 0-1: how much rain lies about; sky: what the puddles show. */
function groundMaterial(s, kind, wet, sky) {
  const k = KINDS[kind];
  const m = new THREE.MeshStandardMaterial({ map: s.diff, normalMap: s.nor, roughnessMap: s.arm, color: k.tint, roughness: 1, normalScale: new THREE.Vector2(1.2, 1.2) });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uDust: { value: k.dust }, uWet: { value: wet * k.wet }, uSky: { value: new THREE.Color(sky) } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 lane; varying vec4 vLane; varying vec2 vAt;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLane = lane; vAt = (modelMatrix * vec4(position, 1.0)).xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec4 vLane; varying vec2 vAt; uniform float uDust, uWet; uniform vec3 uSky; float gPool, gDust, gPaint; ${NOISE}`)
      .replace("#include <map_fragment>", `
        vec3 scan = texture2D(map, vMapUv).rgb;
        // the same scan again, turned and larger, let through in patches: no grid of repeats from above
        vec3 far = texture2D(map, mat2(0.8, 0.6, -0.6, 0.8) * vMapUv * 0.43).rgb;
        float broad = gf(vAt * 0.09);
        scan = mix(scan, scan * (far / max(vec3(0.05), vec3(dot(far, vec3(0.333))))) * mix(0.75, 1.2, dot(far, vec3(1.2))), 0.55);
        diffuseColor.rgb *= scan * mix(0.72, 1.18, broad);
        gPaint = 0.0;
        ${k.road ? ROAD : ""}
        // dust and crumbled plaster, thickest where nobody drives
        float drift = gf(vAt * 0.23 + 11.0) * 0.62 + gf(vAt * 1.7) * 0.38;
        gDust = smoothstep(0.62 - uDust * 0.22, 0.86, drift) * uDust;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.36, 0.29) * (0.7 + 0.5 * gn(vAt * 23.0)), gDust * 0.72);
        // standing water: in the hollows, and along the gutter of a road
        float hollow = gf(vAt * 0.16 + 31.0) * 0.75 + gn(vAt * 0.9 + 3.0) * 0.25 ${k.road ? "+ 0.13 * smoothstep(1.0, 0.15, vLane.z - abs(vLane.y))" : ""};
        gPool = uWet > 0.0 ? smoothstep(0.665 - uWet * 0.13, 0.68 - uWet * 0.13, hollow) : 0.0;
        float damp = uWet > 0.0 ? smoothstep(0.56 - uWet * 0.16, 0.68 - uWet * 0.13, hollow) : 0.0;
        diffuseColor.rgb *= mix(1.0, 0.52, damp) * mix(1.0, 0.5, gPool);`)
      .replace("vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );", `vec4 texelRoughness = texture2D(roughnessMap, vRoughnessMapUv);
        texelRoughness.g = mix(mix(max(texelRoughness.g, 0.62), 0.95, gDust), 0.34, damp * 0.7);
        texelRoughness.g = mix(texelRoughness.g, 0.03, gPool);`)
      .replace("vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;", `vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
        mapN = normalize(mix(mapN, vec3(0.0, 0.0, 1.0), max(gPool, gDust * 0.6)));`)
      // the sky in the water: from straight above physics gives a dark hole, the eye expects the clouds
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += gPool * uSky * (0.55 + 0.75 * smoothstep(0.35, 0.7, gf(vAt * 0.5 + vViewPosition.xy * 0.05)));");
  };
  m.customProgramCacheKey = () => `ground-${k.road ? "road" : "plain"}`;
  return m;
}

// lane: metres along the road, metres across from its middle, half its width, metres to the nearest end that meets
// another road (99: none)
const ROAD = `
  vec2 lp = vLane.xy; float side = abs(lp.y);
  // squares cut out and filled again: darker, smoother, sealed at the edge with tar
  vec2 pc = floor(vec2(lp.x / 7.0, (lp.y + vLane.z) / 2.6)); vec2 pf = vec2(lp.x / 7.0, (lp.y + vLane.z) / 2.6) - pc;
  vec2 ps = 0.16 + 0.2 * vec2(gh(pc + 3.0), gh(pc + 9.0)); vec2 pd = min(pf - ps, 1.0 - ps - pf) * vec2(7.0, 2.6);
  float inPatch = step(0.72, gh(pc + vAt.x * 0.0 + floor(vLane.z * 10.0))); float pe = min(pd.x, pd.y);
  diffuseColor.rgb *= 1.0 - inPatch * (0.3 * smoothstep(0.0, 0.05, pe) + 0.35 * smoothstep(0.09, 0.02, abs(pe)));
  // where tyres run it is polished dark, between them grey
  float lanes = vLane.z > 2.2 ? min(abs(side - 1.0), abs(side - 2.5)) : abs(side - 0.75);
  diffuseColor.rgb *= 1.0 - 0.2 * smoothstep(0.42, 0.05, lanes) * (0.6 + 0.4 * gn(lp * vec2(0.3, 2.0)));
  // dirt in the gutter
  diffuseColor.rgb *= mix(0.55, 1.0, smoothstep(0.02, 0.5, vLane.z - side + 0.15 * gn(vAt * 2.0)));
  float worn = smoothstep(0.3, 0.6, gf(vAt * 1.3 + 2.0) * 0.55 + gf(vAt * 6.7) * 0.3 + dot(scan, vec3(0.5)));
  if (vLane.z > 2.2) {
    float dash = smoothstep(0.075, 0.055, side) * step(fract(lp.x / 5.0), 0.45) * step(5.2, vLane.w);
    float zebra = step(1.1, vLane.w) * step(vLane.w, 3.6) * step(fract((lp.y + 0.25) / 0.95), 0.52) * step(side, vLane.z - 0.35);
    float stop = step(4.3, vLane.w) * step(vLane.w, 4.62) * step(0.15, lp.y * vLane.z) * step(side, vLane.z - 0.3);
    gPaint = max(dash, max(zebra, stop)) * worn * 0.82;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.61, 0.57), gPaint);
  }`;

function slab([x0, y0, x1, y1], top, thick, lift, lane = null) {
  const [w, d] = [x1 - x0, y1 - y0];
  const g = new THREE.BoxGeometry(w, thick, d, lane ? Math.max(1, Math.ceil(w / 4)) : 1, 1, lane ? Math.max(1, Math.ceil(d / 4)) : 1);
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  g.translate(cx, lift(cx, cy) + top - thick / 2, -cy);
  const pos = g.attributes.position;
  const at = new Float32Array(pos.count * 4);
  if (lane) for (let i = 0; i < pos.count; i++) at.set(lane(pos.getX(i), -pos.getZ(i)), i * 4);
  g.setAttribute("lane", new THREE.BufferAttribute(at, 4));
  return metreUVs(g);
}

/** The road's own coordinates at a place (see ROAD). Junction distances are cut at 99 and stay linear along a piece. */
function laneOf({ box, along, mid, half, meets, long: near }) {
  const [a, b] = along === "x" ? [box[0], box[2]] : [box[1], box[3]];
  return (x, y) => {
    const [s, t] = along === "x" ? [x, y] : [y, x];
    const ends = [near && meets[0] ? s - a : 99, near && meets[1] ? b - s : 99];
    return [s, t - mid, half, Math.min(...ends)];
  };
}

/** Every flat surface of the town into the scene, one mesh a kind; false when the town kit has no ground scans. */
export function buildStreets(scene, town, lift, kit, { wet = 0, sky = 0x000000 } = {}) {
  if (!kit?.surfaces.asphalt) return false;
  const plan = streetPlan(town.streets ?? []);
  const rivers = town.water ?? [];
  const lists = {
    road: plan.roads.flatMap((r) => halves(r).map((p) => slab(p.box, TOP.road, 0.1, lift, laneOf(p)))),
    walk: plan.walks.map((b) => slab(b, TOP.walk, 0.2, lift)),
    kerb: plan.kerbs.map((b) => slab(b, TOP.kerb, 0.22, lift)),
    lane: cutAll(town.lanes ?? [], rivers).map((b) => slab(b, TOP.lane, 0.1, lift)),
    yard: (town.yards ?? []).map((b) => slab(b, TOP.yard, 0.1, lift)),
    garden: [...(town.gardens ?? []), ...(town.empty ?? [])].map((b) => slab(b, TOP.garden, 0.1, lift)),
    lawn: (town.lawns ?? []).map((b) => slab(b, TOP.lawn, 0.1, lift)),
    path: (town.paths ?? []).map((b) => slab(b, TOP.path, 0.1, lift)),
    plaza: (town.plazas ?? []).map((b) => slab(b, TOP.plaza, 0.1, lift)),
  };
  for (const [kind, list] of Object.entries(lists)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list), groundMaterial(kit.surfaces[KINDS[kind].surface], kind, wet, sky));
    mesh.receiveShadow = true;
    mesh.name = `ground-${kind}`;
    scene.add(mesh);
  }
  return true;
}

/** A road that meets others at both ends as two pieces, so the distance to the nearer end is linear on each. */
function halves(r) {
  const [x0, y0, x1, y1] = r.box;
  const long = Math.max(x1 - x0, y1 - y0) > 14; // room for stop lines and crossings
  if (!(r.meets[0] && r.meets[1])) return [{ ...r, long }];
  const m = r.along === "x" ? (x0 + x1) / 2 : (y0 + y1) / 2;
  const boxes = r.along === "x" ? [[x0, y0, m, y1], [m, y0, x1, y1]] : [[x0, y0, x1, m], [x0, m, x1, y1]];
  return [{ ...r, long, box: boxes[0], meets: [true, false] }, { ...r, long, box: boxes[1], meets: [false, true] }];
}
