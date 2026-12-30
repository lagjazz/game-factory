// Which scene: ?scene=name shows one without a fight (for pictures and films), SCENE=name does so for the tools; otherwise it is
// the area the running game has reached. A scene is public/scenes/<name>.json: {scene, look}.
import { areaAt, AREAS } from "./play/rules.js";

const inPage = typeof window !== "undefined" && typeof document !== "undefined";
const asked = inPage ? new URLSearchParams(location.search) : null;
const RUN = "gate-run";
export const SHOW = !!asked?.get("scene");
/** The run so far: {area, carry}. Kept for this browser tab, so that a new area can be loaded as a new page. */
export function readRun() {
  if (asked?.get("area") === "trial") return { area: "trial", carry: {}, fresh: true };
  if (asked?.has("area")) return { area: Math.min(AREAS.length - 1, Math.max(0, +asked.get("area") || 0)), carry: {}, fresh: true };
  try { const r = JSON.parse(sessionStorage.getItem(RUN)); if (AREAS[r?.area]) return r; } catch { /* no run yet */ }
  return { area: 0, carry: {}, fresh: true };
}
export function saveRun(run) { try { if (run) sessionStorage.setItem(RUN, JSON.stringify(run)); else sessionStorage.removeItem(RUN); } catch { /* private window: the run ends with the page */ } }
export const NAME = ((inPage ? asked.get("scene") ?? areaAt(readRun().area).scene : process.env.SCENE) || "monastery").replace(/[^\w-]/g, "");
export const FILE = inPage ? await (await fetch(`./scenes/${NAME}.json`)).json() : JSON.parse((await import(/* @vite-ignore */ "node:fs")).readFileSync(new URL(`../public/scenes/${NAME}.json`, import.meta.url), "utf8"));
