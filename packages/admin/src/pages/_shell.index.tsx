import { createFileRoute } from "@tanstack/react-router"

// A stand-in so the shell has a page to show; Task 15 replaces it.
export const Route = createFileRoute("/_shell/")({
  component: () => (
    <div className="wrap stack lg">
      <h1 className="title" tabIndex={-1} data-title>
        Overview
      </h1>
    </div>
  ),
})
