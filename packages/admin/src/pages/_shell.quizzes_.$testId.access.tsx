import { Link, createFileRoute } from "@tanstack/react-router"
import { useState, type JSX } from "react"
import { AssignPicker } from "../components/AssignPicker.js"
import { AssignmentRow } from "../components/AssignmentRow.js"
import { Chip } from "../components/Chip.js"
import { ConfirmDialog } from "../components/ConfirmDialog.js"
import { EmptyState } from "../components/EmptyState.js"
import { ErrorState } from "../components/ErrorState.js"
import { LoadMore } from "../components/LoadMore.js"
import { PageHead } from "../components/PageHead.js"
import { SearchField } from "../components/SearchField.js"
import { Sheet } from "../components/Sheet.js"
import { levelLabel } from "../lib/assignment-state.js"
import { localToday } from "../lib/day.js"
import { plural } from "../lib/format.js"
import {
  learnersApi,
  type AdminTestAccess,
  type AdminTestVisibility,
  type LearnersApi,
} from "../lib/learners-api.js"
import { useOnline } from "../lib/network.js"
import { problemOf } from "../lib/problem.js"
import { showToast } from "../lib/toast.js"
import { usePagedList } from "../lib/use-paged-list.js"
import { useResource } from "../lib/use-resource.js"
import type { AdminLearnerPage, AdminLearnerSummary } from "../lib/api-types.js"
import { QuizTabs } from "./_shell.quizzes.$testId.js"

const OFFLINE = "You're offline. Nothing was changed."

function reasonOf(error: unknown): string {
  return problemOf(error)?.title ?? "Something went wrong. Nothing was changed."
}

const CHOICES: ReadonlyArray<readonly [AdminTestVisibility, string, string]> = [
  ["everyone", "Everyone", "All learners with access see it in their library."],
  ["assigned", "Only assigned learners", "Hidden from everyone else."],
]

export interface QuizAccessScreenProps {
  readonly testId: string
  readonly api?: LearnersApi
  // The browser's own state unless a test says otherwise.
  readonly online?: boolean
}

