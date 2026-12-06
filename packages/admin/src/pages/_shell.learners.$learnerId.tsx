import { Link, createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { AttemptRow } from "../components/AttemptRow.js"
import { EmptyState } from "../components/EmptyState.js"
import { LoadMore } from "../components/LoadMore.js"
import { PageHead } from "../components/PageHead.js"
import { findAdminLearner, listAdminResults } from "../lib/admin-api.js"
import type { AdminLearnerSummary, AdminResultPage } from "../lib/api-types.js"
import { formatDay, plural } from "../lib/format.js"
import { usePagedList } from "../lib/use-paged-list.js"

const PAGE = 20

export interface LearnerData {
  readonly learner: AdminLearnerSummary
  readonly attempts: AdminResultPage
}

// Null means no such learner. An id that is not even an id is not looked for,
// so a mistyped address costs no requests.
export async function loadLearner(
  learnerId: string,
): Promise<LearnerData | null> {
  if (!z.guid().safeParse(learnerId).success) {
    return null
  }

  const learner = await findAdminLearner(learnerId)

  if (learner === null) {
    return null
  }

  return {
    learner,
    attempts: await listAdminResults({ limit: PAGE, learnerId }),
  }
}

export interface LearnerScreenProps {
  readonly data: LearnerData
  readonly readPage: (cursor: string) => Promise<AdminResultPage>
}

export function LearnerScreen({ data, readPage }: LearnerScreenProps) {
  const { learner } = data
  const list = usePagedList(data.attempts, readPage)

  return (
    <div className="wrap stack lg">
      <PageHead
        title={learner.displayName}
        sub={<span className="break">{learner.email}</span>}
        actions={
          <Link
            className="btn sec"
            to="/results"
            search={{ learnerId: learner.id }}
          >
            All results
          </Link>
        }
      />
      <p className="meta">
        {plural(learner.attemptCount, "finished attempt")}
        {learner.lastAttemptAt
          ? ` · last ${formatDay(learner.lastAttemptAt)}`
          : ""}
      </p>
      <section className="stack">
        <h2 className="h2">Attempts</h2>
        {list.items.length === 0 ? (
          <EmptyState icon="clock" title="No attempts yet" />
        ) : (
          <div className="list">
            {list.items.map((attempt) => (
              <AttemptRow key={attempt.attemptId} attempt={attempt} />
            ))}
          </div>
        )}
        <LoadMore
          noun="attempts"
          hasMore={list.hasMore}
          loading={list.loading}
          failed={list.failed}
          onLoadMore={list.loadMore}
        />
      </section>
    </div>
  )
}

function LearnerNotFound() {
  return (
    <div className="wrap stack lg">
      <EmptyState
        icon="users"
        title="That learner isn't here"
        text="They may not have signed in yet."
        action={
          <Link className="btn" to="/learners">
            All learners
          </Link>
        }
      />
    </div>
  )
}

export const Route = createFileRoute("/_shell/learners/$learnerId")({
  loader: ({ params }) => loadLearner(params.learnerId),
  component: function LearnerRoute() {
    const data = Route.useLoaderData()

    return data ? (
      <LearnerScreen
        key={data.learner.id}
        data={data}
        readPage={(cursor) =>
          listAdminResults({ limit: PAGE, learnerId: data.learner.id, cursor })
        }
      />
    ) : (
      <LearnerNotFound />
    )
  },
})
