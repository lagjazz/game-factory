// From the sim's flat ground to the picture's: everything that stands on the ground or happens above it is placed
// through here, so a bridge lifts fighters, blows, dust, cracks and the camera alike (water.js heightOf).
import * as THREE from "three";
import { heightOf } from "./water.js";

let bridges = [];

/** The bridges of the chapter now playing (level.bridges). */
export function layGround(list) {
  bridges = list ?? [];
}

/** Height of the ground at the sim's (x, y). */
export const lift = (x, y) => heightOf(bridges, x, y);

/** The sim's (x, y, z above the ground) in the picture's space. */
export const stand = (x, y, z = 0) => new THREE.Vector3(x, z + heightOf(bridges, x, y), -y);

/** Height of the ground under a point of the picture's space. */
export const under = (p) => heightOf(bridges, p.x, -p.z);
