import type { TestDocument } from "@pp/common"
import { createFileRoute } from "@tanstack/react-router"
import { useEffect, useState, type JSX } from "react"
import { Icon } from "../components/Icon.js"
import { PageHead } from "../components/PageHead.js"
import { describeProblem } from "../lib/problem.js"
import { exportQuiz } from "../lib/quiz-api.js"
import { saveTextFile } from "../lib/save-file.js"
import { showToast } from "../lib/toast.js"

export const Route = createFileRoute("/_shell/quizzes_/$testId/export")({
  // The key is always returned: the router merges the raw query under what is
  // returned here, so a bad value must be overwritten, not left out.
  validateSearch: (
    search: Record<string, unknown>,
  ): { version?: number | undefined } => ({
    version:
      Number.isInteger(Number(search.version)) &&
      Number(search.version) > 0 &&
      Number(search.version) <= Number.MAX_SAFE_INTEGER
        ? Number(search.version)
        : undefined,
  }),
  component: ExportRoute,
})

function ExportRoute(): JSX.Element {
  const { testId } = Route.useParams()
  const { version } = Route.useSearch()

  return (
    <ExportScreen
      key={`${testId}:${String(version)}`}
      testId={testId}
      version={version}
    />
  )
}

// Only letters, digits and dashes reach the file name.
function fileStem(slug: string | undefined): string {
  const stem = (slug ?? "").toLowerCase().replace(/[^a-z0-9-]/gu, "")

  return stem === "" ? "quiz" : stem
}

export function ExportScreen({
  testId,
  version,
}: {
  readonly testId: string
  readonly version: number | undefined
}): JSX.Element {
  const [doc, setDoc] = useState<TestDocument | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    exportQuiz(testId, version).then(setDoc, (caught: unknown) => {
      setFailure(describeProblem(caught))
    })
  }, [testId, version])

  const json = doc ? JSON.stringify(doc, null, 2) : ""

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(json)
      showToast("Copied.")
    } catch {
      showToast("Could not copy. Use Download instead.", "alert")
    }
  }

  return (
    <div className="wrap stack lg">
      <PageHead title="Export" />
      {failure === null ? (
        <>
          <pre className="code" tabIndex={0}>
            {json}
          </pre>
          <p className="hint">
            Worked solutions of generated math questions are not included.
          </p>
          <div className="actions">
            <button
              className="btn"
              type="button"
              disabled={doc === null}
              onClick={() => void copy()}
            >
              <Icon name="copy" size="sm" />
              Copy JSON
            </button>
            <button
              className="btn sec"
              type="button"
              disabled={doc === null}
              onClick={() => {
                saveTextFile(
                  `${fileStem(doc?.slug)}.json`,
                  json,
                  "application/json",
                )
              }}
            >
              <Icon name="download" size="sm" />
              Download
            </button>
          </div>
        </>
      ) : (
        <p className="notice bad" role="alert">
          <Icon name="alert" />
          {failure}
        </p>
      )}
    </div>
  )
}
