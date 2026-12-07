import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { AdminQuestionEditor } from "../components/AdminQuestionEditor.js"
import { EmptyState } from "../components/EmptyState.js"
import { Icon } from "../components/Icon.js"
import { QuizActionDialogs } from "../components/QuizActionDialogs.js"
import { QuizActions } from "../components/QuizActions.js"
import { QuizHeader } from "../components/QuizHeader.js"
import { SectionList } from "../components/SectionList.js"
import { Sheet } from "../components/Sheet.js"
import {
  getAdminTest,
  listAllAdminQuestions,
  patchDraftQuestion,
} from "../lib/admin-api.js"
import type { AdminQuestion, AdminTestDetail } from "../lib/api-types.js"
import { orNotFound } from "../lib/load.js"
import { actionQuizOf, useQuizActions } from "../lib/use-quiz-actions.js"

interface AdminQuizDetailData {
  readonly quiz: AdminTestDetail
  readonly questions: AdminQuestion[]
  readonly nextCursor: null
  // The quiz has more questions than one screen reads (QUESTION_PAGES).
  readonly truncated?: boolean
}

const QUESTION_PAGES = 50

export async function loadAdminQuizDetail(
  testId: string,
): Promise<AdminQuizDetailData> {
  const [quiz, questions] = await Promise.all([
    getAdminTest(testId),
    listAllAdminQuestions(testId, QUESTION_PAGES),
  ])

  return {
    quiz,
    questions: questions.items,
    nextCursor: null,
    truncated: !questions.complete,
  }
}

function hasQuestionChanges(original: AdminQuestion, edited: AdminQuestion) {
  return (
    original.prompt !== edited.prompt ||
    original.choices.length !== edited.choices.length ||
    original.choices.some((choice, index) => {
      const editedChoice = edited.choices[index]

      return (
        choice.id !== editedChoice.id ||
        choice.label !== editedChoice.label ||
        choice.isCorrect !== editedChoice.isCorrect
      )
    })
  )
}

