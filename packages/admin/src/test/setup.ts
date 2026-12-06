import "@testing-library/jest-dom/vitest"
import { vi } from "vitest"

vi.stubEnv("VITE_AUTH_ISSUER", "https://auth.test")
