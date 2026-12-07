import type { QuizLevel } from "@pp/common"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useState, type JSX } from "react"
import { FormField } from "../components/FormField.js"
import { PageHead } from "../components/PageHead.js"
import { describeProblem, problemOf } from "../lib/problem.js"
import { createQuiz } from "../lib/quiz-api.js"
import { showToast } from "../lib/toast.js"

export const Route = createFileRoute("/_shell/quizzes/new")({
  component: NewQuizRoute,
})

function NewQuizRoute(): JSX.Element {
  const navigate = useNavigate()

  return (
    <NewQuizScreen
      onCreated={(testId) => {
        showToast("Draft created. Add a section to begin.")
        void navigate({
          to: "/quizzes/$testId/edit",
          params: { testId },
          search: {},
        })
      }}
    />
  )
}

export function NewQuizScreen({
  onCreated,
}: {
  readonly onCreated: (testId: string) => void
}): JSX.Element {
  const [title, setTitle] = useState("")
  const [level, setLevel] = useState<QuizLevel>("primary-step-1")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(): Promise<void> {
    if (busy) {
      return
    }

    if (title.trim() === "") {
      setError("Enter a title.")

      return
    }

    setBusy(true)
    setError("")

    try {
      const made = await createQuiz({ title: title.trim(), level })

      onCreated(made.testId)
    } catch (caught) {
      setError(
        problemOf(caught)?.type === "slug_taken"
          ? "A quiz with this title already exists."
          : describeProblem(caught),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="wrap narrow stack lg">
      <PageHead title="New quiz" />
      <form
        className="card stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <FormField label="Title" error={error}>
          {(control) => (
            <input
              {...control}
              className="input"
              placeholder="Practice Test 4"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value)
              }}
            />
          )}
        </FormField>
        <FormField label="Level">
          {(control) => (
            <select
              {...control}
              className="input"
              value={level}
              onChange={(event) => {
                setLevel(event.target.value as QuizLevel)
              }}
            >
              <option value="primary-step-1">Step 1</option>
              <option value="primary-step-2">Step 2</option>
            </select>
          )}
        </FormField>
        <div className="actions">
          <button className="btn" type="submit" disabled={busy}>
            Create draft
          </button>
        </div>
      </form>
    </div>
  )
}
