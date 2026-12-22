// A street arena (arena.style "street"): a paved yard walled in by buildings, lit by signs and lamps, in the rain.
// The walls, signs and clutter are ordinary arena props (view.js propsOf); this file adds what is not a model:
// the wet floor and its reflections, the lamps, the cables strung overhead, rain and ripples, and steam from stalls.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { lampPool } from "./lamps.js";
import { dryRects } from "./water.js";

const POOL = 5; // real lights a chapter keeps, handed to the lamps nearest the hero (lamps.js)

const v3 = (x, y, z) => new THREE.Vector3(x, z, -y);

function hash(n) {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

/** A soft round spot drawn once on a canvas: steam puffs and the glow of a light on wet ground. */
function softTexture(stretch = 1) {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64 * stretch;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 32 * stretch, 0, 32, 32 * stretch, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.35)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.setTransform(1, 0, 0, stretch, 0, 0);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The paved yard: worn concrete, dark and glossy where it is wet, nearly a mirror in the puddles. The puddles are
 * slow noise in world space, so they lie still while the camera moves.
 */
function wetFloor(arena, stoneMaterial, renderer) {
  const [w, d] = arena.yard;
  const mat = stoneMaterial(arena.floor, renderer, arena.floor.size_m);
  mat.envMapIntensity = 1.6;
  if (arena.wet === "puddles" || arena.wet === "flagstones") washed(mat, arena.wet === "flagstones"); // hosed down, or the night's dew, drying in the sun
  else if (arena.wet === false) mat.envMapIntensity = 0.6; // dry ground by day: no puddles
  else mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vYard;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvYard = position.xz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
      varying vec2 vYard;
      float wh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float wn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(wh(i), wh(i + vec2(1, 0)), f.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), f.x), f.y); }
      // warped sine blobs (value noise shows its grid as square puddle edges), frayed at the edge by finer sines
      float puddle() {
        vec2 p = vYard;
        float n = sin(p.x * 0.55 + 1.7 * sin(p.y * 0.31)) + sin(p.y * 0.63 + 1.3 * sin(p.x * 0.27 + 1.0))
          + 0.5 * sin((p.x + p.y) * 1.3 + 2.0 * sin(p.x * 0.7))
          + 0.3 * sin(p.x * 3.7 + 2.0 * sin(p.y * 2.9)) * sin(p.y * 3.3 + 2.0 * sin(p.x * 2.3));
        return smoothstep(0.75, 1.25, n);
      }`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        diffuseColor.rgb *= mix(0.55, 0.4, puddle());`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor * 0.5, 0.13, puddle());`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, puddle() * 0.7));`);
  };
  const slabs = dryRects([-w / 2, -d / 2, w / 2, d / 2], (arena.water ?? []).map(({ rect: [x0, y0, x1, y1] }) => {
    const [cx, cy] = arena.center ?? [0, 0];
    return { rect: [x0 - cx, y0 - cy, x1 - cx, y1 - cy] };
  })).map(([x0, y0, x1, y1]) => {
    const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, -(y0 + y1) / 2);
    const p = g.attributes.position; // one metre of ground, one of texture, whatever piece it is in
    for (let i = 0; i < p.count; i++) g.attributes.uv.setXY(i, p.getX(i) + w / 2, d / 2 - p.getZ(i));
    return g;
  });
  const geo = slabs.length === 1 ? slabs[0] : mergeGeometries(slabs);
  geo.setAttribute("uv1", geo.attributes.uv);
  const floor = new THREE.Mesh(geo, mat);
  floor.receiveShadow = true;
  if (arena.center) floor.position.copy(v3(arena.center[0], arena.center[1], 0)); // a chapter's ground (level.js groundOf)
  return floor;
}

const TOWN = `vec3 paving() {
        // big slabs, each its own shade, and dark joints between
        vec2 g = vec2(vSt.x / 1.8 + step(1.0, mod(floor(vSt.y / 1.2), 2.0)) * 0.5, vSt.y / 1.2);
        vec2 f = fract(g);
        float joint = smoothstep(0.0, 0.022, f.x) * smoothstep(1.0, 0.978, f.x) * smoothstep(0.0, 0.03, f.y) * smoothstep(1.0, 0.97, f.y);
        float one = sh1(floor(g));
        vec3 c = mix(vec3(1.08, 0.93, 0.72), vec3(1.48, 1.31, 1.06), one);
        c = mix(c, vec3(0.92, 0.62, 0.45), step(0.90, one) * 0.6);
        c *= mix(0.45, 1.0, joint);
        c *= 0.80 + 0.32 * sn(vSt * 0.35 + 3.0);
        c *= 1.0 - 0.30 * smoothstep(0.55, 0.9, sn(vSt * 1.7 + 21.0));
        c *= 1.0 + 0.10 * smoothstep(3.5, 0.0, abs(vSt.y + 0.6));
        // a worn yellow line along the gutter, drain covers every 13 m
        float line = smoothstep(0.075, 0.05, abs(vSt.y - 3.35)) * step(0.32, sn(vSt * vec2(3.0, 9.0)));
        c = mix(c, vec3(1.5, 1.05, 0.30), line * 0.75);
        vec2 d = vec2(mod(vSt.x + 6.0, 13.0) - 6.5, vSt.y - 2.7);
        float lid = step(abs(d.x), 0.42) * step(abs(d.y), 0.24);
        c = mix(c, vec3(0.16) + 0.25 * step(0.5, fract(d.x * 9.0)), lid);
        return c;
      }`;
