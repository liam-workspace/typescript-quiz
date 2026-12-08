import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { AttemptRow } from "../components/AttemptRow.js"
import { Chip } from "../components/Chip.js"
import { EmptyState } from "../components/EmptyState.js"
import { LoadMore } from "../components/LoadMore.js"
import { PageHead } from "../components/PageHead.js"
import { QuizSelect } from "../components/QuizSelect.js"
import { ResultsTabs } from "../components/ResultsTabs.js"
import { listAdminResults, listAdminTests } from "../lib/admin-api.js"
import type { AdminResultPage, AdminTestPage } from "../lib/api-types.js"
import {
  loadLearnerDirectory,
  type LearnerDirectory,
} from "../lib/learner-directory.js"
import { settle, type Loaded } from "../lib/load.js"
import { usePagedList } from "../lib/use-paged-list.js"

const PAGE = 20
const QUIZ_CHOICES = 100
const id = z.guid().optional().catch(undefined)
const searchSchema = z.object({ testId: id, learnerId: id })

export type ResultsSearch = z.output<typeof searchSchema>

export interface ResultsData {
  readonly page: AdminResultPage
  readonly names: LearnerDirectory
  readonly quizzes: Loaded<AdminTestPage>
}

export async function loadResults({
  testId,
  learnerId,
}: ResultsSearch): Promise<ResultsData> {
  const [page, names, quizzes] = await Promise.all([
    listAdminResults({ limit: PAGE, testId, learnerId }),
    loadLearnerDirectory(),
    settle(listAdminTests({ limit: QUIZ_CHOICES })),
  ])

  return { page, names, quizzes }
}

export interface ResultsScreenProps {
  readonly data: ResultsData
  readonly testId: string | undefined
  readonly learnerId: string | undefined
  readonly onQuiz: (testId: string | undefined) => void
  readonly onClear: () => void
  readonly readPage: (cursor: string) => Promise<AdminResultPage>
}

export function ResultsScreen({
  data,
  testId,
  learnerId,
  onQuiz,
  onClear,
  readPage,
}: ResultsScreenProps) {
  const list = usePagedList(data.page, readPage)
  const filtered = testId !== undefined || learnerId !== undefined

  return (
    <div className="wrap stack lg">
      <PageHead title="Results" sub="Finished attempts only." />
      <ResultsTabs active="attempts" testId={testId} />
      <div className="filters">
        <QuizSelect
          options={data.quizzes.ok ? data.quizzes.value.items : []}
          value={testId}
          onChange={onQuiz}
        />
        {learnerId === undefined ? null : (
          <Chip tone="teal">Learner: {data.names.nameOf(learnerId)}</Chip>
        )}
        {filtered ? (
          <button type="button" className="btn ghost" onClick={onClear}>
            Clear filters
          </button>
        ) : null}
      </div>
      {list.items.length === 0 ? (
        <EmptyState
          icon="chart"
          title={filtered ? "No results match" : "No results yet"}
          text="Finished attempts appear here."
        />
      ) : (
        <div className="list">
          {list.items.map((attempt) => (
            <AttemptRow
              key={attempt.attemptId}
              attempt={attempt}
              learnerName={data.names.nameOf(attempt.learnerId)}
            />
          ))}
        </div>
      )}
      <LoadMore
        noun="results"
        hasMore={list.hasMore}
        loading={list.loading}
        failed={list.failed}
        onLoadMore={list.loadMore}
      />
    </div>
  )
}

export const Route = createFileRoute("/_shell/results/")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadResults(deps),
  component: function ResultsRoute() {
    const data = Route.useLoaderData()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()

    return (
      <ResultsScreen
        key={JSON.stringify(search)}
        data={data}
        testId={search.testId}
        learnerId={search.learnerId}
        onQuiz={(testId) => {
          void navigate({ search: (previous) => ({ ...previous, testId }) })
        }}
        onClear={() => {
          void navigate({ search: {} })
        }}
        readPage={(cursor) =>
          listAdminResults({
            limit: PAGE,
            testId: search.testId,
            learnerId: search.learnerId,
            cursor,
          })
        }
      />
    )
  },
})
