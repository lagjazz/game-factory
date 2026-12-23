// The surfaces of the works maps, drawn by formula from the place in the world: plates, concrete, tiles, ice, moss, earth, and what
// lies in the pits. One set of functions for floors and walls (p = metres along the surface). Do not edit: change game.json instead.
export const COMMON = /* glsl */ `
  uniform sampler2D uPlan, uLight; uniform vec4 uBox; uniform float uTime, uPower, uWet, uGrate, uBig, uRough, uMetal;
  uniform vec3 uA, uB, uSeam, uGlow, uTop;
  varying vec3 vW; varying vec3 vWN; varying vec2 vS; varying float vPart;
  float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { return vn(p) * 0.5 + vn(p * 2.3 + 7.1) * 0.27 + vn(p * 5.1 + 3.7) * 0.15 + vn(p * 11.3) * 0.08; }
  vec4 planAt(vec2 g) { return texture2D(uPlan, (g - uBox.xy) / uBox.zw); }
  vec3 lampAt(vec2 g) { return texture2D(uLight, (g - uBox.xy) / uBox.zw).rgb * 2.0 * uPower; }
  float box2(vec2 f, vec2 r) { vec2 d = min(f, 1.0 - f) * r; return min(d.x, d.y); } // metres to the edge of a cell of size r
  struct Skin { vec3 c; float rough; float metal; float h; vec3 lit; };
`;

