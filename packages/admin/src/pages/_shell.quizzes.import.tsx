import type { TestDocument } from "@pp/common"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useState, type JSX } from "react"
import { Icon } from "../components/Icon.js"
import { PageHead } from "../components/PageHead.js"
import { problemMessages } from "../lib/problem.js"
import { importQuiz } from "../lib/quiz-api.js"
import { showToast } from "../lib/toast.js"

const MAX_BYTES = 262_144

export const Route = createFileRoute("/_shell/quizzes/import")({
  component: ImportRoute,
})

function ImportRoute(): JSX.Element {
  const navigate = useNavigate()

  return (
    <ImportScreen
      onImported={(testId) => {
        showToast("Imported as a draft.")
        void navigate({ to: "/quizzes/$testId", params: { testId } })
      }}
    />
  )
}

const INVALID = Symbol("invalid json")

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return INVALID
  }
}

function isImportable(value: unknown): value is TestDocument {
  const doc = value as Partial<TestDocument> | null

  return (
    typeof doc?.title === "string" &&
    doc.title !== "" &&
    typeof doc.slug === "string" &&
    doc.slug !== "" &&
    Array.isArray(doc.sections) &&
    doc.sections.length > 0
  )
}

export function ImportScreen({
  onImported,
  initialText = "",
}: {
  readonly onImported: (testId: string) => void
  readonly initialText?: string
}): JSX.Element {
  const [text, setText] = useState(initialText)
  const [errors, setErrors] = useState<readonly string[]>([])
  const [busy, setBusy] = useState(false)

  async function submit(): Promise<void> {
    if (busy) {
      return
    }

    const parsed = parseJson(text)

    if (parsed === INVALID) {
      setErrors(["This is not valid JSON."])

      return
    }

    if (!isImportable(parsed)) {
      setErrors([
        "The document needs a title, a slug and at least one section.",
      ])

      return
    }

    setBusy(true)
    setErrors([])

    try {
      const made = await importQuiz(parsed)

      onImported(made.testId)
    } catch (caught) {
      setErrors(problemMessages(caught))
    } finally {
      setBusy(false)
    }
  }

  async function choose(file: File | undefined): Promise<void> {
    if (!file) {
      return
    }

    if (file.size > MAX_BYTES) {
      setErrors(["The file is larger than 256 KB."])

      return
    }

    setText(await file.text())
    setErrors([])
  }

  return (
    <div className="wrap narrow stack lg">
      <PageHead
        title="Import a quiz"
        sub="Paste a quiz document or choose a .json file. It arrives as a draft."
      />
      <form
        className="card stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className="row wrapf">
          <label className="btn sec filebtn">
            <Icon name="upload" size="sm" />
            Choose file
            <input
              type="file"
              accept=".json,application/json"
              aria-label="Choose a JSON file"
              onChange={(event) => {
                void choose(event.target.files?.[0])
              }}
            />
          </label>
        </div>
        <div className="field">
          <label htmlFor="import-json">Quiz document</label>
          <textarea
            id="import-json"
            className="input mono"
            rows={10}
            spellCheck={false}
            value={text}
            aria-describedby="import-errors"
            aria-invalid={errors.length > 0 ? true : undefined}
            onChange={(event) => {
              setText(event.target.value)
            }}
          />
          <div id="import-errors" role="alert">
            {errors.length > 0 ? (
              <div className="notice bad">
                <Icon name="alert" />
                <ul className="grow">
                  {errors.map((message, index) => (
                    <li key={`${String(index)}:${message}`}>{message}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>
        <div className="actions">
          <button className="btn" type="submit" disabled={busy}>
            Import as draft
          </button>
        </div>
      </form>
    </div>
  )
}