export function QuizAccessScreen({
  testId,
  api = learnersApi,
  online,
}: QuizAccessScreenProps): JSX.Element {
  const browserOnline = useOnline()
  const isOnline = online ?? browserOnline
  const title = useResource(() => api.quizTitle(testId), testId)
  const { state, data, reload, replace } = useResource(
    () => api.access(testId),
    testId,
  )
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState("")
  const [removing, setRemoving] = useState<{
    readonly learnerId: string
    readonly name: string
    readonly open: boolean
  } | null>(null)
  const [assigning, setAssigning] = useState(false)

  if (state === "loading" || title.state === "loading") {
    return (
      <div className="wrap stack lg" aria-busy="true" aria-label="Loading quiz">
        <div className="skel" />
        <div className="skel" />
      </div>
    )
  }

  if (state === "missing" || title.state === "missing") {
    return (
      <div className="wrap stack lg">
        <EmptyState
          icon="search"
          title="That quiz isn't here"
          text="It may have been deleted."
          action={
            <Link className="btn" to="/quizzes">
              All quizzes
            </Link>
          }
        />
      </div>
    )
  }

  if (state === "error" || data === null || title.data === null) {
    return (
      <div className="wrap stack lg">
        <ErrorState
          noun="this quiz"
          offline={!isOnline}
          onRetry={() => {
            reload()
            title.reload()
          }}
        />
      </div>
    )
  }

  const access: AdminTestAccess = data
  const assigned = access.visibility === "assigned"
  const taken = new Set(access.assignments.map((a) => a.learnerId))

  // One write at a time, never offline. A failed write (a 409 included)
  // re-reads the page, so it shows only what the server holds.
  async function write(
    action: () => Promise<unknown>,
    done: string,
    next?: (current: AdminTestAccess) => AdminTestAccess,
  ): Promise<boolean> {
    if (!isOnline) {
      showToast(OFFLINE, "wifioff")

      return false
    }

    setBusy(true)
    setProblem("")

    try {
      await action()

      if (next) {
        replace(next(access))
      } else {
        reload()
      }

      showToast(done)

      return true
    } catch (error) {
      setProblem(reasonOf(error))
      reload()

      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="wrap stack lg">
      <PageHead
        title={title.data}
        actions={
          <Link className="btn sec" to="/results" search={{ testId }}>
            See results
          </Link>
        }
      />
      <QuizTabs testId={testId} current="access" />
      {problem === "" ? null : (
        <p className="notice bad" role="alert">
          {problem}
        </p>
      )}
      <fieldset className="card stack" disabled={busy}>
        <legend className="sr">Who sees this quiz</legend>
        <h2 className="h2">Who sees this quiz</h2>
        {CHOICES.map(([value, label, text]) => (
          <label className="pickrow" key={value}>
            <input
              type="radio"
              name="vis"
              value={value}
              checked={access.visibility === value}
              onChange={() => {
                void write(
                  () => api.setVisibility(testId, value),
                  value === "everyone"
                    ? "Everyone can see it now."
                    : "Only assigned learners can see it.",
                  (current) => ({ ...current, visibility: value }),
                )
              }}
            />
            <span>
              <strong>{label}</strong>
              <br />
              <span className="meta">{text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="row">
        <h2 className="h2 grow">
          {assigned ? "Assigned learners" : "Due dates"}
        </h2>
        <button
          type="button"
          className="btn sec"
          onClick={() => {
            setAssigning(true)
          }}
        >
          Assign
        </button>
      </div>
      {access.assignments.length === 0 ? (
        <EmptyState
          icon="users"
          title="Nobody is assigned"
          text={
            assigned
              ? "No learner can see this quiz yet."
              : "Assign a learner to give them a due date."
          }
        />
      ) : (
        <div className="list">
          {access.assignments.map((a) => (
            <AssignmentRow
              key={a.id}
              name={
                <Link
                  to="/learners/$learnerId"
                  params={{ learnerId: a.learnerId }}
                >
                  {a.learnerName}
                </Link>
              }
              state={a.state}
              chips={a.learnerDisabled ? <Chip tone="warn">Paused</Chip> : null}
              dueDate={a.dueDate}
              dueInputId={`due-${a.learnerId}`}
              dueMin={localToday()}
              disabled={busy}
              removeLabel={`Unassign ${a.learnerName}`}
              onRemove={() => {
                setRemoving({
                  learnerId: a.learnerId,
                  name: a.learnerName,
                  open: true,
                })
              }}
              onDueChange={(value) => {
                void write(
                  () => api.assign(testId, a.learnerId, value),
                  "Due date saved.",
                )
              }}
            />
          ))}
        </div>
      )}
      <p className="hint">
        A due date is shown to the learner. It never blocks them.
      </p>
      <ConfirmDialog
        open={removing?.open === true}
        onOpenChange={(open) => {
          if (!open) {
            setRemoving(null)
          }
        }}
        busy={busy}
        danger
        title={`Unassign ${removing?.name ?? ""}?`}
        text={
          assigned
            ? "The quiz leaves their library. An attempt in progress can still finish, and past results stay."
            : "The due date is removed."
        }
        confirmLabel="Unassign"
        onConfirm={() => {
          const target = removing

          if (target) {
            void write(
              () => api.unassign(testId, target.learnerId),
              "Unassigned.",
            ).then(() => {
              setRemoving(null)
            })
          }
        }}
      />
      {assigning ? (
        <AssignLearners
          api={api}
          taken={taken}
          busy={busy}
          onClose={() => {
            setAssigning(false)
          }}
          failure={problem}
          onAssign={async (learners, due) => {
            const ok = await write(
              // One at a time, so a failure stops the rest.
              () =>
                learners.reduce(
                  (chain, learner) =>
                    chain.then(() => api.assign(testId, learner.id, due)),
                  Promise.resolve<unknown>(undefined),
                ),
              `Assigned ${plural(learners.length, "learner")}.`,
            )

            if (ok) {
              setAssigning(false)
            }

            return ok
          }}
        />
      ) : null}
    </div>
  )
}

interface AssignLearnersProps {
  readonly api: LearnersApi
  readonly taken: ReadonlySet<string>
  readonly busy: boolean
  // What the last write said when it failed; the sheet stays open to show it.
  readonly failure: string
  readonly onClose: () => void
  readonly onAssign: (
    learners: AdminLearnerSummary[],
    due: string | null,
  ) => Promise<boolean>
}

// Mounted only while open, so every opening starts with nothing picked.
function AssignLearners({
  api,
  taken,
  busy,
  failure,
  onClose,
  onAssign,
}: AssignLearnersProps): JSX.Element {
  const [search, setSearch] = useState("")
  // A slow answer to an earlier search is dropped by useResource.
  const first = useResource(() => api.list({ search, cursor: null }), search)
  // Kept across searches, so a pick made under one search still counts.
  const [picked, setPicked] = useState<
    ReadonlyMap<string, AdminLearnerSummary>
  >(new Map())
  const [due, setDue] = useState("")
  const [error, setError] = useState("")

  return (
    <Sheet
      open
      onOpenChange={(next) => {
        if (!next) {
          onClose()
        }
      }}
      title="Assign learners"
    >
      <SearchField
        key={search}
        id="assign-search"
        label="Search name or email"
        value={search}
        onSearch={setSearch}
      />
      {first.state === "loading" ? <p aria-busy="true">Loading…</p> : null}
      {first.state === "error" || first.state === "missing" ? (
        <ErrorState
          noun="the learners"
          offline={false}
          onRetry={first.reload}
        />
      ) : null}
      {first.state === "ready" && first.data ? (
        <Choices
          key={search}
          api={api}
          search={search}
          first={first.data}
          taken={taken}
          busy={busy}
          picked={picked}
          due={due}
          error={error || failure}
          onToggle={(learner) => {
            setPicked((current) => {
              const next = new Map(current)

              if (!next.delete(learner.id)) {
                next.set(learner.id, learner)
              }

              return next
            })
          }}
          onDue={setDue}
          onCancel={onClose}
          onSubmit={() => {
            if (picked.size === 0) {
              setError("Choose at least one.")

              return
            }

            setError("")
            void onAssign([...picked.values()], due === "" ? null : due)
          }}
        />
      ) : null}
    </Sheet>
  )
}

interface ChoicesProps {
  readonly api: LearnersApi
  readonly search: string
  readonly first: AdminLearnerPage
  readonly taken: ReadonlySet<string>
  readonly busy: boolean
  readonly picked: ReadonlyMap<string, AdminLearnerSummary>
  readonly due: string
  readonly error: string
  readonly onToggle: (learner: AdminLearnerSummary) => void
  readonly onDue: (value: string) => void
  readonly onSubmit: () => void
  readonly onCancel: () => void
}

// Remounted (by `key`) for every search, so each starts from its own first page.
function Choices({
  api,
  search,
  first,
  taken,
  busy,
  picked,
  due,
  error,
  onToggle,
  onDue,
  onSubmit,
  onCancel,
}: ChoicesProps): JSX.Element {
  const list = usePagedList(first, (cursor) => api.list({ search, cursor }))
  const rows = list.items.filter((l) => !taken.has(l.id))
  const more = (
    <LoadMore
      noun="learners"
      hasMore={list.hasMore}
      loading={list.loading}
      failed={list.failed}
      onLoadMore={list.loadMore}
    />
  )

  if (rows.length === 0) {
    // "Everyone is assigned" is only true once there is nothing left to read.
    return (
      <>
        {list.hasMore ? null : (
          <p>
            {search.trim() === ""
              ? "Every learner is already assigned."
              : "No unassigned learner matches."}
          </p>
        )}
        {more}
      </>
    )
  }

  return (
    <>
      <AssignPicker
        legend="Choose learners"
        rows={rows.map((l) => ({
          id: l.id,
          title: l.displayName,
          sub: `${levelLabel(l.level)}${l.disabled ? " · paused" : ""}`,
        }))}
        picked={new Set(picked.keys())}
        due={due}
        min={localToday()}
        error={error}
        busy={busy}
        submitLabel="Assign"
        onToggle={(id) => {
          const learner = rows.find((l) => l.id === id)

          if (learner) {
            onToggle(learner)
          }
        }}
        onDue={onDue}
        onCancel={onCancel}
        onSubmit={onSubmit}
      />
      {more}
    </>
  )
}

export const Route = createFileRoute("/_shell/quizzes_/$testId/access")({
  component: function QuizAccessRoute() {
    const { testId } = Route.useParams()

    return <QuizAccessScreen testId={testId} />
  },
})
