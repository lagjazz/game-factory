// Marks a heavy blow leaves on the street: cracks that shoot out from the point, and the ring of wind that runs along
// the ground. A fixed pool of flat quads with one shader.
import * as THREE from "three";
import { stand } from "./ground.js";

const POOL = 10;

export function makeScars(scene) {
  const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const all = Array.from({ length: POOL }, () => {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
      uniforms: { uT: { value: 9 }, uSeed: { value: 0 }, uHot: { value: new THREE.Color() }, uLife: { value: 6 } },
      vertexShader: "varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec2 vP; uniform float uT; uniform float uSeed; uniform float uLife; uniform vec3 uHot;
        float h(float n) { return fract(sin(n * 127.1 + uSeed) * 43758.5453); }
        void main() {
          float r = length(vP); float a = atan(vP.y, vP.x);
          float grow = 1.0 - exp(-uT * 16.0);
          float crack = 0.0;
          for (int i = 0; i < 9; i++) {
            float n = float(i);
            float dir = (n + h(n) * 0.8) / 9.0 * 6.2832 - 3.1416;
            float len = (0.45 + h(n + 20.0) * 0.55) * grow;
            float bend = sin(r * (9.0 + h(n + 3.0) * 8.0) + h(n + 7.0) * 6.0) * 0.10 + sin(r * 31.0 + n) * 0.03;
            float d = abs(atan(sin(a - dir - bend), cos(a - dir - bend))) * r;
            float w = max(0.002, 0.022 * (1.0 - r / max(len, 0.01)) + 0.002);
            crack = max(crack, (1.0 - smoothstep(w * 0.35, w, d)) * step(r, len));
          }
          float pit = (1.0 - smoothstep(0.0, 0.24, r + 0.05 * sin(a * 7.0 + uSeed))) * 0.75;
          float dark = max(crack, pit) * (1.0 - smoothstep(uLife - 1.5, uLife, uT));
          float hot = max(crack, pit) * exp(-uT * 5.0);
          if (r > 1.0 || dark + hot < 0.01) discard;
          gl_FragColor = vec4(mix(vec3(0.05, 0.04, 0.035), uHot, clamp(hot, 0.0, 1.0)), clamp(dark * 0.8 + hot, 0.0, 1.0));
        }`,
    });
    const m = new THREE.Mesh(geo, mat);
    m.visible = false;
    m.renderOrder = 1;
    scene.add(m);
    return m;
  });
  let next = 0;
  return {
    crack([x, y], size, hot) {
      const m = all[next++ % POOL];
      m.position.copy(stand(x, y, 0.02));
      m.scale.setScalar(size);
      m.rotation.y = Math.random() * 6;
      Object.assign(m.material.uniforms.uT, { value: 0 });
      m.material.uniforms.uSeed.value = Math.random() * 50;
      m.material.uniforms.uHot.value.setRGB(...hot);
      m.visible = true;
    },
    update(dt) {
      for (const m of all) if (m.visible && (m.material.uniforms.uT.value += dt) > m.material.uniforms.uLife.value) m.visible = false;
    },
    reset() {
      for (const m of all) m.visible = false;
    },
  };
}
