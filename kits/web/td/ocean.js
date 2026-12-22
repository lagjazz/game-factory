// Sweethome Ultra-Water grade ocean & river shader for Game Factory 3D Tower Defense.
// Ported visual stack from sweethome/dioramaOcean.ts & ultraWater/bakeTextures.ts:
//   - 4-octave animated Gerstner wave displacement (damped near shore & bridges)
//   - 4-layer scrolling analytical wave normals + LEAN roughness anti-aliasing
//   - Beer-Lambert depth absorption (sunlit turquoise shallows -> deep marine navy)
//   - Emerald wave-crest subsurface scattering (SSS) & shallow-water caustic shimmer
//   - Schlick Fresnel sky/horizon reflection synced live with mood.js sun & fog
//   - GGX specular sun-glint sparkle path
//   - Procedural Voronoi lace + billow crest whitecaps & rolling shoreline surf foam
import * as THREE from "three";
import { RIVER_HALF } from "./sim.js";

const BANK = 1.8;

// Bake a tileable 256x256 Voronoi lace + billow foam texture once on CPU (exact sweethome bakeTextures.ts formula).
let cachedFoamTex = null;
function getFoamTexture() {
  if (cachedFoamTex) return cachedFoamTex;
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  const hash2 = (ix, iy) => {
    const a = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    const b = Math.sin(ix * 269.5 + iy * 183.3) * 43758.5453123;
    return [a - Math.floor(a), b - Math.floor(b)];
  };
  const voronoi = (px, py, period) => {
    const ix = Math.floor(px), iy = Math.floor(py);
    const fx = px - ix, fy = py - iy;
    let f1 = 8, f2 = 8;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ((ix + dx) % period + period) % period;
        const cy = ((iy + dy) % period + period) % period;
        const [ox, oy] = hash2(cx, cy);
        const d = Math.hypot(dx + ox - fx, dy + oy - fy);
        if (d < f1) { f2 = f1; f1 = d; }
        else if (d < f2) { f2 = d; }
      }
    }
    return [f1, f2];
  };
  const sstep = (e0, e1, x) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  for (let j = 0; j < S; j++) {
    const v = j / S;
    for (let i = 0; i < S; i++) {
      const u = i / S;
      const [a1, a2] = voronoi(u * 8, v * 8, 8);
      const [b1, b2] = voronoi(u * 19 + 0.5, v * 19 + 0.5, 19);
      const lace = 1 - sstep(0.0, 0.22, a2 - a1);
      const fine = 1 - sstep(0.0, 0.16, b2 - b1);
      const cell = (1 - a1) * 0.25;
      const r = Math.min(1, Math.max(0, (lace * 0.58 + fine * 0.34 + cell) * 0.92));
      const g = Math.sqrt(Math.min(1, Math.max(0, (a2 - a1) * 2.2)));
      const idx = (j * S + i) * 4;
      data[idx] = r * 255;
      data[idx + 1] = g * 255;
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  cachedFoamTex = tex;
  return tex;
}

const OCEAN_VERT = /* glsl */ `
precision highp float;
attribute float aDepth;
uniform float uTime;
uniform float uWaveScale;
uniform float uWaterY;

varying vec3 vWorldPos;
varying vec2 vBaseXZ;
varying float vDepth;
varying float vWaveH;
varying float vCrest;
varying float vCamDist;

// bends the wave fronts, or four straight trains of waves cross into a tartan seen from above
vec2 bent(vec2 p) {
  return p + vec2(sin(p.y * 0.071 + 1.3) + 0.6 * sin(p.y * 0.19 + p.x * 0.05), sin(p.x * 0.063 + 0.7) + 0.6 * sin(p.x * 0.17 - p.y * 0.06)) * 3.4;
}

// 4-octave Gerstner wave sum with shoreline damping
vec3 gerstner(vec2 xz, float t, float damp, out float crest) {
  vec3 disp = vec3(0.0);
  crest = 0.0;
  // dir, wavelength, steepness, speed
  const vec2 d0 = vec2(0.82, 0.57);
  const vec2 d1 = vec2(-0.42, 0.91);
  const vec2 d2 = vec2(0.95, -0.31);
  const vec2 d3 = vec2(-0.74, -0.67);

  float p0 = dot(d0, xz) * 0.36 + t * 1.15;
  float p1 = dot(d1, xz) * 0.68 + t * 1.55;
  float p2 = dot(d2, xz) * 1.25 + t * 2.05;
  float p3 = dot(d3, xz) * 2.10 + t * 2.60;

  float a0 = 0.19 * damp;
  float a1 = 0.11 * damp;
  float a2 = 0.055 * damp;
  float a3 = 0.025 * damp;

  disp.y += sin(p0) * a0 + sin(p1) * a1 + sin(p2) * a2 + sin(p3) * a3;
  disp.xz += d0 * cos(p0) * a0 * 0.45 + d1 * cos(p1) * a1 * 0.40 + d2 * cos(p2) * a2 * 0.35;
  crest = clamp((sin(p0) * 0.5 + sin(p1) * 0.35 + sin(p2) * 0.25) * damp, 0.0, 1.0);
  return disp;
}

void main() {
  vec4 wp0 = modelMatrix * vec4(position, 1.0);
  vBaseXZ = wp0.xz;
  float dist = length(cameraPosition.xz - wp0.xz);
  vCamDist = dist;
  vDepth = aDepth;

  // Damp wave height smoothly in very shallow water & far field
  float shoreDamp = smoothstep(0.05, 1.6, aDepth);
  float farDamp = smoothstep(220.0, 55.0, dist);
  float damp = uWaveScale * shoreDamp * farDamp;

  float crest = 0.0;
  vec3 d = gerstner(bent(wp0.xz), uTime, damp, crest);
  vec3 wp = vec3(wp0.x + d.x, uWaterY + d.y, wp0.z + d.z);
  vWorldPos = wp;
  vWaveH = max(0.0, d.y);
  vCrest = crest;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const OCEAN_FRAG = /* glsl */ `
precision highp float;
#define PI 3.14159265359

uniform sampler2D uFoamTex;
uniform float uTime;
uniform float uWaveScale;
uniform float uFoamStrength;
uniform float uClarity;
uniform float uGlow; // light through the crests
uniform float uBody; // how much light the water itself gives back
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uHorizonColor;
uniform vec3 uScatterColor;
uniform vec3 uShallowColor;
uniform vec3 uBedColor;
uniform float uFogNear;
uniform float uFogFar;

varying vec3 vWorldPos;
varying vec2 vBaseXZ;
varying float vDepth;
varying float vWaveH;
varying float vCrest;
varying float vCamDist;

float ggx(float NoH, float r) {
  float a = r * r;
  float a2 = a * a;
  float d = NoH * NoH * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d + 1e-5);
}

