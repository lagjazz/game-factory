// Snow or blown sand lying on a town: whatever faces up is covered, more in some places than others, roads thinner where
// wheels run, walls only dusted at the foot. One pass over the finished scene, before the soldiers come in.
// Do not edit: change game.json's map.theme instead.
import * as THREE from "three";

const INDOORS = /^house-(floor|room_)/; // under a roof it does not lie
export const COATS = {
  snow: { colour: [0.56, 0.62, 0.7], much: 0.92, rough: 0.85 },
  desert: { colour: [0.55, 0.42, 0.27], much: 0.68, rough: 1 },
};

const NOISE = `float cH(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float cN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(cH(i), cH(i + vec2(1, 0)), f.x), mix(cH(i + vec2(0, 1)), cH(i + vec2(1, 1)), f.x), f.y); }`;

/** Dress one material: its own shader runs first, then the coat goes over the colour. */
export function coated(mat, { colour, much, rough }, road = false) {
  const before = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey?.bind(mat);
  mat.onBeforeCompile = (s, r) => {
    before?.call(mat, s, r);
    s.vertexShader = s.vertexShader.replace("void main() {", "varying vec3 vCoatN; varying vec3 vCoatP;\nvoid main() {")
      .replace("#include <project_vertex>", `#include <project_vertex>
        vec4 cp = vec4(transformed, 1.0); vec3 cn = normal;
        #ifdef USE_INSTANCING
          cp = instanceMatrix * cp; cn = mat3(instanceMatrix) * cn;
        #endif
        vCoatP = (modelMatrix * cp).xyz; vCoatN = normalize(mat3(modelMatrix) * cn);`);
    s.fragmentShader = s.fragmentShader.replace("void main() {", `varying vec3 vCoatN; varying vec3 vCoatP; float gCoat; ${NOISE}\nvoid main() {`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float cb = cN(vCoatP.xz * 0.55) * 0.55 + cN(vCoatP.xz * 2.3 + 5.0) * 0.3 + cN(vCoatP.xz * 9.0) * 0.15;
        gCoat = smoothstep(0.45, 0.85, vCoatN.y) * smoothstep(${road ? "0.36, 0.62" : "0.16, 0.42"}, cb) * ${(road ? much * 0.86 : much).toFixed(2)};
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${colour.join(", ")}) * (0.9 + 0.14 * cN(vCoatP.xz * 17.0)), gCoat);`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, ${rough.toFixed(2)}, gCoat); metalnessFactor *= 1.0 - gCoat;`);
  };
  mat.customProgramCacheKey = () => `coat${colour.join()}${road}|${key ? key() : ""}|${before ? before.toString().length : 0}`;
  mat.needsUpdate = true;
  return mat;
}

/** Cover everything standard in `scene` that is not in `spare` (the theme's own ground, plants). */
export function coatTown(scene, theme, spare) {
  const coat = COATS[theme];
  if (!coat) return 0;
  const done = new Set();
  scene.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || spare.has(o) || INDOORS.test(o.name)) return;
    for (const m of [o.material].flat()) {
      if (!m?.isMeshStandardMaterial || m.transparent || done.has(m)) continue;
      done.add(coated(m, coat, o.name === "ground-road"));
    }
  });
  return done.size;
}
