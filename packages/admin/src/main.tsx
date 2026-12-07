import "./i18n.js"
import "./styles/index.css"
import { RouterProvider, createRouter } from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { watchSessionAcrossTabs } from "./lib/auth.js"
import { RouteError, RoutePending } from "./pages/-route-states.js"
import { routeTree } from "./route.gen.js"

const router = createRouter({
  routeTree,
  defaultPendingComponent: RoutePending,
  defaultErrorComponent: RouteError,
  // A fast page never flashes the skeleton.
  defaultPendingMs: 200,
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

watchSessionAcrossTabs()

const root = document.getElementById("root")

if (!root) {
  throw new Error("Root element not found")
}

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
