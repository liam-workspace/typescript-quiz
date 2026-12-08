import type { DraftViolation } from "@pp/common"
import {
  Link,
  createFileRoute,
  useNavigate,
  useRouter,
} from "@tanstack/react-router"
import { useEffect, useRef, useState, type JSX } from "react"
import { EmptyState } from "../components/EmptyState.js"
import { Icon } from "../components/Icon.js"
import { PublishPanel } from "../components/PublishPanel.js"
import { QuizActionDialogs } from "../components/QuizActionDialogs.js"
import { QuizActions } from "../components/QuizActions.js"
import { SectionList } from "../components/SectionList.js"
import { Sheet } from "../components/Sheet.js"
import { VersionsList } from "../components/VersionsList.js"
import { getAdminTest } from "../lib/admin-api.js"
import type { AdminTestDetail } from "../lib/api-types.js"
import { plural } from "../lib/format.js"
import { orNotFound } from "../lib/load.js"
import { problemOf } from "../lib/problem.js"
import { publishQuiz, validateDraft } from "../lib/quiz-api.js"
import { showToast } from "../lib/toast.js"
import { actionQuizOf, useQuizActions } from "../lib/use-quiz-actions.js"
import { violationHref } from "./_shell.quizzes_.$testId.check.js"

type Tab = "content" | "versions"
type Publishing = {
  readonly state: "checking" | "ready" | "blocked" | "conflict"
  readonly violations: DraftViolation[]
} | null

const LEVELS: Record<string, string> = {
  "primary-step-1": "Step 1",
  "primary-step-2": "Step 2",
}

// The one tab strip of the quiz screens; "Who sees it" is its own page.
export function QuizTabs({
  testId,
  current,
}: {
  readonly testId: string
  readonly current: Tab | "access"
}): JSX.Element {
  return (
    <nav className="seg" aria-label="Quiz sections">
      <Link
        to="/quizzes/$testId"
        params={{ testId }}
        aria-current={current === "content" ? "page" : undefined}
      >
        Content
      </Link>
      <Link
        to="/quizzes/$testId"
        params={{ testId }}
        search={{ tab: "versions" }}
        aria-current={current === "versions" ? "page" : undefined}
      >
        Versions
      </Link>
      <Link
        to="/quizzes/$testId/access"
        params={{ testId }}
        aria-current={current === "access" ? "page" : undefined}
      >
        Who sees it
      </Link>
    </nav>
  )
}

