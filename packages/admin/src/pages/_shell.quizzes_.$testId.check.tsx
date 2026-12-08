import type { DraftViolation } from "@pp/common"
import { createFileRoute, redirect } from "@tanstack/react-router"
import { useEffect, useState, type JSX } from "react"
import { Icon } from "../components/Icon.js"
import { ViolationList } from "../components/ViolationList.js"
import { getAdminTest } from "../lib/admin-api.js"
import { nodeText, type NodeRef } from "../lib/node-ref.js"
import { validateDraft } from "../lib/quiz-api.js"

export const Route = createFileRoute("/_shell/quizzes_/$testId/check")({
  loader: async ({ params }) => {
    const test = await getAdminTest(params.testId)

    if (!test.draftVersionId) {
      // oxlint-disable-next-line only-throw-error -- the router's redirect is thrown by design
      throw redirect({ to: "/quizzes/$testId", params })
    }

    return test
  },
  component: CheckRoute,
})

function CheckRoute(): JSX.Element {
  const test = Route.useLoaderData()

  return (
    <CheckScreen
      testId={test.id}
      title={test.title}
      versionId={test.draftVersionId ?? ""}
      draftVersion={test.draftVersion ?? 0}
    />
  )
}

/** The editor address of the thing a violation names. */
export function violationHref(
  testId: string,
  violation: DraftViolation,
): string | null {
  const candidates: Array<NodeRef | null> = [
    violation.questionId ? { kind: "q", id: violation.questionId } : null,
    violation.groupId ? { kind: "g", id: violation.groupId } : null,
    violation.sectionId ? { kind: "s", id: violation.sectionId } : null,
  ]
  const ref = candidates.find((c) => c !== null) ?? null

  return ref ? `/quizzes/${testId}/edit?node=${nodeText(ref)}` : null
}

export function CheckScreen({
  testId,
  title,
  versionId,
  draftVersion,
}: {
  readonly testId: string
  readonly title: string
  readonly versionId: string
  readonly draftVersion: number
}): JSX.Element {
  const [violations, setViolations] = useState<DraftViolation[] | null>(null)
  const [revision, setRevision] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const stale = new AbortController()

    void validateDraft(versionId).then(
      (out) => {
        if (!stale.signal.aborted) {
          setViolations(out.violations)
          setRevision(out.revision)
        }
      },
      () => {
        if (!stale.signal.aborted) {
          setFailed(true)
        }
      },
    )

    return () => {
      stale.abort()
    }
  }, [versionId])

  return (
    <div className="wrap narrow stack lg">
      <div className="pagehead">
        <div className="grow">
          <h1 className="title" tabIndex={-1} data-title>
            Check draft
          </h1>
          <p className="sub">
            {title} · v{draftVersion}
            {revision === null ? "" : ` · revision ${revision}`}
          </p>
        </div>
      </div>
      {failed ? (
        <p className="notice bad" role="alert">
          <Icon name="alert" />
          <span>The draft could not be checked. Reload to try again.</span>
        </p>
      ) : null}
      {!failed && violations === null ? (
        <p className="meta" role="status">
          Checking the draft…
        </p>
      ) : null}
      {violations !== null && violations.length === 0 ? (
        <div className="card empty">
          <span className="ticon">
            <Icon name="check" size="lg" />
          </span>
          <p className="h2">Ready to publish</p>
          <p className="sub">No problems found.</p>
        </div>
      ) : null}
      {violations !== null && violations.length > 0 ? (
        <ViolationList
          violations={violations}
          hrefFor={(v) => violationHref(testId, v)}
        />
      ) : null}
    </div>
  )
}
