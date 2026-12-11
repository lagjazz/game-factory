import { defineConfig } from "vite";
export default defineConfig({ base: "./", build: { target: "es2022", chunkSizeWarningLimit: 4000 }, test: { testTimeout: 60000 }, resolve: { preserveSymlinks: true } });
