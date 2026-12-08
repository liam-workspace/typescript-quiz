import {
  RouterProvider,
  createMemoryHistory,
  createRouter,
} from "@tanstack/react-router"
import { render } from "@testing-library/react"
import { vi } from "vitest"
import { RouteError, RoutePending } from "../pages/-route-states.js"
import { routeTree } from "../route.gen.js"

// A page in the real route tree, as the router builds it in the browser. The
// test file must replace the access guard first:
//   vi.mock("../lib/admin-access.js", () => ({
//     requireAdminAccess: vi.fn(() => Promise.resolve()),
//     resetAdminAccess: vi.fn(),
//   }))
export function visit(path: string) {
  vi.stubGlobal("scrollTo", vi.fn())

  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
    defaultHashScrollIntoView: false,
    defaultPendingComponent: RoutePending,
    defaultErrorComponent: RouteError,
  })

  return { router, ...render(<RouterProvider router={router} />) }
}

type Reply = object

// Stubs fetch with one reply per URL (path and query, as the app asks for
// it). An URL nobody listed fails the test instead of hanging it.
export function answer(replies: Record<string, Reply>) {
  const fetch = vi.fn((input: string, _init?: RequestInit) => {
    const reply = replies[input] as Reply | undefined

    if (reply === undefined) {
      return Promise.reject(new Error(`Unexpected request: ${input}`))
    }

    const body =
      typeof reply === "function"
        ? (reply as () => Response | Promise<Response>)()
        : reply

    return Promise.resolve(body).then((value) =>
      value instanceof Response ? value : Response.json(value),
    )
  })

  vi.stubGlobal("fetch", fetch)

  return fetch
}

export function problem(status: number, type = "problem") {
  return () => Response.json({ type, title: type, status }, { status })
}

export const page = <T,>(items: T[], nextCursor: string | null = null) => ({
  items,
  nextCursor,
})
