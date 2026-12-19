import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { readPort } from "./src/server/config.ts";

const port = readPort(loadEnv("development", import.meta.dirname, "PORT").PORT);

export default defineConfig({
  define: { "import.meta.env.MOVO_DEV_ORIGIN": JSON.stringify(`http://127.0.0.1:${port}`) },
  plugins: [
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
      routesDirectory: "./src/web/routes",
      generatedRouteTree: "./src/web/routeTree.gen.ts",
    }),
    react(),
    tailwindcss(),
  ],
  resolve: { alias: { "@": resolve(import.meta.dirname, "src/web") } },
  build: { outDir: "dist/web" },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
    proxy: { "/api": { target: `http://127.0.0.1:${port}`, changeOrigin: false } },
  },
});
