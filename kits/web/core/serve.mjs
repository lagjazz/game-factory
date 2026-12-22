// A tiny static file server for the checks.
import { createServer } from "node:http";
import { readFileSync, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webp": "image/webp", ".ogg": "audio/ogg", ".glb": "model/gltf-binary" };

export function serve(root) {
  const server = createServer((q, s) => {
    const path = resolve(root, "." + decodeURIComponent(new URL(q.url, "http://x").pathname));
    if (path !== root && !path.startsWith(root + sep)) return s.writeHead(403).end();
    try {
      const file = statSync(path).isDirectory() ? join(path, "index.html") : path; // a chapter of several has its own
      const body = readFileSync(file);
      s.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
    } catch {
      s.writeHead(404).end();
    }
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

export const CHROME = ["--use-angle=vulkan", "--enable-features=Vulkan", "--disable-vulkan-surface", "--ignore-gpu-blocklist", "--enable-gpu"];
