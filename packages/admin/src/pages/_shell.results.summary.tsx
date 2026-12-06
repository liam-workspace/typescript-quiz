import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { EmptyState } from "../components/EmptyState.js"
import { PageHead } from "../components/PageHead.js"
import { QuizSelect } from "../components/QuizSelect.js"
import { ResultsTabs } from "../components/ResultsTabs.js"
import { SegmentedFilter } from "../components/SegmentedFilter.js"
import { getAdminResultRollups, listAdminTests } from "../lib/admin-api.js"
import type { AdminResultRollups, AdminTestPage } from "../lib/api-types.js"
import { percent, plural } from "../lib/format.js"
import { settle, type Loaded } from "../lib/load.js"

const LIMIT = 20
const QUIZ_CHOICES = 100
const dimensions = ["tests", "versions", "sections", "questions"] as const
const searchSchema = z.object({
  by: z.enum(dimensions).optional().catch(undefined),
  testId: z.guid().optional().catch(undefined),
})

export type Dimension = (typeof dimensions)[number]

export type SummarySearch = z.output<typeof searchSchema>

export interface SummaryData {
  readonly rollups: AdminResultRollups
  readonly quizzes: Loaded<AdminTestPage>
}

export async function loadSummary({
  testId,
}: SummarySearch): Promise<SummaryData> {
  const [rollups, quizzes] = await Promise.all([
    getAdminResultRollups({ limit: LIMIT, testId }),
    settle(listAdminTests({ limit: QUIZ_CHOICES })),
  ])

  return { rollups, quizzes }
}

export interface SummaryScreenProps {
  readonly data: SummaryData
  readonly by: Dimension
  readonly testId: string | undefined
  readonly onBy: (by: Dimension) => void
  readonly onQuiz: (testId: string | undefined) => void
}

export function SummaryScreen({
  data,
  by,
  testId,
  onBy,
  onQuiz,
}: SummaryScreenProps) {
  const rows = data.rollups[by]

  return (
    <div className="wrap stack lg">
      <PageHead title="Results" sub="Finished attempts only." />
      <ResultsTabs active="summaries" testId={testId} />
      <div className="filters">
        <QuizSelect
          options={data.quizzes.ok ? data.quizzes.value.items : []}
          value={testId}
          onChange={onQuiz}
        />
        <SegmentedFilter
          label="Group by"
          value={by}
          onChange={onBy}
          options={[
            { value: "tests", label: "Quiz" },
            { value: "versions", label: "Version" },
            { value: "sections", label: "Section" },
            { value: "questions", label: "Question" },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState
          icon="chart"
          title="No summaries yet"
          text="Finished attempts appear here."
        />
      ) : (
        <div className="card stack lg">
          {rows.map((row) => {
            const share = percent(row.score, row.maxScore)

            return (
              <div key={row.id} className="stack" style={{ gap: 6 }}>
                <div className="row">
                  <strong className="break grow">{row.label}</strong>
                  <span className="meta num">
                    {plural(row.attemptCount, "attempt")}
                  </span>
                  <strong className="num">{share}%</strong>
                </div>
                <div
                  className={share < 50 ? "bar clay" : "bar"}
                  role="img"
                  aria-label={`${String(share)} percent of points earned`}
                >
                  <i style={{ width: `${String(share)}%` }} />
                </div>
                <span className="meta">
                  {row.correctCount} of {plural(row.answeredCount, "answer")}{" "}
                  correct
                </span>
              </div>
            )
          })}
          {rows.length >= LIMIT ? (
            <p className="hint">Showing the {LIMIT} with the most attempts.</p>
          ) : null}
        </div>
      )}
    </div>
  )
}

export const Route = createFileRoute("/_shell/results/summary")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => ({ testId: search.testId }),
  loader: ({ deps }) => loadSummary(deps),
  component: function SummaryRoute() {
    const data = Route.useLoaderData()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()

    return (
      <SummaryScreen
        data={data}
        by={search.by ?? "tests"}
        testId={search.testId}
        onBy={(by) => {
          void navigate({ search: (previous) => ({ ...previous, by }) })
        }}
        onQuiz={(testId) => {
          void navigate({ search: (previous) => ({ ...previous, testId }) })
        }}
      />
    )
  },
})