vec2 bent(vec2 p) {
  return p + vec2(sin(p.y * 0.071 + 1.3) + 0.6 * sin(p.y * 0.19 + p.x * 0.05), sin(p.x * 0.063 + 0.7) + 0.6 * sin(p.x * 0.17 - p.y * 0.06)) * 3.4;
}

// Analytical multi-octave wave slope (4 directional cascades for crisp specular & reflections)
vec2 waveSlope(vec2 at, float t, float scale) {
  vec2 xz = bent(at);
  vec2 s = vec2(0.0);
  s += vec2(0.82, 0.57)   * cos(dot(vec2(0.82, 0.57), xz)   * 0.36 + t * 1.15) * 0.14;
  s += vec2(-0.42, 0.91)  * cos(dot(vec2(-0.42, 0.91), xz)  * 0.68 + t * 1.55) * 0.12;
  s += vec2(0.95, -0.31)  * cos(dot(vec2(0.95, -0.31), xz)  * 1.25 + t * 2.05) * 0.10;
  s += vec2(-0.74, -0.67) * cos(dot(vec2(-0.74, -0.67), xz) * 2.10 + t * 2.60) * 0.08;
  // Fine capillary wind ripples (high-frequency sparkle)
  float fA = sin(xz.x * 3.7 + xz.y * 2.1 + t * 3.1);
  float fB = cos(xz.x * 2.9 - xz.y * 4.3 + t * 2.7);
  s += vec2(fA * 0.055 + fB * 0.04, fB * 0.055 - fA * 0.04) * smoothstep(140.0, 15.0, vCamDist);
  // seen low and from afar the long waves turn into zebra stripes of sky and haze: they flatten, the ripples stay
  return s * scale * mix(0.75, 0.2, smoothstep(22.0, 95.0, vCamDist));
}

