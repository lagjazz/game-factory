// An ASCII FBX (Blender reads only binary ones) -> OBJ with every part in place, through three.js's FBX loader.
// node fbx_ascii.mjs WEBKIT_NODE_MODULES SRC.fbx DST.obj
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [mods, src, dst] = process.argv.slice(2);
const load = (p) => import(pathToFileURL(join(mods, p)).href);
// the loader asks for pictures through the page; there is none here, and the textures are put on later
globalThis.self = globalThis;
globalThis.window = globalThis;
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} }) };
const { FBXLoader } = await load("three/examples/jsm/loaders/FBXLoader.js");
const { OBJExporter } = await load("three/examples/jsm/exporters/OBJExporter.js");
const data = readFileSync(src);
const root = new FBXLoader().parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), "");
root.updateMatrixWorld(true);
let meshes = 0;
root.traverse((o) => o.isMesh && meshes++);
if (!meshes) throw new Error("no mesh in the FBX");
writeFileSync(dst, new OBJExporter().parse(root));
console.log(JSON.stringify({ meshes }));