export function QuizDetailScreen({
  quiz,
  tab,
}: {
  readonly quiz: AdminTestDetail
  readonly tab: Tab
}): JSX.Element {
  const navigate = useNavigate()
  const router = useRouter()
  const action = actionQuizOf(quiz)
  const actions = useQuizActions(action)
  const [problems, setProblems] = useState<DraftViolation[] | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [publishing, setPublishing] = useState<Publishing>(null)
  const moreButton = useRef<HTMLButtonElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  const draftVersionId = quiz.draftVersionId ?? null

  useEffect(() => {
    const stale = new AbortController()

    if (draftVersionId !== null) {
      void (async () => {
        try {
          const out = await validateDraft(draftVersionId)

          if (!stale.signal.aborted) {
            setProblems(out.violations)
          }
        } catch {
          // No notice is better than a wrong one; Check draft says why.
        }
      })()
    }

    return () => {
      stale.abort()
    }
  }, [draftVersionId, action.draftRevision])

  async function openPublish(): Promise<void> {
    if (draftVersionId === null) {
      return
    }

    setPublishing({ state: "checking", violations: [] })

    try {
      const out = await validateDraft(draftVersionId)

      if (out.revision !== action.draftRevision) {
        // The draft moved on since this page loaded: what was checked is not what is shown.
        setPublishing({ state: "conflict", violations: [] })
      } else {
        setPublishing({
          state: out.violations.length === 0 ? "ready" : "blocked",
          violations: out.violations,
        })
      }
    } catch {
      setPublishing(null)
      showToast("The draft could not be checked. Try again.", "alert")
    }
  }

  async function publish(): Promise<void> {
    if (action.draftRevision === null) {
      return
    }

    try {
      const out = await publishQuiz(quiz.id, action.draftRevision)

      setPublishing(null)
      showToast(`Version ${out.version} is live.`)
      await router.invalidate()
    } catch (error) {
      const problem = problemOf(error)

      if (problem?.type === "draft_changed") {
        setPublishing({ state: "conflict", violations: [] })
      } else if (problem?.violations?.length) {
        setPublishing({ state: "blocked", violations: problem.violations })
      } else {
        setPublishing(null)
        showToast(problem?.title ?? "Could not publish. Try again.", "alert")
      }
    }
  }

  const minutes = Math.round(quiz.durationSeconds / 60)
  const facts = [
    LEVELS[quiz.level ?? ""] ?? "No level",
    plural(quiz.questionCount ?? 0, "question"),
    ...(minutes > 0
      ? [`${minutes} ${minutes === 1 ? "minute" : "minutes"}`]
      : []),
  ].join(" · ")

  return (
    <div className="wrap stack lg">
      <div className="stack">
        <div className="pagehead">
          <div className="grow">
            <h1 className="title break" tabIndex={-1} data-title>
              {quiz.title}
            </h1>
            <p className="sub">{facts}</p>
          </div>
          <div className="actions">
            {action.hasDraft ? (
              <>
                <Link
                  className="btn"
                  to="/quizzes/$testId/edit"
                  params={{ testId: quiz.id }}
                >
                  <Icon name="pen" size="sm" />
                  Edit draft
                </Link>
                <button
                  className="btn sec"
                  type="button"
                  onClick={() => void openPublish()}
                >
                  Publish…
                </button>
              </>
            ) : null}
            {!action.hasDraft && action.published ? (
              <button
                className="btn"
                type="button"
                onClick={() => {
                  returnTo.current = null
                  actions.ask("revise")
                }}
              >
                <Icon name="pen" size="sm" />
                Revise
              </button>
            ) : null}
            <button
              ref={moreButton}
              className="btn ghost"
              aria-label="More actions"
              type="button"
              onClick={() => {
                setMenuOpen(true)
              }}
            >
              <Icon name="dots" />
              More
            </button>
          </div>
        </div>
        <div className="chips">
          {action.archived ? (
            <span className="chip">
              <Icon name="archive" size="sm" />
              Archived
            </span>
          ) : null}
          {!action.archived && action.published ? (
            <span className="chip good">
              Published v{action.publishedVersion}
            </span>
          ) : null}
          {!action.archived && !action.published ? (
            <span className="chip warn">Never published</span>
          ) : null}
          {action.hasDraft ? (
            <span className="chip clay">Draft v{action.draftVersion}</span>
          ) : null}
        </div>
      </div>

      {actions.draftExists ? (
        <p className="notice" role="status">
          <Icon name="alert" />
          <span className="grow">This quiz already has a draft.</span>
          <Link
            className="btn sec"
            to="/quizzes/$testId/edit"
            params={{ testId: quiz.id }}
          >
            Open the draft
          </Link>
        </p>
      ) : null}

      <QuizTabs testId={quiz.id} current={tab} />

      {tab === "versions" ? (
        <VersionsList
          versions={quiz.versions ?? []}
          currentVersionId={quiz.currentVersionId}
        />
      ) : (
        <>
          {problems !== null && problems.length > 0 ? (
            <div className="notice">
              <Icon name="alert" />
              <span className="grow">
                The draft has {plural(problems.length, "problem")}. Fix{" "}
                {problems.length === 1 ? "it" : "them"} before publishing.
              </span>
              <Link
                className="btn sec"
                to="/quizzes/$testId/check"
                params={{ testId: quiz.id }}
              >
                Show
              </Link>
            </div>
          ) : null}
          {action.hasDraft && action.published ? (
            <p className="meta">
              Showing draft v{action.draftVersion}. Learners still see v
              {action.publishedVersion}.
            </p>
          ) : null}
          <SectionList sections={quiz.sections} />
        </>
      )}

      <Sheet open={menuOpen} onOpenChange={setMenuOpen} title={quiz.title}>
        <QuizActions
          quiz={action}
          onAsk={(pending) => {
            setMenuOpen(false)
            returnTo.current = moreButton.current
            actions.ask(pending)
          }}
          onExport={() => {
            setMenuOpen(false)
            void navigate({
              to: "/quizzes/$testId/export",
              params: { testId: quiz.id },
            })
          }}
        />
      </Sheet>
      <Sheet
        open={publishing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPublishing(null)
          }
        }}
        title={`Publish version ${action.draftVersion ?? ""}`}
      >
        {publishing ? (
          <PublishPanel
            test={{
              title: quiz.title,
              draftVersion: action.draftVersion,
              draftRevision: action.draftRevision,
              questionCount: quiz.questionCount,
              durationSeconds: quiz.durationSeconds,
            }}
            violations={publishing.violations}
            state={publishing.state}
            onPublish={() => void publish()}
            onCancel={() => {
              setPublishing(null)
            }}
            onReload={() => {
              setPublishing(null)
              void router.invalidate()
            }}
            hrefFor={(v) => violationHref(quiz.id, v)}
          />
        ) : null}
      </Sheet>
      <QuizActionDialogs
        quiz={action}
        pending={actions.pending}
        busy={actions.busy}
        onConfirm={() => void actions.confirm()}
        onCancel={() => {
          actions.cancel()
        }}
        returnFocusTo={returnTo}
      />
    </div>
  )
}

function QuizNotFound(): JSX.Element {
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

export const Route = createFileRoute("/_shell/quizzes/$testId")({
  validateSearch: (search: Record<string, unknown>): { tab?: "versions" } =>
    search.tab === "versions" ? { tab: "versions" } : {},
  loader: ({ params }) => orNotFound(getAdminTest(params.testId)),
  component: function QuizDetailRoute() {
    const quiz = Route.useLoaderData()
    const { tab } = Route.useSearch()

    return quiz ? (
      <QuizDetailScreen
        key={`${quiz.id}:${quiz.versionId}:${String(quiz.revision ?? "")}:${String(quiz.archived ?? false)}`}
        quiz={quiz}
        tab={tab ?? "content"}
      />
    ) : (
      <QuizNotFound />
    )
  },
})