const PATTERN = {
  panel: /* glsl */ `Skin skin(vec2 p) {
    float S = uBig > 0.5 ? 4.0 : 3.0; vec2 q = p / S; vec2 id = floor(q), f = fract(q); vec2 r = vec2(S);
    float k = h21(id + 3.0);
    if (k < 0.34) { id = vec2(id.x * 2.0 + step(0.5, f.x), id.y + 31.0); f.x = fract(f.x * 2.0); r.x *= 0.5; }
    else if (k < 0.62) { id = vec2(id.x + 57.0, id.y * 2.0 + step(0.5, f.y)); f.y = fract(f.y * 2.0); r.y *= 0.5; }
    else if (k < 0.74) { id = id * 2.0 + step(0.5, f) + 91.0; f = fract(f * 2.0); r *= 0.5; }
    float e = box2(f, r); float n = h21(id); float g = fbm(p * 1.9);
    float seam = 1.0 - smoothstep(0.018, 0.045, e); float bevel = smoothstep(0.04, 0.11, e);
    vec3 c = mix(uB, uA, n * 0.75 + g * 0.45); c *= 0.86 + 0.28 * vn(p * vec2(1.3, 9.0) + n * 20.0) * g * 1.6;
    float wear = smoothstep(0.62, 0.8, fbm(p * 0.7 + 4.0)); c = mix(c, c * 1.25, (1.0 - smoothstep(0.05, 0.16, e)) * 0.6 * (0.4 + wear));
    float h = bevel * 0.02; float metal = uMetal; float rough = uRough + (g - 0.5) * 0.35 + wear * 0.12;
    if (n < uGrate) { float s = smoothstep(0.32, 0.46, abs(fract(p.x * 7.0) - 0.5)) ; float t = smoothstep(0.42, 0.48, abs(fract(p.y * 2.0) - 0.5)); float bar = max(s, t); c = mix(uSeam * 0.35, c * 0.95, bar); h += bar * 0.025; rough = 0.55; }
    else { vec2 b = (min(f, 1.0 - f)) * r - 0.17; float bolt = 1.0 - smoothstep(0.022, 0.034, length(b)); c = mix(c, uSeam, bolt * 0.7); h += bolt * 0.012; }
    vec3 lit = vec3(0.0); if (n > 0.965) { vec2 d = abs(f - 0.5) * r; lit = uGlow * 0.5 * (1.0 - smoothstep(0.03, 0.05, max(d.x - r.x * 0.22, d.y - 0.03))); }
    c = mix(c, uSeam, seam * 0.9); return Skin(c, clamp(rough, 0.08, 1.0), metal, h - seam * 0.02, lit); }`,
  concrete: /* glsl */ `Skin skin(vec2 p) {
    vec2 q = p / 4.0; vec2 id = floor(q), f = fract(q); float e = box2(f, vec2(4.0)); float g = fbm(p * 1.1), g2 = fbm(p * 6.0);
    vec3 c = mix(uB, uA, clamp(g * 1.1 + h21(id) * 0.25 - 0.1, 0.0, 1.0)) * (0.82 + 0.34 * g2);
    float stain = smoothstep(0.52, 0.72, fbm(p * vec2(0.5, 0.9) + 12.0)); c *= 1.0 - 0.35 * stain;
    float crack = smoothstep(0.014, 0.0, abs(vn(p * 0.8 + 2.0) - 0.5)) * step(0.5, vn(p * 0.27)); float seam = 1.0 - smoothstep(0.02, 0.05, e);
    c = mix(c, uSeam, max(crack * 0.6, seam * 0.85));
    return Skin(c, uRough + 0.25 * g2, uMetal, g2 * 0.012 - seam * 0.02 - crack * 0.01, vec3(0.0)); }`,
  tile: /* glsl */ `Skin skin(vec2 p) {
    vec2 q = p / 0.6; q.x += mod(floor(q.y), 2.0) * 0.5; vec2 id = floor(q), f = fract(q); float e = box2(f, vec2(0.6)); float n = h21(id); float g = fbm(p * 0.8);
    vec3 c = mix(uB, uA, 0.35 + 0.5 * n * n + 0.3 * g); float band = step(0.5, fract(p.y / 6.0 + 0.04)) ; c = mix(c, c * vec3(0.62, 0.42, 0.34), step(0.93, fract(p.y / 4.8)) * 0.8);
    float gone = step(0.972, n); c = mix(c, uSeam * 0.8, gone); float seam = 1.0 - smoothstep(0.008, 0.022, e); c = mix(c, uSeam, seam * 0.75);
    float dirt = smoothstep(0.5, 0.8, fbm(p * 0.45 + 5.0)); c *= 1.0 - 0.38 * dirt;
    return Skin(c, uRough + 0.3 * dirt + 0.1 * n, uMetal, (1.0 - seam) * 0.01 - gone * 0.02, vec3(0.0)); }`,
  ice: /* glsl */ `Skin skin(vec2 p) {
    vec2 q = p / 3.0; vec2 id = floor(q), f = fract(q); float e = box2(f, vec2(3.0)); float g = fbm(p * 0.9), g2 = fbm(p * 5.0);
    float frost = smoothstep(0.38, 0.62, g); vec3 c = mix(uB, uA, frost) * (0.86 + 0.24 * g2);
    float crack = smoothstep(0.016, 0.0, abs(vn(p * 1.3 + 9.0) - 0.5)) + 0.6 * smoothstep(0.012, 0.0, abs(vn(p * 3.1 + 2.0) - 0.5)); float seam = 1.0 - smoothstep(0.02, 0.06, e);
    c = mix(c, uSeam, seam * 0.6); c += vec3(0.1, 0.22, 0.32) * crack * (1.0 - frost);
    return Skin(c, mix(0.16, 0.8, frost), 0.0, g2 * 0.014 * frost - seam * 0.015, uGlow * 0.02 * crack * (1.0 - frost)); }`,
  moss: /* glsl */ `Skin skin(vec2 p) {
    float g = fbm(p * 0.7), g2 = fbm(p * 4.0), g3 = vn(p * 17.0); float m = smoothstep(0.38, 0.62, g + (g2 - 0.5) * 0.4);
    vec3 soil = uSeam * (0.9 + 0.9 * g2); vec3 c = mix(soil, mix(uB, uA, g2 * 0.8 + g3 * 0.4), m); vec2 id = floor(p * 3.0); vec2 f = fract(p * 3.0) - 0.3 - 0.4 * vec2(h21(id), h21(id + 9.0));
    float spark = step(0.955, h21(id + 4.0)) * (1.0 - smoothstep(0.03, 0.09, length(f))); float tw = 0.6 + 0.4 * sin(uTime * 1.3 + h21(id) * 40.0);
    return Skin(c, uRough + 0.1 * g3, 0.0, m * 0.05 + g3 * 0.03, uGlow * spark * tw * 0.9); }`,
  earth: /* glsl */ `Skin skin(vec2 p) {
    float g = fbm(p * 0.35), g2 = fbm(p * 2.1), g3 = fbm(p * 9.0); float ripple = sin(p.x * 5.0 + g * 14.0 + p.y * 1.4) * 0.5 + 0.5;
    vec3 c = mix(uB, uA, clamp(g * 1.2 + (g2 - 0.5) * 0.6, 0.0, 1.0)) * (0.8 + 0.4 * g3); vec2 id = floor(p * 1.7); vec2 f = fract(p * 1.7) - 0.5 + 0.3 * (vec2(h21(id), h21(id + 7.0)) - 0.5);
    float big = 0.05 + 0.14 * h21(id + 5.0); float stone = step(0.86, h21(id + 2.0)) * (1.0 - smoothstep(big * 0.7, big, length(f * vec2(1.0, 1.0 + h21(id))))); c = mix(c, mix(uB, uA, g3) * 0.72, stone);
    return Skin(c, uRough, 0.0, g3 * 0.03 + ripple * 0.006 + stone * 0.05, vec3(0.0)); }`,
};

