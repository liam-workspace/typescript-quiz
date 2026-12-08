import { Link, createFileRoute } from "@tanstack/react-router"
import { useState, type JSX } from "react"
import { AssignPicker } from "../components/AssignPicker.js"
import { AssignmentRow } from "../components/AssignmentRow.js"
import { AttemptRow } from "../components/AttemptRow.js"
import { ConfirmDialog } from "../components/ConfirmDialog.js"
import { EmptyState } from "../components/EmptyState.js"
import { ErrorState } from "../components/ErrorState.js"
import { LearnerStatusChip } from "../components/LearnerStatusChip.js"
import { PageHead } from "../components/PageHead.js"
import { Sheet } from "../components/Sheet.js"
import { LEVELS, levelLabel } from "../lib/assignment-state.js"
import { authConsoleUrl } from "../lib/auth-console.js"
import { localToday } from "../lib/day.js"
import { plural } from "../lib/format.js"
import {
  learnersApi,
  type AdminLearnerDetail,
  type AdminLearnerLevel,
  type AdminLearnerPatch,
  type LearnersApi,
} from "../lib/learners-api.js"
import { useOnline } from "../lib/network.js"
import { problemOf } from "../lib/problem.js"
import { showToast } from "../lib/toast.js"
import { useResource } from "../lib/use-resource.js"
import type { AdminTestSummary } from "../lib/api-types.js"

const OFFLINE = "You're offline. Nothing was changed."

// What the API said, or a plain sentence: never a stack or a token.
function reasonOf(error: unknown): string {
  return problemOf(error)?.title ?? "Something went wrong. Nothing was changed."
}

type Confirming =
  | { readonly kind: "pause" }
  | {
      readonly kind: "unassign"
      readonly testId: string
      readonly title: string
    }

export interface LearnerScreenProps {
  readonly learnerId: string
  readonly api?: LearnersApi
  // The browser's own state unless a test says otherwise.
  readonly online?: boolean
}

