// A town that has been fought over before the player comes: some wrecks and oil drums still burn, ash drifts down, and
// where the light is low the street lamps that still stand are lit. Picture only.
import * as THREE from "three";
import { boardOf } from "../core/lightboard.js";

const NEAR = 30; // metres from the player within which a fire is worth its smoke
const LIT = 4; // lamps (core/lightboard.js) that follow the player from lamp to lamp; the rest are only a glow on the ground
const FLAKES = 420;

/** Which wrecks and drums burn: [{x, y, z, heat, wide}], the same on the same map. */
export function burning(map) {
  const cars = map.cover.filter((s) => s[4] === "car").map(([ax, ay, bx, by]) => ({ x: (ax + bx) / 2, y: (ay + by) / 2, z: 0.5, heat: 0.55, wide: 0.5 }));
  const drums = (map.town?.props ?? map.props ?? []).filter((p) => p.kind === "barrel").map(({ at: [x, y] }) => ({ x, y, z: 0.45, heat: 0.4, wide: 0.08 }));
  return [...cars.filter((c, i) => i % 3 === 1), ...drums.filter((d, i) => i % 3 === 0)];
}

export function makeAmbience(scene, { map, lift, war, mood, sky }) {
  const fires = burning(map).map((f, i) => ({ ...f, key: `fire${i}` }));
  const lamps = (map.town?.props ?? []).filter((p) => p.kind === "lamp" && !p.fallen).map(({ at: [x, y] }) => ({ x: x + 1.05, y }));
  const glow = sky?.air?.lamps ?? 0;
  const lights = [];
  if (glow > 0 && lamps.length) {
    const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uPower: { value: 0.3 * glow } },
      vertexShader: "varying vec2 vP; void main() { vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec2 vP; uniform float uPower; void main() { float r = max(0.0, 1.0 - length(vP)); gl_FragColor = vec4(vec3(1.0, 0.62, 0.28) * r * r * uPower, 1.0); }",
    }), lamps.length);
    const bulbs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.07, 0.18), new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 4.6, 2.2) }), lamps.length);
    const m = new THREE.Matrix4();
    lamps.forEach(({ x, y }, i) => {
      pool.setMatrixAt(i, m.makeScale(9, 1, 9).setPosition(x, lift(x, y) + 0.21, -y));
      bulbs.setMatrixAt(i, m.identity().setPosition(x, lift(x, y) + 4.83, -y));
    });
    pool.renderOrder = 1;
    pool.computeBoundingSphere();
    bulbs.computeBoundingSphere();
    scene.add(pool, bulbs);
    for (let i = 0; i < Math.min(LIT, lamps.length); i++) {
      lights.push(boardOf(scene).lamp(0xffb066, 34 * glow, 13, 1.7));
    }
  }
  // ash: flakes in a box that travels with the player, wrapping round
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(Float32Array.from({ length: FLAKES * 3 }, () => Math.random()), 3));
  const flakes = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 }, uAt: { value: new THREE.Vector3() }, uTint: { value: new THREE.Color(glow > 1 ? 0x59606c : 0xcfc8bc) } },
    vertexShader: `uniform float uTime; uniform vec3 uAt; varying float vA; const vec3 BOX = vec3(44.0, 13.0, 40.0);
      void main() { vec3 p = position * BOX; float k = fract(position.x * 91.7 + position.y * 37.1);
        p += vec3(0.75 + 0.5 * k, -0.45 - 0.35 * k, -0.3) * uTime + 0.35 * vec3(sin(uTime * (0.8 + k) + k * 40.0), 0.0, cos(uTime * (0.7 + k) + k * 23.0));
        p = mod(p - uAt * vec3(1.0, 0.0, 1.0), BOX) - BOX * vec3(0.5, 0.0, 0.5) + uAt;
        vec4 c = modelViewMatrix * vec4(p, 1.0); vA = 0.55 * smoothstep(0.0, 1.5, p.y - uAt.y);
        gl_PointSize = (34.0 + 34.0 * k) / -c.z; gl_Position = projectionMatrix * c; }`,
    fragmentShader: "uniform vec3 uTint; varying float vA; void main() { float r = length(gl_PointCoord - 0.5); if (r > 0.5) discard; gl_FragColor = vec4(uTint, vA * smoothstep(0.5, 0.2, r)); }",
  });
  const ash = new THREE.Points(geo, flakes);
  ash.frustumCulled = false;
  ash.renderOrder = 5;
  scene.add(ash);
  let time = 0;
  return {
    update(dt, x, y) {
      time += dt;
      flakes.uniforms.uTime.value = time;
      flakes.uniforms.uAt.value.set(x, lift(x, y), -y);
      const far = (o) => Math.hypot(o.x - x, o.y - y);
      const close = fires.filter((f) => far(f) < NEAR).sort((a, b) => far(a) - far(b)).slice(0, 4);
      close.forEach((f, i) => {
        war.smoulder(f, dt);
        if (i < 2) mood.fire(f.key, f.x, f.y, f.z, f.heat);
      });
      if (lights.length) [...lamps].sort((a, b) => far(a) - far(b)).slice(0, lights.length).forEach((l, i) => lights[i].position.set(l.x, lift(l.x, l.y) + 4.5, -l.y));
    },
  };
}
