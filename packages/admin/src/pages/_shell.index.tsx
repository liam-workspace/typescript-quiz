import { Link, createFileRoute, useRouter } from "@tanstack/react-router"
import { AttemptRow } from "../components/AttemptRow.js"
import { EmptyState } from "../components/EmptyState.js"
import { ErrorState } from "../components/ErrorState.js"
import { Icon } from "../components/Icon.js"
import { PageHead } from "../components/PageHead.js"
import { StatTile } from "../components/StatTile.js"
import {
  getAdminOverview,
  listAdminResults,
  listAdminTests,
} from "../lib/admin-api.js"
import { currentUser } from "../lib/auth.js"
import type {
  AdminOverview,
  AdminResultPage,
  AdminTestPage,
} from "../lib/api-types.js"
import { formatDay, greetingFor, plural } from "../lib/format.js"
import {
  loadLearnerDirectory,
  type LearnerDirectory,
} from "../lib/learner-directory.js"
import { settle, type Loaded } from "../lib/load.js"
import { useOnline } from "../lib/network.js"

const ATTENTION_LIMIT = 5
const RECENT_LIMIT = 4

export interface OverviewData {
  readonly overview: AdminOverview
  readonly drafts: Loaded<AdminTestPage>
  readonly recent: Loaded<AdminResultPage>
  readonly names: LearnerDirectory
}

// The counts are the page; the two lists fail on their own and say so.
export async function loadOverview(): Promise<OverviewData> {
  const [overview, drafts, recent, names] = await Promise.all([
    getAdminOverview(),
    settle(listAdminTests({ status: "draft", limit: ATTENTION_LIMIT })),
    settle(listAdminResults({ limit: RECENT_LIMIT })),
    loadLearnerDirectory(),
  ])

  return { overview, drafts, recent, names }
}

export interface OverviewScreenProps {
  readonly data: OverviewData
  readonly now: Date
  readonly userName: string | null
  readonly offline: boolean
  readonly onRetry: () => void
}

export function OverviewScreen({
  data,
  now,
  userName,
  offline,
  onRetry,
}: OverviewScreenProps) {
  const { overview, drafts, recent, names } = data
  const first = userName?.trim().split(/\s+/u)[0]
  const greeting = first
    ? `${greetingFor(now.getHours())}, ${first}`
    : greetingFor(now.getHours())
  const hiddenDrafts = drafts.ok
    ? overview.tests.drafts - drafts.value.items.length
    : 0

  return (
    <div className="wrap stack lg">
      <PageHead title={greeting} sub={formatDay(now.toISOString())} />
      <div className="tiles">
        <StatTile label="Quizzes" value={overview.tests.total} to="/quizzes" />
        <StatTile
          label="Published"
          value={overview.tests.published}
          to="/quizzes"
          status="published"
        />
        <StatTile
          label="Drafts"
          value={overview.tests.drafts}
          to="/quizzes"
          status="draft"
        />
        <StatTile
          label="Learners"
          value={overview.learners.total}
          to="/learners"
        />
        <StatTile
          label="Completed"
          value={overview.attempts.completed}
          to="/results"
        />
        <StatTile
          label="In progress"
          value={overview.attempts.inProgress}
          to="/results"
        />
      </div>
      {overview.tests.total === 0 ? (
        <EmptyState
          icon="book"
          title="No quizzes yet"
          text="Create one, import a file, or ask Claude to write the first draft."
        />
      ) : (
        <div className="columns">
          <section className="stack" aria-labelledby="attention">
            <h2 className="h2" id="attention">
              Needs your attention
            </h2>
            {drafts.ok ? (
              <div className="list">
                {drafts.value.items.length === 0 ? (
                  <div className="item noicon">
                    <span>Everything is up to date.</span>
                  </div>
                ) : (
                  drafts.value.items.map((quiz) => (
                    <Link
                      key={quiz.id}
                      to="/quizzes/$testId"
                      params={{ testId: quiz.id }}
                      className="item"
                    >
                      <span className="ticon clay">
                        <Icon name="alert" />
                      </span>
                      <span className="name">
                        <strong>{quiz.title}</strong>
                        <br />
                        <span className="meta">
                          {quiz.currentVersionId === null
                            ? "Never published"
                            : "Draft changes not published"}
                        </span>
                      </span>
                      <span className="end">
                        <Icon name="chev" />
                      </span>
                    </Link>
                  ))
                )}
                {hiddenDrafts > 0 ? (
                  <Link
                    to="/quizzes"
                    search={{ status: "draft" }}
                    className="item noicon"
                  >
                    <span>{plural(hiddenDrafts, "more draft")}</span>
                    <Icon name="chev" />
                  </Link>
                ) : null}
              </div>
            ) : (
              <ErrorState noun="drafts" offline={offline} onRetry={onRetry} />
            )}
          </section>
          <section className="stack" aria-labelledby="recent">
            <div className="row">
              <h2 className="h2 grow" id="recent">
                Recent results
              </h2>
              <Link to="/results">All results</Link>
            </div>
            {recent.ok ? (
              <div className="list">
                {recent.value.items.length === 0 ? (
                  <div className="item noicon">
                    <span>No finished attempts yet.</span>
                  </div>
                ) : (
                  recent.value.items.map((attempt) => (
                    <AttemptRow
                      key={attempt.attemptId}
                      attempt={attempt}
                      learnerName={names.nameOf(attempt.learnerId)}
                    />
                  ))
                )}
              </div>
            ) : (
              <ErrorState
                noun="recent results"
                offline={offline}
                onRetry={onRetry}
              />
            )}
          </section>
        </div>
      )}
    </div>
  )
}

export const Route = createFileRoute("/_shell/")({
  loader: loadOverview,
  component: function OverviewRoute() {
    const data = Route.useLoaderData()
    const router = useRouter()
    const online = useOnline()

    return (
      <OverviewScreen
        data={data}
        now={new Date()}
        userName={currentUser()?.name ?? null}
        offline={!online}
        onRetry={() => {
          void router.invalidate()
        }}
      />
    )
  },
})
