// Detailed models for the things on the battlefield (gf web-build -> assets/props, kits/web/specs/shooter_props.json):
// wrecked cars, concrete barriers, sandbags, rubble, wire, crates, planters, the monument, drums, tanks, trees,
// and the pickups. What blocks feet and bullets stays map.cover; a model is only fitted over it. A kind without
// a model keeps the simple shape townview.js / view.js draw.
//
// Models are stood on the ground, centred, long side along x (turned if they came long in z). Each kind's copies
// become one InstancedMesh per part, so twenty heaps of rubble cost what one does.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

/** Places for a run of cover from a to b (barriers, sandbags, wire): copies at the model's own length for that
 * height, tiled along it and stretched a little to fit: a 6 m run is three barriers, not one stretched. */
export function alongSegment(kind, ax, ay, bx, by, size, height, depth) {
  const len = Math.hypot(bx - ax, by - ay);
  const yaw = Math.atan2(by - ay, bx - ax);
  const n = Math.max(1, Math.round(len / ((size[0] * height) / size[1])));
  const each = len / n;
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    out.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t, yaw, sx: each / size[0], sy: height / size[1], sz: depth / size[2] });
  }
  return out;
}

/** One copy over a box of cover (a car, a heap, a planter): its length fits; `keep` keeps the model's proportions. */
export function overBox(ax, ay, bx, by, size, height, depth, keep) {
  const len = Math.hypot(bx - ax, by - ay);
  const k = len / size[0];
  return { x: (ax + bx) / 2, y: (ay + by) / 2, yaw: Math.atan2(by - ay, bx - ax), sx: k, sy: keep ? k : height / size[1], sz: keep ? k : depth / size[2] };
}

/** One copy standing at a point, as tall as asked. */
export function standing(x, y, yaw, size, height) {
  const k = height / size[1];
  return { x, y, yaw, sx: k, sy: k, sz: k };
}

/** assets/props: props.json and every model in it; null when this game has none. */
export async function loadProps(dir) {
  const answer = await fetch(`${dir}props.json`).catch(() => null);
  if (!answer?.ok) return null;
  const table = await answer.json();
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const kinds = {};
  await Promise.all(
    Object.entries(table).map(async ([kind, files]) => {
      kinds[kind] = await Promise.all(files.map(async (f) => templateOf((await loader.loadAsync(`${dir}${f}`)).scene, FLAT.has(kind))));
    }),
  );
  return new Props(kinds);
}

// kinds that lie flat: a model standing on its edge is laid down (its thinnest side up)
const FLAT = new Set(["case"]);

/** Packed models keep positions and normals as normalized integers (-1..1): moving or scaling those in place
 * clamps them back to -1..1, so make them plain floats first. */
function floats(g) {
  for (const name of ["position", "normal", "tangent"]) {
    const a = g.getAttribute(name);
    if (!a || (a.array instanceof Float32Array && !a.isInterleavedBufferAttribute)) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent ? a.getComponent(i, k) : [a.getX, a.getY, a.getZ, a.getW][k].call(a, i);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  return g;
}

/** Where the player stands (scene): leaves between him and the camera thin out. view.js moves it. */
export const under = { value: new THREE.Vector3(0, -99, 0) };

/** Leaves and wire as cut-outs. Far off, a leaf's picture shrinks to a few pixels and its alpha thins out below the cut:
 * the alpha is raised again by how far the picture has shrunk. */
function cutout(m) {
  if (m.userData.cutout) return;
  m.userData.cutout = true;
  Object.assign(m, { transparent: false, depthWrite: true, alphaTest: Math.max(m.alphaTest, 0.4), side: THREE.DoubleSide }); // a see-through material comes without depth: the ground drawn after it covered every leaf
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uUnder = under;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vLeaf;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvec4 leafAt = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nleafAt = instanceMatrix * leafAt;\n#endif\nvLeaf = (modelMatrix * leafAt).xyz;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vLeaf; uniform vec3 uUnder;")
      .replace("#include <alphatest_fragment>", `{
      vec3 ray = uUnder - cameraPosition; float whole = length(ray); ray /= whole;
      float along = dot(vLeaf - cameraPosition, ray); float off = length(vLeaf - cameraPosition - ray * along);
      float thin = smoothstep(3.4, 1.6, off) * step(along, whole - 0.4) * step(uUnder.y + 1.4, vLeaf.y);
      if (thin * 0.92 > fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))) discard;
      }
      #if defined(USE_MAP) && defined(USE_ALPHATEST)
      vec2 leafSize = vMapUv * vec2(textureSize(map, 0)); vec2 leafX = dFdx(leafSize), leafY = dFdy(leafSize);
      diffuseColor.a *= 1.0 + 0.55 * max(0.0, 0.5 * log2(max(dot(leafX, leafX), dot(leafY, leafY))));
      #endif
      #include <alphatest_fragment>`);
  };
  m.customProgramCacheKey = () => "cutout";
}

/** A model's parts with the model stood up: on the ground, centred, long side along x. */
export function templateOf(root, flat = false) {
  root.updateMatrixWorld(true);
  if (flat) {
    const s0 = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
    if (s0.y > Math.min(s0.x, s0.z)) {
      const axis = s0.x >= s0.z ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1); // roll about the long side
      root.applyMatrix4(new THREE.Matrix4().makeRotationAxis(axis, Math.PI / 2));
      root.updateMatrixWorld(true);
    }
  }
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const turn = size.z > size.x * 1.15 ? Math.PI / 2 : 0;
  const fix = new THREE.Matrix4().makeRotationY(turn).multiply(new THREE.Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z));
  const parts = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = floats(o.geometry.clone()).applyMatrix4(new THREE.Matrix4().multiplyMatrices(fix, o.matrixWorld));
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.alphaTest > 0 || m.transparent) cutout(m);
    parts.push({ geometry: g, material: o.material });
  });
  return { parts, size: turn ? [size.z, size.y, size.x] : [size.x, size.y, size.z] };
}

export class Props {
  constructor(kinds) {
    this.kinds = kinds;
    this.wanted = new Map(); // template -> list of matrices
  }

  has(kind) {
    return Boolean(this.kinds[kind]?.length);
  }

  /** The size of the copy `pick` (any number: it picks among the kind's models) would be. */
  pick(kind, pick = 0) {
    const list = this.kinds[kind];
    return list[Math.abs(Math.floor(pick)) % list.length];
  }

  /** Put copies of model `t` at places (from alongSegment / overBox / standing); z is the ground under each. */
  put(t, places, ground) {
    const list = this.wanted.get(t) ?? [];
    for (const p of places) {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(p.x, ground(p.x, p.y) + (p.lift ?? 0), -p.y),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw),
        new THREE.Vector3(p.sx, p.sy, p.sz),
      );
      list.push(m);
    }
    this.wanted.set(t, list);
  }

  /** One copy of its own, as long as `long` metres (for things that come and go: the pickups). */
  copy(kind, long) {
    const t = this.pick(kind, 0);
    const g = new THREE.Group();
    for (const part of t.parts) {
      const mesh = new THREE.Mesh(part.geometry, part.material);
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
    }
    g.scale.setScalar(long / t.size[0]);
    return g;
  }

  /** Every copy asked for, as instanced meshes in the scene. */
  build(scene) {
    const made = [];
    for (const [t, list] of this.wanted) {
      for (const part of t.parts) {
        const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
        list.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        mesh.name = "prop";
        scene.add(mesh);
        made.push(mesh);
      }
    }
    this.wanted.clear();
    return made;
  }
}
