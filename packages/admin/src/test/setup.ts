import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach, vi } from "vitest"
import "../i18n.js"

vi.stubEnv("VITE_AUTH_ISSUER", "https://auth.test")

// Testing Library only cleans up on its own when `afterEach` is a global.
afterEach(() => {
  cleanup()
})
