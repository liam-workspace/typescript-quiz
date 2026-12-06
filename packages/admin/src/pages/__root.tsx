import { Outlet, createRootRoute } from "@tanstack/react-router"

export function RouteNotFound() {
  return (
    <main className="hero">
      <h1 className="title" tabIndex={-1} data-title>
        That page isn't here
      </h1>
      <p className="sub">It may have been moved or deleted.</p>
      <a className="btn big block" href="/">
        Go to overview
      </a>
    </main>
  )
}

export const Route = createRootRoute({
  component: Outlet,
  notFoundComponent: RouteNotFound,
})