// old granite slabs laid along the lane, no two the same length: worn pale in the middle, moss in the joints
const FLAGSTONES = `vec3 paving() {
        float row = floor(vSt.y / 0.78);
        float len = 1.15 + 0.75 * sh1(vec2(row, 3.0));
        vec2 g = vec2(vSt.x / len + sh1(vec2(row, 7.0)) * 5.0, vSt.y / 0.78);
        vec2 f = fract(g); vec2 px = vec2(f.x * len, f.y * 0.78);
        float edge = min(min(px.x, len - px.x), min(px.y, 0.78 - px.y)) + 0.012 * (sn(vSt * 9.0) - 0.5);
        float joint = smoothstep(0.006, 0.034, edge);
        float one = sh1(floor(g) + 11.0);
        vec3 c = mix(vec3(1.20, 1.15, 1.04), vec3(1.80, 1.70, 1.50), one);
        c *= 0.78 + 0.34 * sn(vSt * 0.4 + 3.0);
        c *= 0.90 + 0.18 * sn(vSt * 6.0);
        c *= 1.0 + 0.14 * smoothstep(2.6, 0.0, abs(vSt.y + 0.3));
        vec3 moss = mix(vec3(0.30, 0.28, 0.20), vec3(0.34, 0.42, 0.16), sn(vSt * 0.9 + 40.0));
        return mix(moss, c, joint);
      }`;

/** Dry paving with a few puddles that mirror the sky, damp round their edges; patched, stained, worn paler down the
 * middle where feet go, with a painted gutter line and iron drain covers. All worked out from the place in the world. */
function washed(mat, stones = false) {
  mat.envMapIntensity = 1.0;
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vSt;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvSt = (modelMatrix * vec4(position, 1.0)).xz * vec2(1.0, -1.0);");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
      varying vec2 vSt;
      float sh1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float sn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(sh1(i), sh1(i + vec2(1, 0)), f.x), mix(sh1(i + vec2(0, 1)), sh1(i + vec2(1, 1)), f.x), f.y); }
      vec2 warp() { return vSt + 0.55 * vec2(sin(vSt.y * 1.9 + 1.7 * sin(vSt.x * 0.8)), sin(vSt.x * 1.3 + 1.1 * sin(vSt.y * 1.7))); }
      float pool() {
        vec2 q = warp();
        float n = sn(q * vec2(0.23, 0.55)) * 0.62 + sn(q * vec2(0.7, 1.3) + 9.0) * 0.28 + sn(q * 3.1) * 0.10;
        return smoothstep(0.66, 0.70, n);
      }
      float damp() {
        vec2 q = warp();
        float n = sn(q * vec2(0.23, 0.55)) * 0.62 + sn(q * vec2(0.7, 1.3) + 9.0) * 0.28 + sn(q * 3.1) * 0.10;
        return smoothstep(0.52, 0.69, n);
      }
${stones ? FLAGSTONES : TOWN}`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        diffuseColor.rgb *= paving() * mix(1.0, 0.6, damp()) * mix(1.0, 0.35, pool());`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(mix(roughnessFactor, 0.42, damp()), 0.09, pool());`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, pool() * 0.96));`);
  };
}

