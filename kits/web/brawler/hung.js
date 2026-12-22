// Paper lanterns made as models (a carp, a lotus) hung from a rack or a line: arena.alive {"kind": "hung", "model",
// "at": the point they hang from, "size", "yaw"}. Each swings by its thread in the wind of a blow. One draw a model.
import * as THREE from "three";
import { gltf } from "../three/environment.js";

const THREAD = 0.16;

/** @param {{at: number[], model: string, size?: number, yaw?: number}[]} rows  @param swinger alive.js: a pendulum */
export function hangLanterns(scene, rows, swinger, dir = "./assets/hung/") {
  const all = rows.map((r, i) => ({ at: r.at, s: swinger(i * 3 + 1, 9, 0.7), step: () => {} }));
  const kinds = new Map();
  rows.forEach((r, i) => kinds.set(r.model, [...(kinds.get(r.model) ?? []), i]));
  const cord = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.006, 0.006, THREAD, 4).translate(0, -THREAD / 2, 0), new THREE.MeshStandardMaterial({ color: 0x5b4630 }), Math.max(1, rows.length));
  cord.frustumCulled = false;
  scene.add(cord);
  const ready = Promise.all([...kinds].map(async ([model, mine]) => {
    const root = (await gltf.loadAsync(`${dir}${model}.glb`)).scene;
    const box = new THREE.Box3().setFromObject(root);
    const c = box.getCenter(new THREE.Vector3());
    const tall = box.max.y - box.min.y;
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh) return;
      const geo = o.geometry.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(-c.x, -box.max.y, -c.z).multiply(o.matrixWorld));
      Object.assign(o.material, { emissive: new THREE.Color(0xffffff), emissiveMap: o.material.map, emissiveIntensity: 0.22, side: THREE.FrontSide }); // sun through paper
      const mesh = new THREE.InstancedMesh(geo, o.material, mine.length);
      mesh.castShadow = true;
      mesh.computeBoundingSphere();
      mesh.frustumCulled = false;
      scene.add(mesh);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const [p, s, one] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(1, 1, 1)];
      mine.sort((a, b) => rows[a].at[0] - rows[b].at[0]);
      mine.forEach((k, i) => {
        const r = rows[k];
        const [x, y, z] = r.at;
        const size = (r.size ?? 0.6) / tall;
        const yaw = THREE.MathUtils.degToRad(r.yaw ?? 0);
        all[k].step = (dt, t, wind) => {
          const a = all[k].s.step(dt, t, wind);
          q.setFromEuler(e.set(a * 0.45, yaw + Math.sin(t * 0.5 + k) * 0.22, -a, "ZXY"));
          cord.setMatrixAt(k, m.compose(p.set(x, z, -y), q, one));
          mesh.setMatrixAt(i, m.compose(p.add(s.set(0, -THREAD, 0).applyQuaternion(q)), q, s.setScalar(size)));
          mesh.instanceMatrix.needsUpdate = cord.instanceMatrix.needsUpdate = true;
        };
      });
    });
  }));
  return { all, ready };
}
