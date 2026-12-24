// SCENE=name node check.mjs : can public/scenes/<name>.json work? Says what to change. Exit code 1 = not yet.
import { faults, lookFaults } from "./src/faults.js";
import { USUAL } from "./src/look.js";
import { FILE } from "./src/pick.js";
import { SCENE } from "./src/scene.js";
const wrong = [...faults(SCENE), ...lookFaults(USUAL, FILE.look)];
console.log(wrong.length ? wrong.map((w) => `- ${w}`).join("\n") : "scene ok");
process.exit(wrong.length ? 1 : 0);
