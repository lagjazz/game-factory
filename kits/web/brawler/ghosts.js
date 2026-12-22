// Afterimages: a body's pose of a moment ago, held as a glowing cut-out that fades. For specials, dashes and supers.
// Each ghost shares the body's geometry and owns a copy of its bone matrices, so nothing is skinned twice on the CPU.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const POOL = 4; // ghosts a body may have out at once

const whole = new WeakMap(); // a character's biggest skin -> its shape, all parts in one: a ghost is one draw

const KEEP = { position: 3, normal: 3, skinIndex: 4, skinWeight: 4 };
function plain(geo) {
  const out = new THREE.BufferGeometry();
  for (const [name, size] of Object.entries(KEEP)) {
    const src = geo.attributes[name];
    const a = name === "skinIndex" ? new Uint16Array(src.count * size) : new Float32Array(src.count * size);
    for (let i = 0; i < src.count; i++) for (let k = 0; k < size; k++) a[i * size + k] = src.getComponent(i, k);
    out.setAttribute(name, new THREE.BufferAttribute(a, size));
  }
  out.setIndex(geo.index ? Array.from(geo.index.array) : Array.from({ length: geo.attributes.position.count }, (_, i) => i));
  return out;
}

/** The skins of a body that hang on one skeleton in one place, joined: [{src: the skin that lends its bones, geometry}]. */
function shapesOf(body) {
  const sets = [];
  body.traverse((o) => {
    if (!o.isSkinnedMesh || !o.geometry.attributes.normal) return;
    const mate = sets.find(([m]) => m.skeleton.bones[0] === o.skeleton.bones[0] && m.skeleton.bones.length === o.skeleton.bones.length &&
      m.parent === o.parent && m.matrix.equals(o.matrix) && m.bindMatrix.equals(o.bindMatrix));
    if (mate) mate.push(o);
    else sets.push([o]);
  });
  return sets.map((set) => {
    const src = set.reduce((a, b) => (b.geometry.attributes.position.count > a.geometry.attributes.position.count ? b : a));
    if (set.length > 1 && !whole.has(src.geometry)) whole.set(src.geometry, mergeGeometries(set.map((m) => plain(m.geometry))));
    return { src, geometry: whole.get(src.geometry) ?? src.geometry };
  });
}

// a dropped ghost's material waits here for the next: thrown away, its shader would be built again mid-fight
const spare = [];
const matOf = () => spare.pop() ?? new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
  uniforms: { uColor: { value: new THREE.Color() }, uK: { value: 0 } },
  vertexShader: `#include <common>
    #include <skinning_pars_vertex>
    varying vec3 vN; varying vec3 vV;
    void main() {
      #include <beginnormal_vertex>
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <begin_vertex>
      #include <skinning_vertex>
      vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
      vN = normalize(normalMatrix * objectNormal); vV = -mv.xyz;
      gl_Position = projectionMatrix * mv;
      // judged half a metre further off than it is: the body stands in front of its own ghosts, which trail out behind it
      vec4 back = projectionMatrix * vec4(mv.xy, mv.z - 0.5, 1.0);
      gl_Position.z = back.z / back.w * gl_Position.w;
    }`,
  fragmentShader: `uniform vec3 uColor; uniform float uK; varying vec3 vN; varying vec3 vV;
    void main() { float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.6); gl_FragColor = vec4(uColor * (0.18 + rim * 1.5) * uK, 1.0); }`,
});

export function makeGhosts(scene) {
  const sets = new Map(); // body group -> [{parts, k}]
  const live = [];
  const ghostsOf = (body) => {
    if (sets.has(body)) return sets.get(body);
    const shapes = shapesOf(body);
    const pool = Array.from({ length: POOL }, () => {
      const mat = matOf();
      const parts = shapes.map(({ src, geometry }) => {
        const skeleton = new THREE.Skeleton(src.skeleton.bones, src.skeleton.boneInverses);
        skeleton.computeBoneTexture();
        skeleton.update = () => {}; // this pose stays
        const m = new THREE.SkinnedMesh(geometry, mat);
        m.bindMode = THREE.AttachedBindMode; // as the source is: three works its inverse out again every frame from matrixWorld
        m.skeleton = skeleton;
        m.bindMatrix.copy(src.bindMatrix);
        m.bindMatrixInverse.copy(src.bindMatrixInverse);
        m.matrixAutoUpdate = false;
        m.frustumCulled = false;
        m.visible = false;
        m.renderOrder = 4;
        scene.add(m);
        return { m, src };
      });
      return { mat, parts, k: 0, life: 1 };
    });
    sets.set(body, { pool, next: 0 });
    return sets.get(body);
  };
  return {
    /** Leave the pose of `body` (its group) behind, in `color` ([r, g, b], may go over 1), for `life` seconds. */
    leave(body, color, life = 0.3, k = 1) {
      const set = ghostsOf(body);
      const g = set.pool[set.next++ % POOL];
      g.mat.uniforms.uColor.value.setRGB(...color);
      Object.assign(g, { k, k0: k, life, t: 0 });
      body.updateMatrixWorld(true);
      for (const { m, src } of g.parts) {
        src.skeleton.update();
        m.skeleton.boneMatrices.set(src.skeleton.boneMatrices);
        m.skeleton.boneTexture.needsUpdate = true;
        // the bones are already in the world; "detached" would undo them with bindMatrix instead of where the body stood,
        // and the ghost lands as far from the body again as the body is from the map's middle
        m.matrix.copy(src.matrixWorld);
        m.matrixWorld.copy(src.matrixWorld);
        m.bindMatrixInverse.copy(src.matrixWorld).invert();
        m.visible = true;
      }
      if (!live.includes(g)) live.push(g);
    },
    update(dt) {
      for (let i = live.length - 1; i >= 0; i--) {
        const g = live[i];
        g.t += dt;
        const left = 1 - g.t / g.life;
        g.mat.uniforms.uK.value = Math.max(0, left) ** 1.4 * g.k0;
        if (left > 0) continue;
        for (const { m } of g.parts) m.visible = false;
        live.splice(i, 1);
      }
    },
    drop(body) {
      const set = sets.get(body);
      if (!set) return;
      for (const g of set.pool) {
        for (const { m } of g.parts) (scene.remove(m), m.skeleton.boneTexture?.dispose());
        spare.push(g.mat);
        const at = live.indexOf(g);
        if (at >= 0) live.splice(at, 1);
      }
      sets.delete(body);
    },
    /** One ghost of this body shown for the shader warm-up. */
    stand(body) {
      this.leave(body, [1, 1, 1], 0.05, 0.01);
    },
  };
}