export function LearnerScreen({
  learnerId,
  api = learnersApi,
  online,
}: LearnerScreenProps): JSX.Element {
  const browserOnline = useOnline()
  const isOnline = online ?? browserOnline
  const { state, data, reload, replace } = useResource(
    () => api.get(learnerId),
    learnerId,
  )
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState("")
  const [confirm, setConfirm] = useState<Confirming | null>(null)
  const [assigning, setAssigning] = useState(false)

  if (state === "loading") {
    return (
      <div
        className="wrap stack lg"
        aria-busy="true"
        aria-label="Loading learner"
      >
        <div className="skel" />
        <div className="skel" />
      </div>
    )
  }

  if (state === "missing") {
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

  if (state === "error" || data === null) {
    return (
      <div className="wrap stack lg">
        <ErrorState noun="this learner" offline={!isOnline} onRetry={reload} />
      </div>
    )
  }

  const learner: AdminLearnerDetail = data

  // One write at a time, never offline. A failed write (a 409 included)
  // re-reads the page, so it shows only what the server holds.
  async function write(
    action: () => Promise<AdminLearnerDetail | undefined>,
    done: string,
  ): Promise<boolean> {
    if (!isOnline) {
      showToast(OFFLINE, "wifioff")

      return false
    }

    setBusy(true)
    setProblem("")

    try {
      const next = await action()

      if (next) {
        replace(next)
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

  function pauseOrResume(): void {
    if (!isOnline) {
      showToast(OFFLINE, "wifioff")
    } else if (learner.disabled) {
      void write(
        () => api.update(learner.id, { disabled: false }),
        `${learner.displayName} can practise again.`,
      )
    } else {
      setConfirm({ kind: "pause" })
    }
  }

  function confirmed(): void {
    const target = confirm

    if (target === null) {
      return
    }

    // The dialog closes either way: a refusal is shown on the page, not behind it.
    const run =
      target.kind === "pause"
        ? write(
            () => api.update(learner.id, { disabled: true }),
            "Access paused.",
          )
        : write(
            () => api.unassign(target.testId, learner.id).then(() => undefined),
            "Unassigned.",
          )

    void run.then(() => {
      setConfirm(null)
    })
  }

  const consoleUrl = authConsoleUrl("/admin/users")

  return (
    <div className="wrap stack lg">
      <PageHead
        title={learner.displayName}
        sub={<span className="break">{learner.email}</span>}
      />
      <div className="chips">
        <LearnerStatusChip disabled={learner.disabled} />
        <span className="chip">{levelLabel(learner.level)}</span>
      </div>
      {problem === "" ? null : (
        <p className="notice bad" role="alert">
          {problem}
        </p>
      )}
      <div className="columns">
        <div className="stack lg">
          <section className="stack">
            <div className="row">
              <h2 className="h2 grow">Assigned quizzes</h2>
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
            {learner.assignments.length === 0 ? (
              <EmptyState
                icon="clock"
                title="Nothing assigned"
                text="They still see quizzes that are open to everyone."
              />
            ) : (
              <div className="list">
                {learner.assignments.map((a) => (
                  <AssignmentRow
                    key={a.testId}
                    name={
                      <Link
                        to="/quizzes/$testId/access"
                        params={{ testId: a.testId }}
                      >
                        {a.testTitle}
                      </Link>
                    }
                    state={a.state}
                    dueDate={a.dueDate}
                    dueInputId={`due-${a.testId}`}
                    dueMin={localToday()}
                    disabled={busy}
                    removeLabel={`Unassign ${a.testTitle}`}
                    onRemove={() => {
                      setConfirm({
                        kind: "unassign",
                        testId: a.testId,
                        title: a.testTitle,
                      })
                    }}
                    onDueChange={(value) => {
                      void write(
                        () =>
                          api
                            .assign(a.testId, learner.id, value)
                            .then(() => undefined),
                        "Due date saved.",
                      )
                    }}
                  />
                ))}
              </div>
            )}
          </section>
          <section className="stack">
            <div className="row">
              <h2 className="h2 grow">Attempts</h2>
              <Link
                className="btn sec"
                to="/results"
                search={{ learnerId: learner.id }}
              >
                See all results
              </Link>
            </div>
            <p className="meta">
              {plural(learner.attemptCount, "finished attempt")}
            </p>
            {learner.attempts.length === 0 ? (
              <EmptyState icon="clock" title="No attempts yet" />
            ) : (
              <div className="list">
                {learner.attempts.map((attempt) => (
                  <AttemptRow key={attempt.attemptId} attempt={attempt} />
                ))}
              </div>
            )}
          </section>
        </div>
        <div className="stack lg">
          <ProfileCard
            key={`${learner.displayName}|${learner.level ?? ""}`}
            learner={learner}
            busy={busy}
            onSave={(patch) => {
              void write(() => api.update(learner.id, patch), "Profile saved.")
            }}
          />
          <div className="card stack">
            <h2 className="h2">Access</h2>
            <p>
              {learner.disabled
                ? "Paused. They cannot open or start anything. Work saved on their device is kept and sent after you resume."
                : "Active. They can sign in and practise."}
            </p>
            <button
              type="button"
              className={learner.disabled ? "btn" : "btn danger sec"}
              disabled={busy || (learner.isSelf && !learner.disabled)}
              aria-describedby={
                learner.isSelf && !learner.disabled ? "self-why" : undefined
              }
              onClick={pauseOrResume}
            >
              {learner.disabled ? "Resume access" : "Pause access"}
            </button>
            {learner.isSelf && !learner.disabled ? (
              <p className="hint" id="self-why">
                You cannot pause your own profile.
              </p>
            ) : null}
            <p className="hint">
              Roles are managed in the{" "}
              <a href={consoleUrl} target="_blank" rel="noreferrer">
                sign-in console
              </a>
              . A role change can take up to 8 hours.
            </p>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConfirm(null)
          }
        }}
        busy={busy}
        danger
        title={
          confirm?.kind === "unassign"
            ? `Unassign ${confirm.title}?`
            : `Pause ${learner.displayName}?`
        }
        text={
          confirm?.kind === "unassign"
            ? "The quiz leaves their library if it is for assigned learners only. An attempt in progress can still finish, and past results stay."
            : "They are stopped at their next action. Nothing is deleted."
        }
        confirmLabel={
          confirm?.kind === "unassign" ? "Unassign" : "Pause access"
        }
        onConfirm={confirmed}
      />
      {assigning ? (
        <AssignQuizzes
          api={api}
          assigned={new Set(learner.assignments.map((a) => a.testId))}
          busy={busy}
          failure={problem}
          onClose={() => {
            setAssigning(false)
          }}
          onAssign={async (quizzes, due) => {
            const ok = await write(
              // One at a time, so a failure stops the rest.
              () =>
                quizzes
                  .reduce(
                    (chain, quiz) =>
                      chain.then(() => api.assign(quiz.id, learner.id, due)),
                    Promise.resolve<unknown>(undefined),
                  )
                  .then(() => undefined),
              `Assigned ${plural(quizzes.length, "quiz", "quizzes")}.`,
            )

            if (ok) {
              setAssigning(false)
            }
          }}
        />
      ) : null}
    </div>
  )
}

interface ProfileCardProps {
  readonly learner: AdminLearnerDetail
  readonly busy: boolean
  readonly onSave: (patch: AdminLearnerPatch) => void
}

// Sends only the fields a profile edit may change, never `disabled`.
function ProfileCard({ learner, busy, onSave }: ProfileCardProps): JSX.Element {
  const [name, setName] = useState(learner.displayName)
  const [level, setLevel] = useState<AdminLearnerLevel | "">(
    learner.level ?? "",
  )
  const [error, setError] = useState("")

  function submit(): void {
    if (name.trim() === "") {
      setError("Enter a name.")

      return
    }

    setError("")
    onSave({
      displayName: name.trim(),
      level: level === "" ? null : level,
    })
  }

  return (
    <form
      className="card stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <h2 className="h2">Profile</h2>
      <div className="field">
        <label htmlFor="p-name">Name</label>
        <input
          className="input"
          id="p-name"
          name="name"
          maxLength={200}
          value={name}
          aria-invalid={error === "" ? undefined : "true"}
          aria-describedby="p-err"
          onChange={(event) => {
            setName(event.target.value)
          }}
        />
        <p className="err" id="p-err" role="alert">
          {error}
        </p>
      </div>
      <div className="field">
        <label htmlFor="p-level">Level</label>
        <select
          className="input"
          id="p-level"
          value={level}
          onChange={(event) => {
            setLevel(event.target.value as AdminLearnerLevel | "")
          }}
        >
          <option value="">No level</option>
          {LEVELS.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>
      </div>
      <div className="actions">
        <button className="btn" type="submit" disabled={busy}>
          Save profile
        </button>
      </div>
    </form>
  )
}

interface AssignQuizzesProps {
  readonly api: LearnersApi
  readonly assigned: ReadonlySet<string>
  readonly busy: boolean
  // What the last write said when it failed; the sheet stays open to show it.
  readonly failure: string
  readonly onClose: () => void
  readonly onAssign: (
    quizzes: AdminTestSummary[],
    due: string | null,
  ) => Promise<void>
}

// Mounted only while open, so every opening starts with nothing picked.
function AssignQuizzes({
  api,
  assigned,
  busy,
  failure,
  onClose,
  onAssign,
}: AssignQuizzesProps): JSX.Element {
  const { state, data, reload } = useResource(
    () => api.publishedQuizzes(),
    "published",
  )
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [due, setDue] = useState("")
  const [error, setError] = useState("")
  const rows = (data ?? []).filter((q) => !assigned.has(q.id))

  return (
    <Sheet
      open
      onOpenChange={(next) => {
        if (!next) {
          onClose()
        }
      }}
      title="Assign quizzes"
    >
      {state === "loading" ? <p aria-busy="true">Loading…</p> : null}
      {state === "error" || state === "missing" ? (
        <ErrorState noun="the quizzes" offline={false} onRetry={reload} />
      ) : null}
      {state === "ready" && rows.length === 0 ? (
        <p>All published quizzes are already assigned.</p>
      ) : null}
      {state === "ready" && rows.length > 0 ? (
        <AssignPicker
          legend="Choose quizzes"
          rows={rows.map((q) => ({
            id: q.id,
            title: q.title,
            sub: "Published",
          }))}
          picked={picked}
          due={due}
          min={localToday()}
          error={error || failure}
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
              rows.filter((q) => picked.has(q.id)),
              due === "" ? null : due,
            )
          }}
        />
      ) : null}
    </Sheet>
  )
}

export const Route = createFileRoute("/_shell/learners/$learnerId")({
  component: function LearnerRoute() {
    const { learnerId } = Route.useParams()

    return <LearnerScreen learnerId={learnerId} />
  },
})
