import { fileURLToPath } from "node:url"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "virtual:pwa-register": fileURLToPath(
        new URL("./src/test/virtual-pwa-register.ts", import.meta.url),
      ),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    // Pinned so the suite does not depend on a developer's gitignored
    // .env.local (absent in CI and fresh checkouts).
    env: {
      VITE_AUTH_ISSUER: "https://auth-dev.icovn.me",
      VITE_AUTH_CLIENT_ID: "local-dev",
      VITE_AUTH_REDIRECT_URI: "http://localhost:3000/callback",
    },
  },
})
