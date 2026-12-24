// Scans packed for the shaders: [colour + height] and [normal + roughness] of several surfaces in two texture arrays, so that a
// ground of many layers costs two samplers instead of a dozen.
import * as THREE from "three";

const DIR = "./assets/tex/";
const SIZE = 1024;

async function pixels(file) {
  const img = await new THREE.ImageLoader().loadAsync(DIR + file);
  const c = new OffscreenCanvas(SIZE, SIZE);
  const g = c.getContext("2d", { willReadFrequently: true });
  g.translate(0, SIZE); g.scale(1, -1);                       // rows from the bottom, as GL counts
  g.drawImage(img, 0, 0, SIZE, SIZE);
  return g.getImageData(0, 0, SIZE, SIZE).data;
}

function array(data, layers, srgb, renderer) {
  const t = new THREE.DataArrayTexture(data, SIZE, SIZE, layers);
  t.format = THREE.RGBAFormat;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** colour.a = height; relief.rg = normal (x, y; +y towards +v), b = roughness, a = occlusion */
export async function layered(names, renderer) {
  const n = SIZE * SIZE * 4;
  const colour = new Uint8Array(n * names.length), relief = new Uint8Array(n * names.length);
  await Promise.all(names.map(async (name, l) => {
    const [diff, nor, arm, disp] = await Promise.all(["diff", "nor", "arm", "disp"].map((k) => pixels(`${name}_${k}.jpg`)));
    for (let i = 0, o = l * n; i < n; i += 4, o += 4) {
      colour[o] = diff[i]; colour[o + 1] = diff[i + 1]; colour[o + 2] = diff[i + 2]; colour[o + 3] = disp[i];
      relief[o] = nor[i]; relief[o + 1] = 255 - nor[i + 1]; relief[o + 2] = arm[i + 1]; relief[o + 3] = arm[i];
    }
  }));
  return { colour: array(colour, names.length, true, renderer), relief: array(relief, names.length, false, renderer) };
}

export function surface(name, renderer, options = {}) {
  const load = (k, srgb) => {
    const t = new THREE.TextureLoader().load(`${DIR}${name}_${k}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const arm = load("arm");
  return new THREE.MeshStandardMaterial({ map: load("diff", true), normalMap: load("nor"), normalScale: new THREE.Vector2(1, -1), roughnessMap: arm, aoMap: arm, roughness: 1, metalness: 0, ...options });
}
