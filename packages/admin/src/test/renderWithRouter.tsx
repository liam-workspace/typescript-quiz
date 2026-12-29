import {
  RouterContextProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router"
import { render } from "@testing-library/react"
import type { ReactNode } from "react"

// Every path the finished admin app has, so `Link` can build hrefs in tests.
const PATHS = [
  "/",
  "/quizzes",
  "/quizzes/$testId",
  "/learners",
  "/learners/$learnerId",
  "/results",
  "/results/summary",
  "/results/attempts/$attemptId",
  "/candidates",
  "/candidates/new",
  "/candidates/review",
  "/candidates/import",
  "/candidates/$candidateId",
  "/sign-in",
  "/not-admin",
  "/quizzes/new",
  "/quizzes/import",
  "/quizzes/$testId/edit",
  "/quizzes/$testId/check",
  "/quizzes/$testId/export",
  "/quizzes/$testId/access",
  "/questions",
  "/questions/$versionId/$questionId",
  "/media",
  "/tokens",
]

export function renderWithRouter(children: ReactNode, initialEntry = "/") {
  const root = createRootRoute()
  const router = createRouter({
    routeTree: root.addChildren(
      PATHS.map((path) => createRoute({ getParentRoute: () => root, path })),
    ),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  })

  return {
    router,
    ...render(
      <RouterContextProvider router={router}>{children}</RouterContextProvider>,
    ),
  }
}
