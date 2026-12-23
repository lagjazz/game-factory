// A container port drawn (map.port, made by level/port.js): containers stacked and painted, the sea past the quay,
// the sea wall, a ship alongside, the cranes and the quay lights. Models come from assets/props (shooter_props.json:
// container12, container6, gantry, ship_side, ship_nose, ship_back, seawall, quay_light); a kind without a model
// is a plain box. What blocks feet and bullets is map.cover; this only draws.
//
// Tall things would hide the player: a hole is cut through them along the line from the camera to the player,
// above knee height, so one always sees oneself (xray below). Whatever comes within uNear of the camera (a crane
// top) is not drawn either: it would fill the screen with a few huge triangles.
import * as THREE from "three";

const CONTAINER_H = 2.59;
const SEA = 0x2c5866;
const SHIP_DRAUGHT = 13; // how far the hull's foot is below the quay
const DECK = 5.6; // the top of the hull above the quay
const CARGO = [0xa8452f, 0x2f6a8c, 0x4f7a48, 0xc08a35, 0x8b8f92];
const DEEP = 12; // metres of water off the quay: no surf, no beach

/** Shared by every see-through material: where the player and the camera are, in world (three.js) space. */
const XRAY = { uPlayer: { value: new THREE.Vector3(0, -999, 0) }, uCamera: { value: new THREE.Vector3() }, uHole: { value: 3.2 }, uNear: { value: 16 } };

/** Make a material see-through along the camera-player line (a fragment over 1.3 m above the player's feet). */
export function seeThrough(material, { grey = false } = {}) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, XRAY);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vXrayWorld;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        vec4 xw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          xw = instanceMatrix * xw;
        #endif
        vXrayWorld = (modelMatrix * xw).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vXrayWorld;\nuniform vec3 uPlayer;\nuniform vec3 uCamera;\nuniform float uHole;\nuniform float uNear;")
      .replace("void main() {", `void main() {
        {
          vec3 head = uPlayer + vec3(0.0, 1.4, 0.0);
          vec3 ray = uCamera - head;
          float t = clamp(dot(vXrayWorld - head, ray) / dot(ray, ray), 0.0, 1.0);
          float off = length(vXrayWorld - (head + ray * t));
          if (vXrayWorld.y > uPlayer.y + 1.3 && t > 0.02 && off < uHole) discard;
          if (vXrayWorld.y > uPlayer.y + 5.0 && distance(vXrayWorld, uCamera) < uNear) discard; // a crane top right under the lens
        }`);
    if (grey)
      // the texture's colour out, its shading kept: each copy is painted by its instance colour
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <map_fragment>",
        `#ifdef USE_MAP
          vec4 texel = texture2D(map, vMapUv);
          float lum = dot(texel.rgb, vec3(0.299, 0.587, 0.114));
          diffuseColor *= vec4(vec3(min(1.0, lum * 2.4)), texel.a);
        #endif`,
      );
  };
  material.customProgramCacheKey = () => `xray${grey ? "-grey" : ""}`;
  return material;
}

/** Each frame: where the player stands and where the camera is (three.js space). */
export function aimXray(player, camera, near = 16) {
  XRAY.uNear.value = near;
  XRAY.uPlayer.value.copy(player);
  XRAY.uCamera.value.copy(camera);
}

/** Copies of a prop template as instanced meshes, see-through, each with its own colour when `colors` is given. */
export function instanced(scene, t, matrices, colors = null) {
  const out = [];
  for (const part of t.parts) {
    const material = seeThrough(part.material.clone(), { grey: Boolean(colors) });
    const mesh = new THREE.InstancedMesh(part.geometry, material, matrices.length);
    matrices.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      if (colors) mesh.setColorAt(i, colors[i]);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    mesh.name = "port";
    scene.add(mesh);
    out.push(mesh);
  }
  return out;
}

const UP = new THREE.Vector3(0, 1, 0);
/** A world matrix: at game (x, y) and height z, turned yaw about up, scaled. */
export function place(x, y, z, yaw, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, z, -y), new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3(sx, sy, sz));
}

function plainBox(scene, w, h, d, color, matrices) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), seeThrough(new THREE.MeshStandardMaterial({ color, roughness: 0.8 })), matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = "port";
  scene.add(mesh);
  return mesh;
}

/** The containers: every stack level is one copy; colours from the brief's tints. */
function containers(scene, port, lift, models) {
  for (const len of [12, 6]) {
    const list = port.containers.filter((c) => c.len === len);
    if (!list.length) continue;
    const kind = `container${len}`;
    const t = models?.has(kind) ? models.pick(kind, 0) : null;
    const matrices = [];
    const colors = [];
    for (const c of list) {
      const [x, y] = c.at;
      const yaw = c.yaw ? Math.PI / 2 : 0;
      for (let k = 0; k < c.stack; k++) {
        const s = t ? len / t.size[0] : 1;
        matrices.push(place(x, y, lift(x, y) + k * CONTAINER_H, yaw + (k % 2 ? Math.PI : 0), s, t ? CONTAINER_H / t.size[1] : 1, t ? 2.5 / t.size[2] : 1));
        colors.push(new THREE.Color(c.tint).multiplyScalar(1 - 0.06 * k));
      }
    }
    if (t) instanced(scene, t, matrices, colors);
    else {
      const mesh = plainBox(scene, len, CONTAINER_H, 2.5, 0xffffff, matrices);
      colors.forEach((col, i) => mesh.setColorAt(i, col));
    }
  }
}