/** Each lamp: a point light (or, with "light": false, only a pool of colour on the floor), and on the wet floor below it a long smear of its colour toward the camera. */
function lampsOf(arena, scene) {
  const glow = softTexture(1);
  // a chapter: a fixed few lights, moved each frame to the nearest of its real lamps
  const real = arena.chapter ? arena.lights.filter((l) => l.light !== false) : [];
  const pool = real.length ? Array.from({ length: Math.min(POOL, real.length) }, () => {
    const light = new THREE.PointLight(0xffffff, 0, 12, 2);
    scene.add(light);
    return light;
  }) : [];
  for (const l of arena.lights) {
    const c = new THREE.Color(l.color);
    if (l.light === false) {
      // a small lamp: only a pool of its colour on the floor. Every real light is worked out in every lit shader,
      // and on Windows (ANGLE -> Direct3D) each one makes those shaders slower to build: seconds each
      const r = Math.min(l.range ?? 5, 6) * 0.55;
      const pool = new THREE.Mesh(new THREE.CircleGeometry(r, 24).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: glow, color: c, transparent: true, opacity: Math.min(0.55, l.power / 22), blending: THREE.AdditiveBlending, depthWrite: false, fog: true }));
      pool.position.copy(v3(l.at[0], l.at[1], 0.03));
      pool.renderOrder = 2;
      scene.add(pool);
    } else if (!arena.chapter) {
      const light = new THREE.PointLight(c, l.power, l.range ?? 12, 2);
      light.position.copy(v3(...l.at));
      scene.add(light);
    }
    if (!l.streak) continue;
    // the camera looks north, so a reflection runs south from the foot of the light
    const len = 2.2 + l.at[2] * 0.9;
    const streak = new THREE.Mesh(new THREE.PlaneGeometry(1.4, len).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: glow, color: c, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }));
    streak.position.copy(v3(l.at[0], l.at[1] - len * 0.42, 0.02));
    streak.renderOrder = 2;
    scene.add(streak);
  }
  return (focus) => {
    if (!pool.length) return;
    const lit = lampPool(real, focus.x, -focus.z, pool.length);
    pool.forEach((light, i) => {
      const { lamp, power } = lit[i];
      light.position.copy(v3(...lamp.at));
      light.color.set(lamp.color);
      light.intensity = power;
      light.distance = lamp.range ?? 12;
    });
  };
}

/** Power and phone lines strung across the yard, sagging, all in one draw call. */
function cablesOf(arena) {
  if (!arena.cables.length) return null;
  const parts = arena.cables.map(([x1, y1, z1, x2, y2, z2, sag], i) => {
    const pts = [];
    for (let k = 0; k <= 14; k++) {
      const t = k / 14;
      pts.push(v3(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, z1 + (z2 - z1) * t - sag * 4 * t * (1 - t)));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.016 + hash(i) * 0.014, 4, false);
  });
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.45, metalness: 0.1 }));
  mesh.castShadow = false;
  return mesh;
}

