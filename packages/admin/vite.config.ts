import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [
    tanstackRouter({
      target: "react",
      routesDirectory: "./src/pages",
      generatedRouteTree: "./src/route.gen.ts",
      routeFileIgnorePattern: "\\.test\\.tsx?$",
    }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@pp/common": fileURLToPath(new URL("../common/src", import.meta.url)),
    },
  },
  server: {
    // The redirect URI http://localhost:5174/auth/callback is registered
    // exactly, so a busy port must fail instead of moving to 5175.
    port: 5174,
    strictPort: true,
    host: "0.0.0.0",
    // The API runs on 3001 here (the learner dev server holds 3000).
    proxy: { "/api": { target: "http://localhost:3001" } },
  },
  preview: { port: 4174, host: "0.0.0.0" },
  build: { chunkSizeWarningLimit: 2000 },
})