export function AdminQuizDetailScreen({
  initialData,
}: {
  readonly initialData: AdminQuizDetailData
}) {
  const { t } = useTranslation("runner")
  const [data, setData] = useState(() => ({
    ...initialData,
    questionEdits: new Map<string, AdminQuestion>(),
  }))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const editable = data.quiz.status === "draft"
  const navigate = useNavigate()
  const action = actionQuizOf(data.quiz)
  const actions = useQuizActions(action)
  const [menuOpen, setMenuOpen] = useState(false)
  const moreButton = useRef<HTMLButtonElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)

  function updateQuestion(question: AdminQuestion) {
    setData((current) => {
      const original = current.questions.find((item) => item.id === question.id)
      const questionEdits = new Map(current.questionEdits)

      if (original && hasQuestionChanges(original, question)) {
        questionEdits.set(question.id, question)
      } else {
        questionEdits.delete(question.id)
      }

      return { ...current, questionEdits }
    })
    setError(null)
    setSaved(false)
  }

  async function saveQuestion(question: AdminQuestion) {
    if (!editable || saving) {
      return
    }

    setSaved(false)
    setError(null)

    if (!question.prompt.trim() || question.prompt.trim().length > 20_000) {
      setError(
        t("admin.editor.invalidPrompt", {
          defaultValue: "Enter a question prompt of up to 20,000 characters.",
        }),
      )

      return
    }

    if (
      question.choices.length < 2 ||
      question.choices.length > 100 ||
      question.choices.some(
        (choice) => !choice.label.trim() || choice.label.trim().length > 2_000,
      )
    ) {
      setError(
        t("admin.editor.invalidChoices", {
          defaultValue:
            "Provide 2–100 choices with a label of up to 2,000 characters each.",
        }),
      )

      return
    }

    if (!question.choices.some((choice) => choice.isCorrect)) {
      setError(
        t("admin.editor.invalidAnswer", {
          defaultValue: "Select at least one correct choice.",
        }),
      )

      return
    }

    setSaving(true)
    let committed = false

    try {
      await patchDraftQuestion(data.quiz.versionId, question.id, {
        prompt: question.prompt.trim(),
        choices: question.choices.map((choice) => ({
          ...choice,
          label: choice.label.trim(),
        })),
      })
      committed = true
      const refreshed = await loadAdminQuizDetail(data.quiz.id)
      setData((current) => {
        const questionEdits = new Map<string, AdminQuestion>()

        if (
          refreshed.quiz.versionId === current.quiz.versionId &&
          refreshed.quiz.status === "draft"
        ) {
          for (const item of refreshed.questions) {
            const edited = current.questionEdits.get(item.id)

            if (
              item.id !== question.id &&
              edited &&
              hasQuestionChanges(item, edited)
            ) {
              questionEdits.set(item.id, edited)
            }
          }
        }

        return { ...refreshed, questionEdits }
      })
      setSaved(true)
    } catch {
      setError(
        committed
          ? t("admin.editor.refreshError", {
              defaultValue:
                "The question was saved, but the latest quiz could not be loaded. Refresh before editing again.",
            })
          : t("admin.editor.saveError", {
              defaultValue:
                "Could not save the question. Your edits are still here. Please try again.",
            }),
      )
    } finally {
      setSaving(false)
    }
  }

  let description = t("admin.editor.readOnly", {
    defaultValue: "This version is read-only.",
  })

  if (editable) {
    description = t("admin.editor.draft", {
      defaultValue:
        "Draft · Preview each question, then edit its text, choice order and answer key.",
    })
  } else if (data.quiz.status === "published") {
    description = t("admin.editor.published", {
      defaultValue:
        "Published version · Read-only. Create a draft to make changes.",
    })
  }

  return (
    <div className="wrap stack lg">
      <QuizHeader
        quiz={data.quiz}
        questionCount={data.questions.length}
        note={description}
        actions={
          <>
            {action.hasDraft ? (
              <Link
                className="btn"
                to="/quizzes/$testId/edit"
                params={{ testId: action.id }}
              >
                <Icon name="pen" size="sm" />
                Edit draft
              </Link>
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
          </>
        }
      />
      {actions.draftExists ? (
        <p className="notice" role="status">
          <Icon name="alert" />
          <span className="grow">This quiz already has a draft.</span>
          <Link
            className="btn sec"
            to="/quizzes/$testId/edit"
            params={{ testId: action.id }}
          >
            Open the draft
          </Link>
        </p>
      ) : null}
      <Sheet open={menuOpen} onOpenChange={setMenuOpen} title={action.title}>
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
              params: { testId: action.id },
            })
          }}
        />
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
      <SectionList sections={data.quiz.sections} />
      {data.truncated ? (
        <p role="status" className="notice">
          Showing the first {data.questions.length} questions of this quiz.
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="text-teal mt-4 font-semibold">
          {t("admin.editor.saved", {
            defaultValue: "Question saved. The preview is up to date.",
          })}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-bad mt-4 font-semibold">
          {error}
        </p>
      ) : null}
      {data.questions.length === 0 ? (
        <EmptyState
          icon="list"
          title="No questions yet"
          text="This quiz has no questions."
        />
      ) : null}
      {data.questions.map((item) => {
        const question = data.questionEdits.get(item.id) ?? item

        return (
          <AdminQuestionEditor
            key={question.id}
            question={question}
            editable={editable}
            saving={saving}
            onChange={updateQuestion}
            onSave={() => saveQuestion(question)}
          />
        )
      })}
    </div>
  )
}

function QuizNotFound() {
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
  loader: ({ params }) => orNotFound(loadAdminQuizDetail(params.testId)),
  component: function QuizDetailRoute() {
    const data = Route.useLoaderData()

    return data ? (
      <AdminQuizDetailScreen
        key={`${data.quiz.id}:${data.quiz.versionId}:${String(data.quiz.revision ?? "")}:${String(data.quiz.archived ?? false)}`}
        initialData={data}
      />
    ) : (
      <QuizNotFound />
    )
  },
})