/** Rain: streaks that fall in a box around the camera's focus, slanted by a little wind. One draw call. */
function rainOf(amount, count) {
  const n = Math.round(count * amount);
  const pos = new Float32Array(n * 6);
  const seed = new Float32Array(n * 2 * 3);
  for (let i = 0; i < n; i++) {
    const s = [hash(i * 1.7), hash(i * 3.3 + 1), hash(i * 5.9 + 2)];
    for (let e = 0; e < 2; e++) {
      pos.set([0, e, 0], (i * 2 + e) * 3);
      seed.set(s, (i * 2 + e) * 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("seed", new THREE.BufferAttribute(seed, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uCentre: { value: new THREE.Vector3() } },
    vertexShader: `attribute vec3 seed; uniform float uTime; uniform vec3 uCentre; varying float vEnd;
      void main() {
        vec3 box = vec3(26.0, 16.0, 22.0);
        float fall = 14.0 + seed.z * 6.0;
        vec3 p = vec3(seed.x * box.x, mod(seed.y * box.y - uTime * fall, box.y), seed.z * box.z) - vec3(box.x * 0.5, 0.0, box.z * 0.5);
        p.xz += uCentre.xz;
        p.x += p.y * 0.12;
        p += position.y * vec3(0.05, 0.42, 0.0);
        vEnd = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `varying float vEnd;
      void main() { gl_FragColor = vec4(0.7, 0.8, 1.0, 0.32 * vEnd); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.renderOrder = 3;
  return lines;
}

/** Rings where drops land: flat quads that grow and fade, each reborn somewhere new in the yard. */
function ripplesOf(arena, count) {
  const base = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const geo = new THREE.InstancedBufferGeometry().copy(base);
  geo.instanceCount = count;
  geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(Float32Array.from({ length: count }, (_, i) => hash(i * 9.1)), 1));
  const [w, d] = arena.chapter ? [38, 38] : arena.yard;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uArea: { value: new THREE.Vector2(w - 2, d - 2) } },
    vertexShader: `attribute float aSeed; uniform float uTime; uniform vec2 uArea; varying vec2 vUv; varying float vPh;
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        float t = uTime * 1.4 + aSeed * 17.0;
        float cyc = floor(t);
        vPh = fract(t);
        vec2 at = (vec2(h(vec2(cyc, aSeed * 91.0)), h(vec2(aSeed * 37.0, cyc))) - 0.5) * uArea;
        vec3 p = position * (0.04 + vPh * 0.2) + vec3(at.x, 0.03, at.y);
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `varying vec2 vUv; varying float vPh;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        float ring = smoothstep(0.72, 0.86, r) * smoothstep(1.0, 0.88, r);
        gl_FragColor = vec4(vec3(0.75, 0.85, 1.0), ring * (1.0 - vPh) * (1.0 - vPh) * 0.28);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}

/** Steam off woks and steamers: soft puffs that rise, swell and thin out. One draw call for all of them. */
function steamOf(arena) {
  if (!arena.steam.length) return null;
  const per = 14;
  const n = arena.steam.length * per;
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  arena.steam.forEach((s, j) => {
    for (let k = 0; k < per; k++) {
      const i = j * per + k;
      pos.set(v3(...s).toArray(), i * 3);
      seed[i] = k / per + hash(i) * 0.05;
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uMap: { value: softTexture(1) }, uScale: { value: 400 } },
    vertexShader: `attribute float seed; uniform float uTime; uniform float uScale; varying float vA;
      void main() {
        float ph = fract(uTime * 0.22 + seed);
        vec3 p = position + vec3(sin(seed * 40.0 + uTime) * 0.12 * ph + ph * 0.3, ph * 1.8, cos(seed * 30.0) * 0.1 * ph);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vA = smoothstep(0.0, 0.15, ph) * (1.0 - ph);
        gl_PointSize = uScale * (0.25 + ph * 0.75) / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform sampler2D uMap; varying float vA;
      void main() { gl_FragColor = vec4(vec3(0.85, 0.88, 0.95), texture2D(uMap, gl_PointCoord).a * vA * 0.32); }`,
    transparent: true, depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 4;
  return pts;
}

/**
 * Build the street into the scene. Returns update(time, focus) for the moving parts.
 * @param {(maps: object, renderer: THREE.WebGLRenderer, size: number) => THREE.Material} stoneMaterial
 */
/** Solid building behind the fronts (arena.blocks [x0, y0, x1, y1, height]): one merged mesh that throws the
 * buildings' shadows and gives them roofs, each block its own shade of weathered concrete. */
function blocksOf(arena) {
  if (!arena.blocks?.length) return null;
  const parts = arena.blocks.map(([x0, y0, x1, y1, h], i) => {
    const g = new THREE.BoxGeometry(Math.abs(x1 - x0), h, Math.abs(y1 - y0));
    g.translate((x0 + x1) / 2, h / 2, -(y0 + y1) / 2);
    const c = new THREE.Color().setHSL(0.08 + hash(i) * 0.05, 0.08 + hash(i + 7) * 0.1, (arena.wet === "puddles" ? 0.24 : 0.42) + hash(i + 3) * 0.12);
    const n = g.attributes.position.count;
    g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, k) => [c.r, c.g, c.b][k % 3]), 3));
    return g;
  });
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildStreet(arena, scene, renderer, stoneMaterial, { mobile = false, reduced = false, weather = null } = {}) {
  scene.add(wetFloor(arena, stoneMaterial, renderer));
  const blocks = blocksOf(arena);
  if (blocks) scene.add(blocks);
  const lamps = lampsOf(arena, scene);
  const cables = cablesOf(arena);
  if (cables) scene.add(cables);
  const moving = [(t, focus) => lamps(focus)];
  if (arena.rain > 0 || arena.storm) {
    const amount = arena.rain || 0.8;
    const rain = rainOf(amount, mobile ? 1400 : 3600);
    const ripples = ripplesOf(arena, Math.round((mobile ? 70 : 160) * amount));
    const NEAR = 6; // a chapter's ripples fall around the hero, the patch moving in steps of this many metres
    scene.add(rain, ripples);
    moving.push((t, focus) => {
      rain.visible = ripples.visible = arena.rain > 0 || (weather?.rain ?? 0) > 0.05; // a storm waits for its scene
      rain.material.uniforms.uTime.value = reduced ? t * 0.5 : t;
      rain.material.uniforms.uCentre.value.copy(focus);
      ripples.material.uniforms.uTime.value = t;
      if (arena.chapter) ripples.position.set(Math.round(focus.x / NEAR) * NEAR, 0, Math.round(focus.z / NEAR) * NEAR);
    });
  }
  const steam = steamOf(arena);
  if (steam) {
    scene.add(steam);
    moving.push((t) => {
      steam.material.uniforms.uTime.value = t;
      steam.material.uniforms.uScale.value = renderer.domElement.height * 0.55;
    });
  }
  return (t, focus) => moving.forEach((m) => m(t, focus));
}
