import { defineConfig } from "vite";
export default defineConfig({ base: "./", build: { target: "es2022", chunkSizeWarningLimit: 4000 }, server: { host: "0.0.0.0", port: 8097, strictPort: true, allowedHosts: true } });