/** The sea past the quay, the sea wall along its edge, the ship alongside. */
function waterside(scene, map, port, lift, models) {
  const [X0, , X1] = map.size;
  const q = port.quay;
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0 + 400, 260).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: SEA, roughness: 0.25, metalness: 0.2 }));
  sea.position.set((X0 + X1) / 2, lift((X0 + X1) / 2, q) - 1.6, -(q + 130));
  sea.receiveShadow = true;
  sea.name = "sea";
  scene.add(sea);
  const wall = models?.has("seawall") ? models.pick("seawall", 0) : null;
  if (wall) {
    const step = wall.size[0];
    const m = [];
    for (let x = X0 - 60; x < X1 + 60; x += step) m.push(place(x + step / 2, q + wall.size[2] / 2, lift(x, q) - wall.size[1] + 0.1, 0));
    instanced(scene, wall, m);
  } else plainBox(scene, X1 - X0 + 120, 4, 0.7, 0x8c8a84, [place((X0 + X1) / 2, q + 0.35, lift(0, q) - 3.9, 0)]);
  ship(scene, port, lift(0, q) - SHIP_DRAUGHT, models);
}

/** The ship: half-hull models, 18 m long along their z, plated on the -x side only and open on top. A quarter turn
 * puts the plates toward the quay, the bow west and the stern east; the deck and its cargo are boxes. */
function ship(scene, port, z, models) {
  const { x0, x1, y } = port.ship;
  const side = models?.has("ship_side") ? models.pick("ship_side", 0) : null;
  if (!side) return void plainBox(scene, x1 - x0, SHIP_DRAUGHT + DECK, 20, 0x2f4f63, [place((x0 + x1) / 2, y, z, 0)]);
  const [beam, , len] = side.size;
  const n = Math.max(1, Math.floor((x1 - x0) / len));
  const turn = Math.PI / 2;
  instanced(scene, side, Array.from({ length: n }, (_, i) => place(x0 + (i + 0.5) * len, y, z, turn)));
  const nose = models.has("ship_nose") ? models.pick("ship_nose", 0) : null;
  const back = models.has("ship_back") ? models.pick("ship_back", 0) : null;
  if (nose) instanced(scene, nose, [place(x0 - nose.size[2] / 2, y, z, turn)]);
  if (back) instanced(scene, back, [place(x0 + n * len + back.size[2] / 2, y, z, turn)]);
  const deckLen = n * len + (back ? back.size[2] : 0);
  plainBox(scene, deckLen, 0.4, beam - 0.8, 0x6b3a30, [place(x0 + deckLen / 2, y + 0.4, z + SHIP_DRAUGHT + DECK - 1.6, 0)]);
  cargo(scene, x0, n * len, y, z + SHIP_DRAUGHT + DECK - 1.2, models);
}

/** Containers on the ship's deck, end to end along it. */
function cargo(scene, x0, length, y, z, models) {
  const t = models?.has("container12") ? models.pick("container12", 0) : null;
  if (!t) return;
  const matrices = [];
  const colors = [];
  for (let i = 0; (i + 1) * 13 <= length; i++)
    for (let row = 0; row < 5; row++) {
      if ((i * 7 + row * 3) % 5 === 0) continue; // a few bays are already unloaded
      matrices.push(place(x0 + 6.5 + i * 13, y - 6 + row * 2.8, z, 0, 12 / t.size[0], CONTAINER_H / t.size[1], 2.5 / t.size[2]));
      colors.push(new THREE.Color(CARGO[(i * 3 + row) % CARGO.length]));
    }
  if (matrices.length) instanced(scene, t, matrices, colors);
}

/** Quay cranes (boom out over the water) and the quay lights. */
function quayside(scene, port, lift, models) {
  const crane = models?.has("gantry") ? models.pick("gantry", 0) : null;
  if (crane && port.cranes.length) instanced(scene, crane, port.cranes.map((c) => place(c.x, port.quay + crane.size[0] / 2 - 18, lift(c.x, c.y), Math.PI / 2)));
  const light = models?.has("quay_light") ? models.pick("quay_light", 0) : null;
  if (light && port.lights.length) instanced(scene, light, port.lights.map(([x, y]) => place(x, y, lift(x, y), 0)));
}

/** Past the quay there is only deep water, the ship and the cranes. What the theme drew (ground, trees, rocks) is
 * clipped there, its shadows too; its ocean (a mesh with aDepth) stays, but deep: shallow water draws as a beach. */
export function dryLand(scene, renderer, quay) {
  renderer.localClippingEnabled = true;
  const edge = [new THREE.Plane(new THREE.Vector3(0, 0, 1), quay + 0.1)]; // keeps z >= -(quay + 0.1): the map side
  scene.traverse((o) => {
    if (!o.isMesh || o.name === "port" || o.name === "sea") return;
    if (o.geometry.attributes.aDepth) return deepen(o, quay);
    for (const m of [o.material].flat()) if (m && !m.isShaderMaterial) Object.assign(m, { clippingPlanes: edge, clipShadows: true });
  });
}

function deepen(ocean, quay) {
  const { position, aDepth } = ocean.geometry.attributes;
  for (let i = 0; i < position.count; i++) if (-(position.getZ(i) + ocean.position.z) > quay - 4) aDepth.setX(i, DEEP);
  aDepth.needsUpdate = true;
}

/** Everything of the port that is not cover. Call once after the ground is built. */
export function buildPort(scene, map, lift, models) {
  const port = map.port;
  containers(scene, port, lift, models);
  waterside(scene, map, port, lift, models);
  quayside(scene, port, lift, models);
}
