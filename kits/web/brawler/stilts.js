// The stilts under a walker's feet (sim.js f.stilts): a pole lashed along each shin, reaching down as far as the sheet
// says, with a footrest and a red binding. One instanced mesh for all of them.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const MOST = 12;
const UP = new THREE.Vector3(0, 1, 0);

function pole() {
  const paint = (geo, hex) => {
    const c = new THREE.Color(hex);
    const g = geo.toNonIndexed();
    g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => c.toArray()).flat(), 3));
    return g;
  };
  // unit long from the foot (0) down (-1); the part above the foot is lashed to the shin
  return mergeGeometries([paint(new THREE.CylinderGeometry(0.034, 0.024, 1.36, 8).translate(0, -0.32, 0), 0x9c6b3a), paint(new THREE.BoxGeometry(0.13, 0.04, 0.22).translate(0, -0.02, 0.03), 0x6d4526),
    ...[0.1, 0.2, 0.3].map((y) => paint(new THREE.CylinderGeometry(0.066, 0.066, 0.035, 10).translate(0, y, 0), 0xb3241c))]);
}

export function makeStilts(scene) {
  const mesh = new THREE.InstancedMesh(pole(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), MOST);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const legs = new WeakMap();
  const legsOf = (group) => {
    if (!legs.has(group)) {
      const found = {};
      group.traverse((o) => {
        const m = o.isBone && /(Left|Right)(Leg|Foot)$/.exec(o.name);
        if (m) found[m[1] + m[2]] ??= o;
      });
      legs.set(group, ["Left", "Right"].filter((s) => found[`${s}Foot`] && found[`${s}Leg`]).map((s) => [found[`${s}Leg`], found[`${s}Foot`]]));
    }
    return legs.get(group);
  };
  const [knee, foot, way] = [0, 0, 0].map(() => new THREE.Vector3());
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const size = new THREE.Vector3();
  return {
    draw(sim, bodies) {
      let n = 0;
      for (const f of sim.fighters) {
        const body = f.stilts ? bodies.get(f.id) : null;
        if (!body) continue;
        body.group.updateMatrixWorld(true);
        for (const [k, a] of legsOf(body.group)) {
          if (n >= MOST) break;
          k.getWorldPosition(knee);
          a.getWorldPosition(foot);
          q.setFromUnitVectors(UP, way.copy(knee).sub(foot).normalize());
          mesh.setMatrixAt(n++, m.compose(foot, q, size.set(1, f.stilts + 0.06, 1)));
        }
      }
      mesh.count = n;
      if (n) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
