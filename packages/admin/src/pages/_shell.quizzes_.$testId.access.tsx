import { Link, createFileRoute } from "@tanstack/react-router"
import { useState, type JSX } from "react"
import { AssignPicker } from "../components/AssignPicker.js"
import { AssignmentRow } from "../components/AssignmentRow.js"
import { Chip } from "../components/Chip.js"
import { ConfirmDialog } from "../components/ConfirmDialog.js"
import { EmptyState } from "../components/EmptyState.js"
import { ErrorState } from "../components/ErrorState.js"
import { PageHead } from "../components/PageHead.js"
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
import { useResource } from "../lib/use-resource.js"
import type { AdminLearnerSummary } from "../lib/api-types.js"
import { QuizTabs } from "./_shell.quizzes.$testId.js"

const OFFLINE = "You're offline. Nothing was changed."

function reasonOf(error: unknown): string {
  return (
    problemOf(error)?.title ?? "Something went wrong. Nothing was changed."
  )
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
      <div
        className="wrap stack lg"
        aria-busy="true"
        aria-label="Loading quiz"
      >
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
                <Link to="/learners/$learnerId" params={{ learnerId: a.learnerId }}>
                  {a.learnerName}
                </Link>
              }
              state={a.state}
              chips={a.learnerDisabled ? <Chip tone="warn">Paused</Chip> : null}
              dueDate={a.dueDate}
              dueInputId={`due-${a.learnerId}`}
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
          onAssign={async (learners, due) => {
            await write(
              // One at a time, so a failure stops the rest.
              () =>
                learners.reduce(
                  (chain, learner) =>
                    chain.then(() => api.assign(testId, learner.id, due)),
                  Promise.resolve<unknown>(undefined),
                ),
              `Assigned ${plural(learners.length, "learner")}.`,
            )
            setAssigning(false)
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
  readonly onClose: () => void
  readonly onAssign: (
    learners: AdminLearnerSummary[],
    due: string | null,
  ) => Promise<void>
}

// Mounted only while open, so every opening starts with nothing picked.
function AssignLearners({
  api,
  taken,
  busy,
  onClose,
  onAssign,
}: AssignLearnersProps): JSX.Element {
  const { state, data, reload } = useResource(
    () => api.list({ search: "", cursor: null }).then((page) => page.items),
    "assign",
  )
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [due, setDue] = useState("")
  const [error, setError] = useState("")
  const rows = (data ?? []).filter((l) => !taken.has(l.id))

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
      {state === "loading" ? <p aria-busy="true">Loading…</p> : null}
      {state === "error" || state === "missing" ? (
        <ErrorState noun="the learners" offline={false} onRetry={reload} />
      ) : null}
      {state === "ready" && rows.length === 0 ? (
        <p>Every learner is already assigned.</p>
      ) : null}
      {state === "ready" && rows.length > 0 ? (
        <AssignPicker
          legend="Choose learners"
          rows={rows.map((l) => ({
            id: l.id,
            title: l.displayName,
            sub: `${levelLabel(l.level)}${l.disabled ? " · paused" : ""}`,
          }))}
          picked={picked}
          due={due}
          min={localToday()}
          error={error}
          busy={busy}
          submitLabel="Assign"
          onToggle={(id) => {
            setPicked((current) => {
              const next = new Set(current)

              if (!next.delete(id)) {
                next.add(id)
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
            void onAssign(
              rows.filter((l) => picked.has(l.id)),
              due === "" ? null : due,
            )
          }}
        />
      ) : null}
    </Sheet>
  )
}

export const Route = createFileRoute("/_shell/quizzes_/$testId/access")({
  component: function QuizAccessRoute() {
    const { testId } = Route.useParams()

    return <QuizAccessScreen testId={testId} />
  },
})
