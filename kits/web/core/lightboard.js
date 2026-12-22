// A few real lights shared by everything that wants to shine. three.js writes every point light out in full in every lit
// shader, lit or dark: nineteen of them (muzzle flashes, blasts, fires, lamps, nearly all dark nearly all the time)
// made forty shaders so long that Windows, which translates each for Direct3D, stood still for minutes over them.
// So: whoever wants a light asks the scene's board for a lamp, and sets its position, colour and intensity as on a real one;
// before each frame the board gives its few real lights to the lamps that matter most where the player looks.
import * as THREE from "three";

export const REAL = 4;
const KEEP = 1.35; // a lamp that has a light keeps it until another matters this much more: no flicker between equals
const BOARDS = new WeakMap();

/** What a lamp adds at the place looked at: its strength, less the further off it is. */
export function worth(lamp, at) {
  if (!(lamp.intensity > 0.05) || lamp.visible === false) return 0;
  const d = Math.max(0, lamp.position.distanceTo(at) - lamp.distance);
  return (lamp.intensity * Math.max(1, lamp.distance)) / (1 + (d * d) / 16);
}

/** Which lamp each light serves next: holders is the lamp each has now (or null). A lamp stays with the light it has. */
export function assign(lamps, holders, at) {
  const best = lamps.map((lamp) => [worth(lamp, at) * (holders.includes(lamp) ? KEEP : 1), lamp]).filter(([w]) => w > 0)
    .sort((a, b) => b[0] - a[0]).slice(0, holders.length).map(([, lamp]) => lamp);
  const next = holders.map((h) => (best.includes(h) ? h : null));
  const waiting = best.filter((lamp) => !next.includes(lamp));
  return next.map((h) => h ?? waiting.shift() ?? null);
}

/** The scene's board; its lights are there from the first call, so no shader is built again when one goes on. */
export function boardOf(scene, real = REAL) {
  if (BOARDS.has(scene)) return BOARDS.get(scene);
  const lights = Array.from({ length: real }, () => scene.add(new THREE.PointLight(0xffffff, 0, 10, 1.7)).children.at(-1));
  const lamps = [];
  let holders = lights.map(() => null);
  const board = {
    lights,
    /** A lamp: {position, color, intensity, distance, decay}, used as a THREE.PointLight is. */
    lamp(color = 0xffffff, intensity = 0, distance = 10, decay = 1.7) {
      const lamp = { position: new THREE.Vector3(), color: new THREE.Color(color), intensity, distance, decay, visible: true };
      lamps.push(lamp);
      return lamp;
    },
    /** Before a frame is drawn: the lights to the lamps that matter most near `at` (THREE.Vector3). */
    settle(at) {
      holders = assign(lamps, holders, at);
      holders.forEach((lamp, i) => {
        const l = lights[i];
        l.intensity = lamp?.intensity ?? 0;
        if (!lamp) return;
        l.position.copy(lamp.position);
        l.color.copy(lamp.color);
        Object.assign(l, { distance: lamp.distance, decay: lamp.decay });
      });
    },
  };
  BOARDS.set(scene, board);
  return board;
}
