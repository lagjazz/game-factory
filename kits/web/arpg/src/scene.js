import { FILE } from "./pick.js";
/** What stands where; the fields are explained in docs/guides/24-dark-arpg-scene.md. */
export const SCENE = { torn: 1, holes: 1, grass: 1, water: 1, snow: 0, liquid: "water", surfaces: ["stone_pavers", "brown_mud_dry", "burned_ground_01"], props: [], grow: [], weather: null, ...FILE.scene };
