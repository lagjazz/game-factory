// Bombed houses of a city level (made by factory/workers/td_ruins.py, all in one ruins.glb): one in each
// map.ruins circle, where nothing can be built, and more around the battlefield, beside and behind it.
import * as THREE from "three";

const half = (h) => Math.hypot(h.w, h.d) / 2;
const QUARTER = Math.PI / 2;
const SHRINK = [1, 0.85, 0.7, 0.55]; // a house may be built smaller to fit a site; below that it looks like a toy

/** Which way a house turns so that its front (-y) looks at the nearest road, in steps of 90 degrees. */
export function faceRoad(road, x, y) {
  const e = 0.5;
  const toRoad = Math.atan2(-(road(x, y + e) - road(x, y - e)), -(road(x + e, y) - road(x - e, y)));
  return Math.round((toRoad + QUARTER) / QUARTER) * QUARTER;
}

/**
 * Where the houses stand: [{x, y, yaw, house}]. Every house keeps clear of roads, water, the edge and each other;
 * the ones added around the field stay off the field and out of the strip in front of it, so they hide nothing.
 * field = map.size; box = the slab; road/water/outside = distances in metres; level(x, y) = ground height.
 */
export function siteHouses({ houses, circles = [], field, box, road, water, outside, level, rnd, most = 14 }) {
  if (!houses?.length) return [];
  const placed = [];
  const free = (x, y, r) => placed.every((p) => Math.hypot(p.x - x, p.y - y) > r + half(p.house) * p.scale + 0.8);
  const flat = (x, y, r) => {
    const hs = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]].map(([i, j]) => level(x + i * r * 0.7, y + j * r * 0.7));
    return Math.max(...hs) - Math.min(...hs) < 2.6; // a ruin may sit in a slope, buried on the high side, but not across a cliff
  };
  const bigFirst = [...houses].sort((a, b) => half(b) - half(a));
  const used = new Map();
  // a house that fills the circle and has been used least, so a street is not one house over and over
  const pick = (list) => {
    const least = Math.min(...list.map((h) => used.get(h) ?? 0));
    const fresh = list.filter((h) => (used.get(h) ?? 0) === least);
    return fresh[Math.floor(rnd() * fresh.length)];
  };
  const add = (site) => (placed.push(site), used.set(site.house, (used.get(site.house) ?? 0) + 1));
  for (const [x, y, r] of circles) {
    // any house shrunk no further than SHRINK allows, filling the circle as well as it can
    const scaleFor = (h) => Math.min(1, (r + 0.6) / half(h));
    const fits = bigFirst.filter((h) => scaleFor(h) >= SHRINK.at(-1));
    const big = fits.filter((h) => half(h) >= 0.6 * r);
    const easy = big.filter((h) => scaleFor(h) >= SHRINK[1]); // houses that hardly need shrinking come first
    const house = easy.length ? pick(easy) : big.length ? pick(big) : bigFirst.at(-1);
    add({ x, y, yaw: faceRoad(road, x, y), house, scale: Math.max(SHRINK.at(-1), scaleFor(house)) });
  }
  const spots = [];
  for (let x = box[0]; x <= box[2]; x += 2) for (let y = field[1]; y <= box[3]; y += 2) spots.push([x + rnd() - 0.5, y + rnd() - 0.5]);
  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }
  for (const [x, y] of spots) {
    if (placed.length >= circles.length + most) break;
    const fits = ([house, scale]) => {
      const r = half(house) * scale;
      const onSlab = x - r > box[0] + 0.5 && x + r < box[2] - 0.5 && y - r > field[1] && y + r < box[3] - 0.5;
      return onSlab && outside(x, y) > r - 0.5 && road(x, y) > r + 2.5 && water(x, y) > r + 2.5 && flat(x, y, r) && free(x, y, r);
    };
    // the least used house that fits here
    const order = houses.map((h) => [used.get(h) ?? 0, rnd(), h]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const choice = SHRINK.flatMap((k) => order.map(([, , h]) => [h, k])).find(fits);
    if (choice) add({ x, y, yaw: faceRoad(road, x, y), house: choice[0], scale: choice[1] });
  }
  return placed.map((p) => {
    const r = half(p.house) * p.scale * 0.7;
    const low = Math.min(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => level(p.x + i * r, p.y + j * r)));
    return { ...p, z: low - 0.15 }; // sunk into the lowest corner, so no side floats
  });
}

/** Put the houses in the scene, one instanced mesh per house and material. Returns the places that may burn. */
export async function buildRuins(scene, loader, file, sites) {
  if (!sites.length) return [];
  const { scene: root } = await loader.loadAsync(file);
  root.updateMatrixWorld(true);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  for (const name of new Set(sites.map((s) => s.house.name))) {
    const node = root.getObjectByName(name);
    if (!node) continue;
    const mine = sites.filter((s) => s.house.name === name);
    node.traverse((o) => {
      if (!o.isMesh) return;
      // every house stands at the file's origin; its node carries the scale that unpacks the compressed vertices
      const local = o.matrixWorld;
      const mesh = new THREE.InstancedMesh(o.geometry, o.material, mine.length);
      mine.forEach((s, i) => mesh.setMatrixAt(i, m4.compose(new THREE.Vector3(s.x, s.z, -s.y), q.setFromAxisAngle(UP, s.yaw), new THREE.Vector3(s.scale, s.scale, s.scale)).multiply(local)));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
    });
  }
  // fires smoulder inside some of them
  return sites.filter((_, i) => i % 3 === 0).map((s) => ({ x: s.x, y: s.y, z: 0.3 })); // z above the ground
}