void main() {
  vec2 slope = waveSlope(vBaseXZ, uTime, clamp(uWaveScale * 1.15, 0.25, 1.5));
  // Foam texture adds subtle micro-ripple normal detail
  vec4 f0 = texture2D(uFoamTex, vBaseXZ * 0.18 + vec2(uTime * 0.022, -uTime * 0.014));
  vec4 f1 = texture2D(uFoamTex, vBaseXZ * 0.48 - vec2(uTime * 0.028, uTime * 0.019));
  slope += (vec2(f0.g, f1.g) - 0.5) * 0.11 * smoothstep(120.0, 18.0, vCamDist);

  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);
  float NoV = max(dot(N, V), 0.001);
  float NoL = max(dot(N, L), 0.0);

  // LEAN-inspired roughness widening at distance to avoid specular aliasing
  float roughness = clamp(0.045 + vCamDist * 0.0014 + length(slope) * 0.08, 0.045, 0.42);

  // Beer-Lambert depth absorption: sunlit sandy turquoise shallows -> deep marine ocean azure
  float depth = max(0.0, vDepth);
  float sunVis = clamp(L.y * 1.6 + 0.38, 0.30, 1.25);
  // Animated underwater caustic shimmer in shallow water
  float caust = pow(clamp(f0.r * 0.68 + f1.r * 0.58, 0.0, 1.0), 1.8) * exp(-depth * 0.55) * sunVis;
  vec3 bedCol = uBedColor * (uSkyColor * 0.52 + uSunColor * sunVis * 0.95) * (1.0 + caust * 1.15);

  vec3 absorb = vec3(0.58, 0.16, 0.11) * mix(1.65, 0.65, uClarity);
  vec3 T = exp(-absorb * (depth * 2.15 + 0.28));
  vec3 deepScatter = mix(uShallowColor, uScatterColor, smoothstep(0.45, 4.2, depth));
  vec3 inScatter = deepScatter * (uSkyColor * 0.68 + uSunColor * sunVis * 0.92 + vec3(0.06, 0.14, 0.18)) * uBody;
  vec3 underwater = bedCol * T + inScatter * (1.0 - T);

  // Emerald wave-crest subsurface scattering (backlit wave glow from sweethome)
  float sssView = pow(clamp(dot(V, -L + N * 0.55), 0.0, 1.0), 2.6);
  float sss = (sssView * 0.78 + 0.28) * clamp(vWaveH * 2.8 + vCrest * 0.48, 0.0, 1.25) * sunVis;
  underwater += uShallowColor * vec3(0.45, 1.45, 1.25) * uSunColor * sss * uGlow;

  // Schlick Fresnel sky & horizon reflection
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.01);
  vec3 skyRefl = mix(uHorizonColor * 1.12, uSkyColor * 1.18, pow(clamp(R.y, 0.0, 1.0), 0.52));
  float fresnel = 0.04 + 0.96 * pow(1.0 - NoV, 4.2);
  vec3 col = mix(underwater, skyRefl, clamp(fresnel * 0.86, 0.0, 0.88));

  // GGX Sun Specular sparkle path
  vec3 H = normalize(L + V);
  float NoH = max(dot(N, H), 0.0);
  float spec = ggx(NoH, roughness) * fresnel * NoL * 0.85;
  col += uSunColor * min(spec, 6.5);

  // Sweethome Voronoi lace shoreline surf foam + wave-crest whitecaps
  float wavePulse = 0.5 + 0.5 * sin(uTime * 2.4 - depth * 6.5 + sin(vBaseXZ.x * 0.45 + vBaseXZ.y * 0.35) * 1.4);
  float shoreMask = (1.0 - smoothstep(0.02, 0.72, depth)) * (0.65 + 0.35 * wavePulse);
  float crestMask = smoothstep(0.42, 0.88, vCrest) * 0.72;
  float foamDrive = clamp((shoreMask * 1.15 + crestMask * 0.78) * uFoamStrength, 0.0, 1.0);
  if (foamDrive > 0.01) {
    float lace = mix(f0.r, f1.r, 0.42);
    float cov = smoothstep(1.0 - foamDrive, 1.0 - foamDrive * 0.22 + 0.08, lace);
    cov = max(cov, smoothstep(0.20, 0.0, depth) * 0.90 * min(uFoamStrength, 1.2));
    vec3 foamCol = vec3(0.95, 0.98, 1.0) * (uSkyColor * 0.45 + uSunColor * sunVis * 0.75 + 0.35);
    col = mix(col, foamCol, clamp(cov * 0.92, 0.0, 0.95));
  }

  // Smooth coastal horizon fog blend
  float fogT = smoothstep(uFogNear, uFogFar, vCamDist);
  col = mix(col, uHorizonColor, fogT);

  // Soft shoreline alpha feather right at 0..4cm contact to avoid hard z-fighting edge
  float edgeAlpha = smoothstep(0.0, 0.06, depth + 0.02);
  gl_FragColor = vec4(col, max(edgeAlpha, 0.88 * smoothstep(0.0, 0.2, depth)));
}
`;

function makeWaterMaterial({ waterY, isCoast }) {
  return new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERT,
    fragmentShader: OCEAN_FRAG,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uFoamTex: { value: getFoamTexture() },
      uTime: { value: 0 },
      uWaveScale: { value: isCoast ? 0.92 : 0.35 },
      uWaterY: { value: waterY },
      uFoamStrength: { value: isCoast ? 0.95 : 0.3 },
      uClarity: { value: isCoast ? 0.68 : 0.62 },
      uGlow: { value: isCoast ? 0.22 : 0.1 },
      uBody: { value: isCoast ? 0.62 : 0.36 },
      uSunDir: { value: new THREE.Vector3(0.6, 0.45, 0.6).normalize() },
      uSunColor: { value: new THREE.Color(0xffcfa0) },
      uSkyColor: { value: new THREE.Color(0x6e8ec8) },
      uHorizonColor: { value: new THREE.Color(0xa89282) },
      uScatterColor: { value: new THREE.Color(isCoast ? 0x0b5470 : 0x1d4a60) },
      uShallowColor: { value: new THREE.Color(isCoast ? 0x2fb0a8 : 0x4a8296) },
      uBedColor: { value: new THREE.Color(isCoast ? 0x7f8a78 : 0x5a5a4c) },
      uFogNear: { value: 70 },
      uFogFar: { value: 210 },
    },
  });
}

function syncMood(scene, mat) {
  const u = mat.uniforms;
  // Read live DirectionalLight (sun), HemisphereLight (sky), and Fog (horizon) updated by mood.js!
  let sun = null;
  let hemi = null;
  for (const c of scene.children) {
    if (!sun && c.isDirectionalLight) sun = c;
    if (!hemi && c.isHemisphereLight) hemi = c;
  }
  if (sun) {
    const dir = sun.position.clone().sub(sun.target.position).normalize();
    u.uSunDir.value.copy(dir);
    u.uSunColor.value.copy(sun.color).multiplyScalar(Math.min(1.35, sun.intensity / 3.8));
  }
  if (hemi) u.uSkyColor.value.copy(hemi.color);
  if (scene.fog) {
    u.uHorizonColor.value.copy(scene.fog.color);
    if (scene.fog.near !== undefined) u.uFogNear.value = scene.fog.near;
    if (scene.fog.far !== undefined) u.uFogFar.value = scene.fog.far;
  }
}

/**
 * Build Sweethome-grade water for TD:
 * - isCoast=true: vast 280x280m open ocean surrounding the headland & filling the estuary bay, with real shoreline foam
 * - isCoast=false: upgraded animated river/canal ribbon with depth-aware bank foam & specular glints
 */
export function buildSweethomeWater(scene, { river, slab, height, waterY, isCoast = false }) {
  if (!river && !isCoast) return { update() {} };

  const mat = makeWaterMaterial({ waterY, isCoast });
  let mesh;

  if (isCoast) {
    const midX = (slab[0] + slab[2]) * 0.5;
    const midY = (slab[1] + slab[3]) * 0.5;
    const SIZE = 280;
    const SEGS = 180;
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEGS, SEGS).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const depths = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i) + midX;
      const wy = -(pos.getZ(i) - midY);
      // Inside slab: exact analytical terrain depth; outside slab: smooth deep open ocean (5m..14m)
      const inSlab = wx >= slab[0] && wx <= slab[2] && wy >= slab[1] && wy <= slab[3];
      if (inSlab) {
        depths[i] = Math.max(-0.4, waterY - height(wx, wy));
      } else {
        const edgeDist = Math.hypot(
          Math.max(slab[0] - wx, wx - slab[2], 0),
          Math.max(slab[1] - wy, wy - slab[3], 0),
        );
        const edgeH = height(
          Math.max(slab[0], Math.min(slab[2], wx)),
          Math.max(slab[1], Math.min(slab[3], wy)),
        );
        const edgeDepth = Math.max(0.2, waterY - edgeH);
        depths[i] = edgeDepth + Math.min(12.0, edgeDist * 0.45);
      }
    }
    geo.setAttribute("aDepth", new THREE.BufferAttribute(depths, 1));
    mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(midX, waterY, -midY);
  } else {
    // High-subdivision river ribbon with exact bank depth so Voronoi foam hugs riverbanks & piers!
    const pts = [];
    for (let i = 0; i + 1 < river.length; i++) {
      const [a, b] = [river[i], river[i + 1]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let d = 0; d < len; d += 0.75) pts.push([a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len]);
    }
    pts.push(river.at(-1));
    const half = RIVER_HALF + BANK;
    const COLS = 8;
    const pos = [];
    const depths = [];
    const index = [];
    pts.forEach((p, i) => {
      const q = pts[Math.min(i + 1, pts.length - 1)];
      const o = pts[Math.max(i - 1, 0)];
      const [dx, dy] = [q[0] - o[0], q[1] - o[1]];
      const l = Math.hypot(dx, dy) || 1;
      const [nx, ny] = [-dy / l, dx / l];
      for (let c = 0; c <= COLS; c++) {
        const s = (c / COLS) * 2 - 1;
        const wx = p[0] + nx * half * s;
        const wy = p[1] + ny * half * s;
        pos.push(wx, waterY, -wy);
        depths.push(height ? Math.max(-0.2, waterY - height(wx, wy)) : (1 - s * s) * 1.4);
      }
      if (i) {
        const stride = COLS + 1;
        for (let c = 0; c < COLS; c++) {
          const a = (i - 1) * stride + c;
          const b = i * stride + c;
          index.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("aDepth", new THREE.Float32BufferAttribute(depths, 1));
    geo.setIndex(index);
    mesh = new THREE.Mesh(geo, mat);
  }

  mesh.renderOrder = 2;
  scene.add(mesh);
  syncMood(scene, mat);

  return {
    mesh,
    update(dt) {
      mat.uniforms.uTime.value += dt;
      syncMood(scene, mat);
    },
  };
}
