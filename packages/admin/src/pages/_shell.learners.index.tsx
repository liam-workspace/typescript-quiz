import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { EmptyState } from "../components/EmptyState.js"
import { LearnerRow } from "../components/LearnerRow.js"
import { LoadMore } from "../components/LoadMore.js"
import { PageHead } from "../components/PageHead.js"
import { SearchField } from "../components/SearchField.js"
import { listAdminLearners } from "../lib/admin-api.js"
import type { AdminLearnerPage } from "../lib/api-types.js"
import { usePagedList } from "../lib/use-paged-list.js"

const PAGE = 20
const searchSchema = z.object({
  search: z.string().trim().min(1).max(200).optional().catch(undefined),
})

export type LearnersSearch = z.output<typeof searchSchema>

export function loadLearners({
  search,
}: LearnersSearch): Promise<AdminLearnerPage> {
  return listAdminLearners({ limit: PAGE, search })
}

export interface LearnersScreenProps {
  readonly initial: AdminLearnerPage
  readonly search: string
  readonly onSearch: (search: string) => void
  readonly readPage: (cursor: string) => Promise<AdminLearnerPage>
}

export function LearnersScreen({
  initial,
  search,
  onSearch,
  readPage,
}: LearnersScreenProps) {
  const list = usePagedList(initial, readPage)

  return (
    <div className="wrap stack lg">
      <PageHead
        title="Learners"
        sub="A learner appears after their first sign-in."
      />
      <div className="filters">
        <SearchField
          key={search}
          id="learner-search"
          label="Search name or email"
          value={search}
          onSearch={onSearch}
        />
      </div>
      {list.items.length === 0 ? (
        <EmptyState
          icon="users"
          title="No learners found"
          text={
            search === ""
              ? "Learners appear here after their first sign-in."
              : "Try another name or email."
          }
        />
      ) : (
        <div className="list">
          <div className="item listhead table" aria-hidden="true">
            <span className="ticon" />
            <span>Learner</span>
            <span className="cols">
              <span>Attempts</span>
              <span>Last attempt</span>
            </span>
          </div>
          {list.items.map((learner) => (
            <LearnerRow key={learner.id} learner={learner} />
          ))}
        </div>
      )}
      <LoadMore
        noun="learners"
        hasMore={list.hasMore}
        loading={list.loading}
        failed={list.failed}
        onLoadMore={list.loadMore}
      />
    </div>
  )
}

export const Route = createFileRoute("/_shell/learners/")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadLearners(deps),
  component: function LearnersRoute() {
    const initial = Route.useLoaderData()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()

    return (
      <LearnersScreen
        key={JSON.stringify(search)}
        initial={initial}
        search={search.search ?? ""}
        onSearch={(text) => {
          void navigate({ search: text === "" ? {} : { search: text } })
        }}
        readPage={(cursor) =>
          listAdminLearners({ limit: PAGE, search: search.search, cursor })
        }
      />
    )
  },
})
