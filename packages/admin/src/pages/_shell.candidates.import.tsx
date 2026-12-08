import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { useRef, useState, type JSX } from "react"
import { MakeQuizForm } from "../components/MakeQuizForm.js"
import { MathEmpty, MathFrame } from "../components/MathFrame.js"
import {
  importMathCandidates,
  listMathCandidatePage,
} from "../lib/math-candidates-api.js"
import { describeMathError } from "../lib/math-errors.js"
import {
  validateImportForm,
  type ImportFormValues,
} from "../lib/math-patterns.js"
import type { MathCandidatePage, MathImportInput } from "../lib/math-types.js"
import { showToast } from "../lib/toast.js"

/**
 * The server, MCP and OpenAPI cap a list at 100; this page asks for and shows
 * at most 100 (more than one quiz holds), so an oversized reply is cut here too.
 */
export const IMPORT_LIST_LIMIT = 100

export function ImportScreen({
  page,
  submit,
}: {
  readonly page: MathCandidatePage
  readonly submit: (input: MathImportInput) => Promise<void>
}): JSX.Element {
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const inflight = useRef(false)
  const items = page.items.slice(0, IMPORT_LIST_LIMIT)

  const onSubmit = async (values: ImportFormValues) => {
    const result = validateImportForm(values)

    if (!result.ok) {
      setError(result.error)

      return
    }

    // One import per press: a second would only fail on the title it just took.
    if (inflight.current) {
      return
    }

    inflight.current = true
    setError("")
    setBusy(true)

    try {
      await submit(result.input)
    } catch (caught) {
      setError(describeMathError(caught))
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  return (
    <MathFrame tab="import">
      {items.length > 0 ? (
        <MakeQuizForm
          candidates={items}
          error={error}
          busy={busy}
          onSubmit={(values) => {
            void onSubmit(values)
          }}
        />
      ) : (
        <MathEmpty
          title="No approved questions"
          text="Approve questions first."
        >
          <Link
            className="btn"
            to="/candidates/review"
            search={{ status: "in_review" }}
          >
            Review questions
          </Link>
        </MathEmpty>
      )}
    </MathFrame>
  )
}

export const Route = createFileRoute("/_shell/candidates/import")({
  loader: ({ abortController }) =>
    listMathCandidatePage(
      { status: "approved", unimported: true },
      { limit: IMPORT_LIST_LIMIT },
      abortController.signal,
    ),
  component: ImportRoute,
})

function ImportRoute() {
  const page = Route.useLoaderData()
  const navigate = useNavigate()
  const submit = async (input: MathImportInput) => {
    const { testId } = await importMathCandidates(input)

    showToast("Draft quiz created.")
    await navigate({ to: "/quizzes/$testId", params: { testId } })
  }

  return <ImportScreen page={page} submit={submit} />
}
