import { Link, createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { EmptyState } from "../components/EmptyState.js"
import { Icon } from "../components/Icon.js"
import { LoadMore } from "../components/LoadMore.js"
import { PageHead } from "../components/PageHead.js"
import { QuizRow } from "../components/QuizRow.js"
import { SearchField } from "../components/SearchField.js"
import { SegmentedFilter } from "../components/SegmentedFilter.js"
import { listAdminTests } from "../lib/admin-api.js"
import type { AdminTestPage } from "../lib/api-types.js"
import { usePagedList } from "../lib/use-paged-list.js"

const PAGE = 20
const searchSchema = z.object({
  status: z.enum(["draft", "published"]).optional().catch(undefined),
  search: z.string().trim().min(1).max(200).optional().catch(undefined),
})

export type QuizzesSearch = z.output<typeof searchSchema>

export type QuizStatusFilter = "all" | "draft" | "published"

export function loadQuizzes({
  status,
  search,
}: QuizzesSearch): Promise<AdminTestPage> {
  return listAdminTests({ limit: PAGE, status, search })
}

export interface QuizzesScreenProps {
  readonly initial: AdminTestPage
  readonly status: QuizStatusFilter
  readonly search: string
  readonly onStatus: (status: QuizStatusFilter) => void
  readonly onSearch: (search: string) => void
  readonly readPage: (cursor: string) => Promise<AdminTestPage>
}

function NoQuizzes({ filtered }: { readonly filtered: boolean }) {
  return filtered ? (
    <EmptyState
      icon="search"
      title="No quizzes match"
      text="Change the filter or search for another title."
    />
  ) : (
    <EmptyState
      icon="book"
      title="No quizzes yet"
      text="Create one, import a file, or ask Claude to write the first draft."
    />
  )
}

export function QuizzesScreen({
  initial,
  status,
  search,
  onStatus,
  onSearch,
  readPage,
}: QuizzesScreenProps) {
  const list = usePagedList(initial, readPage)
  const filtered = status !== "all" || search !== ""

  return (
    <div className="wrap stack lg">
      <PageHead
        title="Quizzes"
        sub="Published versions never change. Edit them through a draft."
        actions={
          <>
            <Link className="btn" to="/quizzes/new">
              <Icon name="plus" size="sm" />
              New quiz
            </Link>
            <Link className="btn sec" to="/quizzes/import">
              <Icon name="upload" size="sm" />
              Import
            </Link>
          </>
        }
      />
      <div className="filters">
        <SearchField
          key={search}
          id="quiz-search"
          label="Search quizzes"
          value={search}
          onSearch={onSearch}
        />
        <SegmentedFilter
          label="Filter quizzes"
          value={status}
          onChange={onStatus}
          options={[
            { value: "all", label: "All" },
            { value: "draft", label: "Drafts" },
            { value: "published", label: "Published" },
          ]}
        />
      </div>
      {list.items.length === 0 ? (
        <NoQuizzes filtered={filtered} />
      ) : (
        <div className="list">
          <div className="item listhead table" aria-hidden="true">
            <span className="ticon" />
            <span>Quiz</span>
            <span className="cols">
              <span>Status</span>
              <span>Updated</span>
            </span>
          </div>
          {list.items.map((quiz) => (
            <QuizRow key={quiz.id} quiz={quiz} />
          ))}
        </div>
      )}
      <LoadMore
        noun="quizzes"
        hasMore={list.hasMore}
        loading={list.loading}
        failed={list.failed}
        onLoadMore={list.loadMore}
      />
    </div>
  )
}

export const Route = createFileRoute("/_shell/quizzes/")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadQuizzes(deps),
  component: function QuizzesRoute() {
    const initial = Route.useLoaderData()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()

    return (
      <QuizzesScreen
        key={JSON.stringify(search)}
        initial={initial}
        status={search.status ?? "all"}
        search={search.search ?? ""}
        onStatus={(status) => {
          void navigate({
            search: (previous) => ({
              ...previous,
              status: status === "all" ? undefined : status,
            }),
          })
        }}
        onSearch={(text) => {
          void navigate({
            search: (previous) => ({
              ...previous,
              search: text === "" ? undefined : text,
            }),
          })
        }}
        readPage={(cursor) =>
          listAdminTests({
            limit: PAGE,
            status: search.status,
            search: search.search,
            cursor,
          })
        }
      />
    )
  },
})
