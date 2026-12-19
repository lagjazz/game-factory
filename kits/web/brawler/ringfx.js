// The seal ring (印界) around a chapter's fight (sim.ring, chapter.js): a band of light on the ground and a low wall of
// glowing script that rises when the fight starts and sinks when it is won, plus a soft marker on the ground where
// the next fight waits while the hero explores.
import * as THREE from "three";

const v3 = (x, y, z) => new THREE.Vector3(x, z, -y);
const RISE = 0.45; // seconds to rise or sink
const HEIGHT = 1.1; // metres of wall

const WALL_VS = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const WALL_FS = `uniform float uTime; uniform float uUp; uniform vec3 uColor; varying vec2 vUv;
  float h(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  void main() {
    // brightest at the foot, fading up; slow bands of light climb it, cut into glyph-like dashes around
    float fade = pow(1.0 - vUv.y, 1.6);
    float bands = 0.55 + 0.45 * sin(vUv.y * 18.0 - uTime * 3.0);
    float cell = floor(vUv.x * 96.0);
    float row = floor(vUv.y * 6.0 - uTime * 0.6);
    float glyph = step(0.35, h(cell * 3.1 + row * 7.7)) * step(0.15, fract(vUv.x * 96.0)) * step(0.2, fract(vUv.y * 6.0 - uTime * 0.6));
    float a = fade * (0.10 * bands + 0.16 * glyph) * uUp;
    if (vUv.y > uUp) discard;
    gl_FragColor = vec4(uColor * (0.7 + 0.5 * glyph), a);
  }`;

function groundRing(color, inner, outer) {
  const m = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 96).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }));
  m.renderOrder = 3;
  return m;
}

export function makeRing(scene, color = 0xffb54a) {
  const c = new THREE.Color(color);
  const group = new THREE.Group();
  const band = groundRing(c, 0.965, 1.0); // scaled to the ring's radius
  const wallMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uUp: { value: 0 }, uColor: { value: c } },
    vertexShader: WALL_VS, fragmentShader: WALL_FS,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, HEIGHT, 96, 1, true).translate(0, HEIGHT / 2, 0), wallMat);
  wall.renderOrder = 3;
  group.add(band, wall);
  group.visible = false;
  // where the next fight waits: a slow pulsing circle
  const mark = groundRing(c, 0.85, 1.0);
  mark.visible = false;
  scene.add(group, mark);
  let up = 0;
  let last = null;

  return {
    update(dt, t, sim) {
      const g = sim.ring;
      if (g) last = g;
      up = Math.max(0, Math.min(1, up + (g ? dt : -dt) / RISE));
      group.visible = up > 0 && !!last;
      if (group.visible) {
        group.position.copy(v3(last.x, last.y, 0.03));
        band.scale.setScalar(last.r);
        wall.scale.set(last.r, 1, last.r);
        band.material.opacity = 0.4 * up;
        wallMat.uniforms.uUp.value = up;
        wallMat.uniforms.uTime.value = t;
      }
      const enc = sim.level && sim.phase === "explore" ? sim.level.encounters[sim.wave] : null;
      mark.visible = !!enc && sim.state === "fight";
      if (mark.visible) {
        mark.position.copy(v3(enc.at[0], enc.at[1], 0.03));
        mark.scale.setScalar((enc.r ?? 4) * (1 + 0.04 * Math.sin(t * 3)));
        mark.material.opacity = 0.22 + 0.12 * Math.sin(t * 3);
      }
    },
  };
}
