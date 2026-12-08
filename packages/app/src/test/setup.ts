import "@testing-library/jest-dom/vitest"
import { configure } from "@testing-library/react"

// The findBy and waitFor helpers poll for elements that appear after a few event-loop turns
// (tens of ms on an idle machine). Their 1000 ms default is a wall-clock
// budget, so on an oversubscribed host (parallel workers plus other
// processes) a starved worker misses it with no product defect. Passing
// tests are unaffected; only a genuinely missing element waits longer
// before failing.
configure({ asyncUtilTimeout: 10_000 })

if (typeof window.matchMedia !== "function") {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
      onchange: null,
    }) as MediaQueryList
}
