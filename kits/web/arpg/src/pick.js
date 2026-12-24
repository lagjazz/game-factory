// Which scene: ?scene=name in the browser, SCENE=name for the tools. A scene is public/scenes/<name>.json: {scene, look}.
const inPage = typeof window !== "undefined" && typeof document !== "undefined";
export const NAME = ((inPage ? new URLSearchParams(location.search).get("scene") : process.env.SCENE) || "monastery").replace(/[^\w-]/g, "");
export const FILE = inPage ? await (await fetch(`./scenes/${NAME}.json`)).json() : JSON.parse((await import(/* @vite-ignore */ "node:fs")).readFileSync(new URL(`../public/scenes/${NAME}.json`, import.meta.url), "utf8"));
