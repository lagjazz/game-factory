// Draws hundreds of vehicles: every part of a model is one instanced mesh.
import * as THREE from "three";
import { MODELS, boxOf } from "./models.js";
import { spiderLeg, stepOf } from "./realunits.js";

const MAX = 1024;
const UP = new THREE.Vector3(0, 1, 0);
const SIDE = new THREE.Vector3(0, 0, 1);
const FORWARD = new THREE.Vector3(1, 0, 0);
const white = new THREE.Color(1, 1, 1);

// paint is never clean: camouflage, mud from below, dust from above, scratches
export function weathered(mat, { camo = true } = {}) {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vP, vN0;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvP = position; vN0 = normal;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vP, vN0;
        float h31(vec3 p) { p = fract(p * vec3(0.1031, 0.11369, 0.13787)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
        float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
                     mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
        float grime;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float fine = n3(vP * 31.0 + 5.0) * 0.6 + n3(vP * 83.0) * 0.4;
        float camo = n3(vP * vec3(2.3, 3.5, 3.1) + 11.0) + (fine - 0.5) * 0.12;
        float painted = ${camo ? "smoothstep(0.02, 0.06, diffuseColor.g)" : "0.0"};
        diffuseColor.rgb *= mix(1.0, mix(0.5, 0.78, smoothstep(0.5, 0.53, camo)), painted);
        grime = smoothstep(0.75, 0.0, vP.y + (n3(vP * 6.0) - 0.5) * 0.7);
        float dust = smoothstep(0.3, 1.0, vN0.y) * smoothstep(0.3, 0.8, n3(vP * 4.0 + 2.0)) * 0.45;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.12, 0.08) * (0.6 + 0.7 * fine), clamp(grime * 0.75 + dust, 0.0, 0.85));
        diffuseColor.rgb *= 0.72 + 0.5 * fine;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.25), painted * step(0.86, n3(vP * vec3(9.0, 27.0, 14.0))) * 0.5);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(roughness + 0.25 * grime + (fine - 0.5) * 0.4, 0.3, 1.0);");
  };
  return mat;
}

// real: {name: parts} from realunits.js; everything else is drawn with the box models
export function makeUnits(scene, real = {}) {
  const material = weathered(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.3 }));
  const kinds = {};
  const m = { base: new THREE.Matrix4(), part: new THREE.Matrix4(), out: new THREE.Matrix4() };
  const q = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);

  const kind = (name) => (kinds[name] ??= (() => {
    const box = boxOf(name);
    if (!real[name] && !box) throw new Error(`no model ${name}; have: ${Object.keys(MODELS).join(", ")}`);
    return (real[name] ?? MODELS[box]()).map((p) => {
      const mesh = new THREE.InstancedMesh(p.geo, p.material ?? material, MAX);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.setColorAt(0, white);
      scene.add(mesh);
      return { ...p, mesh };
    });
  })());

  return {
    begin() {
      for (const parts of Object.values(kinds)) for (const p of parts) p.mesh.count = 0;
    },
    // pose: {x, y, z, yaw, scale, aim, recoil, spin, stride, roll, color}
    add(name, pose) {
      let leg = 1;
      m.base.compose(v.set(pose.x, pose.z ?? 0, -pose.y), q.setFromAxisAngle(UP, pose.yaw), one.setScalar(pose.scale ?? 1));
      if (pose.roll) m.base.multiply(m.part.makeRotationFromEuler(new THREE.Euler(pose.roll, 0, pose.nose ?? 0)));
      one.setScalar(1);
      for (const p of kind(name)) {
        const i = p.mesh.count;
        if (i >= MAX) return;
        if (p.role === "frame" && p.step !== stepOf(pose.stride ?? 0, p.steps)) continue; // one step of the walk at a time
        const turns = p.role === "turret" || p.role === "barrel";
        if (turns) q.setFromAxisAngle(UP, (pose.aim ?? pose.yaw) - pose.yaw);
        else if (p.role === "rotor") q.setFromAxisAngle(UP, (pose.spin ?? 0) * 22);
        else if (p.role === "tail") q.setFromAxisAngle(SIDE, (pose.spin ?? 0) * 30);
        else if (p.role === "leg") q.setFromAxisAngle(SIDE, Math.sin(pose.stride ?? 0) * 0.7 * (leg *= -1));
        else if (p.role === "spider") {
          const { yaw, lift, axis } = spiderLeg(p.at, p.set, pose.stride ?? 0);
          q.setFromAxisAngle(UP, yaw).multiply(q2.setFromAxisAngle(FORWARD, lift * axis));
        }
        else q.identity();
        m.part.compose(v.set(...p.at), q, one);
        if (p.role === "barrel" && pose.recoil) m.part.multiply(m.out.makeTranslation(-0.28 * pose.recoil, 0, 0));
        p.mesh.setMatrixAt(i, m.out.multiplyMatrices(m.base, m.part));
        p.mesh.setColorAt(i, pose.color ?? white);
        p.mesh.count = i + 1;
      }
    },
    end() {
      for (const parts of Object.values(kinds))
        for (const p of parts) {
          p.mesh.visible = p.mesh.count > 0;
          p.mesh.instanceMatrix.needsUpdate = p.mesh.instanceColor.needsUpdate = true;
        }
    },
  };
}