const STRATA = /* glsl */ `{ float bed = fbm(vec2(vS.x * 0.12, vS.y * 1.5 + fbm(vS * 0.3) * 1.8)); s.c *= 0.62 + 0.8 * bed; s.h += bed * 0.12; }`;

/** MeshStandardMaterial's shader taught to paint a floor or a wall. part: "floor" | "wall". */
export function paintSurface(shader, pattern, part, stripes) {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\nvarying vec3 vW; varying vec3 vWN; varying vec2 vS; varying float vPart;\n${part === "wall" ? "attribute vec3 along;" : ""}`)
    .replace("#include <begin_vertex>", `#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);\n${part === "wall" ? "vS = along.xy; vPart = along.z;" : "vS = vec2(vW.x, -vW.z); vPart = 0.0;"}`);
  const floor = /* glsl */ `
    vec2 gp = vec2(vW.x, -vW.z); vec4 plan = planAt(gp); float toRock = plan.r * 4.0, toPit = plan.g * 4.0;
    Skin s = skin(gp);
    float pool = uWet * smoothstep(0.5, 0.63, fbm(gp * 0.42 + 21.0)); s.rough = mix(s.rough, 0.05, pool); s.c *= 1.0 - 0.45 * pool; s.h *= 1.0 - pool;
    s.c *= mix(0.42, 1.0, smoothstep(0.0, 1.3, toRock)); // the shade at the foot of a wall
    ${stripes ? `float band = smoothstep(0.24, 0.27, toPit) * (1.0 - smoothstep(0.62, 0.65, toPit)); float stripe = smoothstep(0.46, 0.5, abs(fract((gp.x + gp.y) * 0.9) - 0.5) * 2.0);
    s.c = mix(s.c, mix(vec3(0.03), vec3(0.75, 0.5, 0.08), stripe) * (0.6 + 0.5 * fbm(gp * 3.0)), band * 0.8);
    s.lit += uGlow * 0.55 * (1.0 - smoothstep(0.07, 0.12, abs(toPit - 0.12)));` : ""}
    vec3 lamp = lampAt(gp);`;
  const wall = /* glsl */ `
    Skin s = skin(vS); vec3 lamp;
    ${pattern === "earth" ? STRATA : ""}
    if (vPart > 1.5) { s.c = mix(s.c, uA, 0.5) * 1.1; s.lit = vec3(0.0); lamp = vec3(0.1); }
    else if (vPart > 0.5) { s = skin(vec2(vW.x, -vW.z)); s.c = uTop * (1.1 + 1.6 * dot(s.c, vec3(0.6))); s.lit = vec3(0.0); lamp = vec3(0.22); }
    else {
      lamp = lampAt(vec2(vW.x, -vW.z) + vec2(vWN.x, -vWN.z) * 0.7) * (0.55 + 0.6 * smoothstep(0.0, 1.8, vW.y));
      s.c *= mix(0.5, 1.0, smoothstep(0.0, 0.7, vW.y));
      ${pattern === "earth" || pattern === "moss" ? "" : "float strip = smoothstep(uHigh - 0.42, uHigh - 0.4, vS.y) * (1.0 - smoothstep(uHigh - 0.33, uHigh - 0.31, vS.y)) * step(fract(vS.x / 4.0), 0.62); s.lit += uGlow * strip * 0.8; s.c *= 1.0 - 0.5 * smoothstep(uHigh - 0.52, uHigh - 0.5, vS.y) * (1.0 - smoothstep(uHigh - 0.24, uHigh - 0.22, vS.y));"}
      if (vW.y < 0.0) { float down = exp(vW.y * uFade); s.c *= down; s.lit = uDeep * (1.0 - down) * 0.35; lamp *= down; }
    }`;
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${COMMON}\nuniform float uHigh, uFade; uniform vec3 uDeep;\n${PATTERN[pattern]}\nvec3 gfLit; float gfRough, gfMetal, gfH;`)
    .replace("#include <map_fragment>", `${part === "floor" ? floor : wall}\ndiffuseColor.rgb = s.c; gfRough = s.rough; gfMetal = s.metal; gfH = s.h; gfLit = s.lit + s.c * lamp;`)
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(gfRough, 0.04, 1.0);")
    .replace("#include <metalnessmap_fragment>", "float metalnessFactor = gfMetal;")
    .replace("#include <normal_fragment_maps>", `{
      vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
      float far = clamp(1.6 - length(vViewPosition) * 0.03, 0.2, 1.0); vec3 g = sign(det) * (dFdx(gfH) * r1 + dFdy(gfH) * r2) * far;
      normal = normalize(abs(det) * normal - g); }`)
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += gfLit;");
}

// ---- pits: a plane some way down ----
export const PIT_VERT = "varying vec2 vG; varying vec2 vL; attribute vec2 local; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vG = vec2(w.x, -w.z); vL = local; gl_Position = projectionMatrix * viewMatrix * w; }";
const PIT = {
  water: "float a = fbm(p * 0.9 + vec2(t * 0.25, t * 0.1)), b = fbm(p * 1.7 - vec2(t * 0.2, t * 0.31)); float r = smoothstep(0.03, 0.0, abs(a - b)); c = mix(uB2, uA2, a) + uShine * r * 0.35 + uA2 * r * 0.5 + sky(p, a - b);",
  coolant: "float a = fbm(p * 0.7 + vec2(t * 0.2, t * 0.12)), b = fbm(p * 1.5 - vec2(t * 0.16, t * 0.2)); float r = smoothstep(0.05, 0.0, abs(a - b)); c = mix(uB2, uA2 * 0.8, a * a) + uA2 * r * 1.5; float mist = fbm(p * 0.35 + t * 0.12); c = mix(c, vec3(0.75, 0.9, 1.0) * 0.55, smoothstep(0.45, 0.8, mist) * 0.6);",
  slag: "vec2 q = p * 0.55 + vec2(t * 0.05, t * 0.09); float w = fbm(q + fbm(q * 1.7 + t * 0.04) * 1.6); float crust = smoothstep(0.36, 0.52, w); float hot = 1.0 - crust; c = mix(uA2 * vec3(1.15, 0.62, 0.4) * (0.35 + hot), uB2 * 0.35 * (0.4 + fbm(p * 4.0)), crust); c += uA2 * vec3(1.9, 0.8, 0.25) * smoothstep(0.025, 0.0, abs(w - 0.44)); ",
  plasma: "vec2 q = p * vec2(0.22, 0.22); float a = fbm(q * 2.0 + vec2(t * 0.5, -t * 0.32)), b = fbm(q * 3.1 - vec2(t * 0.42, t * 0.26)); float f = pow(max(0.0, 1.0 - abs(a - b) * 2.0), 6.0); c = mix(uB2 * 0.35, uA2, f) * (0.3 + 0.85 * f * f);",
  void: "vec2 g = abs(fract(p / 3.0) - 0.5); float l = smoothstep(0.485, 0.5, max(g.x, g.y)); float run = pow(0.5 + 0.5 * sin((p.x + p.y) * 0.5 - t * 1.6 + h21(floor(p / 3.0)) * 6.0), 8.0); c = uB2 * (0.6 + fbm(p * 0.2 + t * 0.03)) + uA2 * l * (0.12 + 0.9 * run); c += uA2 * 0.18 * smoothstep(0.55, 0.9, fbm(p * 0.16 - t * 0.05));",
  gorge: "float a = fbm(p * 0.22), b = fbm(p * 1.3); c = mix(uB2, uA2, a) * (0.4 + 0.8 * b); float haze = fbm(p * 0.09 + vec2(t * 0.05, 0.0)); c = mix(c, vec3(0.62, 0.46, 0.32) * 0.6, smoothstep(0.35, 0.85, haze) * 0.55);",
  rails: "float g = fbm(p * 7.0); c = mix(uB2, uA2, g); float sl = step(fract(vL.x / 0.65), 0.38); float in2 = step(0.55, vL.y) * step(vL.y, 3.05); c = mix(c, vec3(0.13, 0.1, 0.08) * (0.7 + g), sl * in2); float rail = max(1.0 - smoothstep(0.05, 0.07, abs(vL.y - 1.05)), 1.0 - smoothstep(0.05, 0.07, abs(vL.y - 2.55))); c = mix(c, vec3(0.75, 0.72, 0.68), rail);",
  storm: "vec2 q = p * 0.035 + vec2(t * 0.055, t * 0.02); float a = fbm(q + fbm(q * 2.0 - t * 0.02) * 0.9), b = fbm(q * 3.0 + t * 0.03); c = mix(uB2, uA2, smoothstep(0.3, 0.75, a) * (0.55 + 0.6 * b)); c += vec3(0.7, 0.8, 1.1) * uFlash * smoothstep(0.35, 0.8, a);",
  stars: "vec2 id = floor(p * 0.7); vec2 f = fract(p * 0.7) - vec2(h21(id), h21(id + 5.0)); float s = step(0.8, h21(id + 11.0)) * (1.0 - smoothstep(0.0, 0.07, length(f))); c = uB2 * (0.5 + fbm(p * 0.05)) + vec3(1.6, 1.5, 1.3) * s * (0.6 + 0.4 * sin(t * 2.0 + h21(id) * 30.0)); float d = length(p - vec2(18.0, -70.0)); float limb = smoothstep(62.0, 57.0, d); vec3 land = mix(vec3(0.03, 0.09, 0.2), vec3(0.22, 0.25, 0.24), smoothstep(0.45, 0.62, fbm(p * 0.05 + 3.0))); land = mix(land, vec3(0.75), smoothstep(0.5, 0.7, fbm(p * 0.08 + t * 0.004)) * 0.6); c = mix(c, land, limb); c += vec3(0.2, 0.5, 1.2) * smoothstep(3.5, 0.0, abs(d - 60.0)) * 0.8;",
};
/** What stands over the edge of an open map: a storm's ceiling, or the dark with a world's rim in it. d = the way one looks. */
export const SKY = {
  storm: "float h = max(0.02, d.y + 0.12); vec2 q = d.xz / h * 0.5 + uTime * vec2(0.012, 0.004); float a = fbm(q + fbm(q * 1.8) * 0.8); vec3 c = mix(uB2 * 0.55, uA2 * 0.9, smoothstep(0.3, 0.8, a)); c = mix(uA2 * 0.42, c, smoothstep(-0.05, 0.3, d.y)); c += vec3(0.7, 0.8, 1.1) * uFlash * smoothstep(0.4, 0.8, a);",
  stars: "vec2 q = vec2(atan(d.z, d.x) * 22.0, d.y * 26.0); vec2 id = floor(q); vec2 f = fract(q) - 0.2 - 0.6 * vec2(h21(id), h21(id + 5.0)); float s = step(0.62, h21(id + 11.0)) * (1.0 - smoothstep(0.0, 0.09, length(f))); vec3 c = uB2 * 0.6 + vec3(1.5, 1.45, 1.3) * s * (0.4 + h21(id + 2.0)); float band = smoothstep(0.35, 0.0, abs(d.y * 0.8 - d.x * 0.35 - 0.25)); c += vec3(0.05, 0.06, 0.11) * band * fbm(q * 0.35); c += vec3(0.12, 0.3, 0.75) * smoothstep(0.14, -0.2, d.y) * 0.5;",
};
export const skyFragment = (kind) => pitFragment(kind).replace(/void main\(\) \{[\s\S]*$/, `varying vec3 vD; void main() { vec3 d = normalize(vD); ${SKY[kind]} gl_FragColor = vec4(c * uGain, 1.0); }`);
export const pitFragment = (kind) => /* glsl */ `
  uniform float uTime, uFlash, uGain; uniform vec3 uA2, uB2, uShine, uHaze; varying vec2 vG; varying vec2 vL;
  float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { return vn(p) * 0.5 + vn(p * 2.3 + 7.1) * 0.27 + vn(p * 5.1 + 3.7) * 0.15 + vn(p * 11.3) * 0.08; }
  vec3 sky(vec2 p, float n) { return vec3(0.5, 0.75, 0.85) * pow(max(0.0, 1.0 - abs(n * 3.0 + 0.35)), 14.0) * 0.25; }
  void main() { vec2 p = vG; float t = uTime; vec3 c; ${PIT[kind]} gl_FragColor = vec4(c * uGain, 1.0); }`;
