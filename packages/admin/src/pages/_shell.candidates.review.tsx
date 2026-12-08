import { Link, createFileRoute } from "@tanstack/react-router"
import type { JSX } from "react"
import { z } from "zod"
import { CandidateList } from "../components/CandidateList.js"
import { MathEmpty, MathFrame } from "../components/MathFrame.js"
import { listMathCandidatePage } from "../lib/math-candidates-api.js"
import type { MathCandidatePage } from "../lib/math-types.js"

const STATUSES = [
  { value: "in_review", label: "To review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
] as const
type ViewStatus = (typeof STATUSES)[number]["value"]

export const reviewSearchSchema = z.object({
  status: z.enum(["in_review", "approved", "rejected"]).catch("in_review"),
  requestId: z.uuid().optional().catch(undefined),
  cursor: z.uuid().optional().catch(undefined),
})

export function ReviewQueueScreen({
  page,
  status,
  requestId,
}: {
  readonly page: MathCandidatePage
  readonly status: ViewStatus
  readonly requestId: string | undefined
}): JSX.Element {
  return (
    <MathFrame tab="review">
      <div className="seg" role="group" aria-label="Filter">
        {STATUSES.map((entry) => (
          <Link
            key={entry.value}
            to="/candidates/review"
            search={{ status: entry.value, requestId }}
            aria-current={status === entry.value ? "true" : undefined}
          >
            {entry.label}
          </Link>
        ))}
      </div>
      {page.items.length > 0 ? (
        <CandidateList items={page.items} />
      ) : (
        <MathEmpty
          title="Nothing in this list"
          text={
            status === "in_review"
              ? "New questions appear here when a request is ready."
              : undefined
          }
        />
      )}
      {page.nextCursor ? (
        <div className="actions">
          <Link
            className="btn sec"
            to="/candidates/review"
            search={{ status, requestId, cursor: page.nextCursor }}
          >
            More
          </Link>
        </div>
      ) : null}
    </MathFrame>
  )
}

export const Route = createFileRoute("/_shell/candidates/review")({
  validateSearch: reviewSearchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ deps, abortController }) =>
    listMathCandidatePage(
      { status: deps.status, requestId: deps.requestId },
      { cursor: deps.cursor },
      abortController.signal,
    ),
  component: ReviewQueueRoute,
})

function ReviewQueueRoute() {
  const page = Route.useLoaderData()
  const { status, requestId } = Route.useSearch()

  return <ReviewQueueScreen page={page} status={status} requestId={requestId} />
}
