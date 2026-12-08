import { Link, createFileRoute, useRouter } from "@tanstack/react-router"
import { useEffect, type JSX } from "react"
import { z } from "zod"
import { MathEmpty, MathFrame } from "../components/MathFrame.js"
import { MathRequestList } from "../components/MathRequestList.js"
import { listMathGenerationRequests } from "../lib/math-candidates-api.js"
import { hasPending } from "../lib/math-patterns.js"
import type { MathRequestPage } from "../lib/math-types.js"

const searchSchema = z.object({ cursor: z.uuid().optional().catch(undefined) })
const REFRESH_MS = 3000
const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "short" })
const dayOf = (iso: string) => day.format(new Date(iso))

export function RequestsScreen({
  page,
  cursor,
  refresh,
}: {
  readonly page: MathRequestPage
  readonly cursor: string | undefined
  readonly refresh: () => void
}): JSX.Element {
  const pending = hasPending(page.items)

  // A generating request finishes within seconds; poll until none is pending.
  useEffect(() => {
    if (!pending) {
      return undefined
    }

    const timer = setInterval(refresh, REFRESH_MS)

    return () => {
      clearInterval(timer)
    }
  }, [pending, refresh])

  return (
    <MathFrame tab="requests">
      {page.items.length > 0 ? (
        <MathRequestList items={page.items} dayOf={dayOf} />
      ) : (
        <MathEmpty
          title="No requests yet"
          text="Ask for a first set of questions."
        />
      )}
      <div className="actions">
        {cursor ? (
          <Link className="btn sec" to="/candidates" search={{}}>
            Newest requests
          </Link>
        ) : null}
        {page.nextCursor ? (
          <Link
            className="btn sec"
            to="/candidates"
            search={{ cursor: page.nextCursor }}
          >
            Older requests
          </Link>
        ) : null}
      </div>
    </MathFrame>
  )
}

export const Route = createFileRoute("/_shell/candidates/")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => ({ cursor: search.cursor }),
  loader: ({ deps, abortController }) =>
    listMathGenerationRequests(deps.cursor, abortController.signal),
  component: RequestsRoute,
})

function RequestsRoute() {
  const page = Route.useLoaderData()
  const { cursor } = Route.useSearch()
  const router = useRouter()

  return (
    <RequestsScreen
      page={page}
      cursor={cursor}
      refresh={() => void router.invalidate()}
    />
  )
}
