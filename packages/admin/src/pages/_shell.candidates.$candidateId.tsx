import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useRef, useState, type JSX } from "react"
import { CandidateChecks } from "../components/CandidateChecks.js"
import { CandidateView } from "../components/CandidateView.js"
import { Icon } from "../components/Icon.js"
import { ReviewActions } from "../components/ReviewActions.js"
import {
  getMathCandidate,
  listMathCandidatePage,
  reviewMathCandidate,
} from "../lib/math-candidates-api.js"
import { formatCalendarDay } from "../lib/day.js"
import { describeMathError } from "../lib/math-errors.js"
import { candidateChip } from "../lib/math-patterns.js"
import type {
  MathCandidateDetail,
  MathReviewDecision,
} from "../lib/math-types.js"
import { showToast } from "../lib/toast.js"

export function CandidateScreen({
  candidate,
  decide,
}: {
  readonly candidate: MathCandidateDetail
  readonly decide: (
    decision: MathReviewDecision,
    reason: string,
  ) => Promise<void>
}): JSX.Element {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const inflight = useRef(false)
  const open = candidate.status === "in_review"
  const canApprove =
    open &&
    candidate.validation?.valid !== false &&
    candidate.checks.every((check) => check.passed)
  const [tone, label] = candidateChip(candidate)

  const onDecide = async (decision: MathReviewDecision, reason: string) => {
    // A second click while the first decision is in flight must not send a second one.
    if (inflight.current) {
      return
    }

    inflight.current = true
    setBusy(true)
    setError("")

    try {
      await decide(decision, reason)
    } catch (caught) {
      setError(describeMathError(caught))
      inflight.current = false
      setBusy(false)
    }
  }

  return (
    <div className="wrap stack lg">
      <div className="pagehead">
        <div className="grow">
          <h1 className="title break" tabIndex={-1} data-title>
            Review question
          </h1>
          <p className="sub">
            <span className={`chip ${tone}`}>{label}</span>
          </p>
        </div>
      </div>
      <div className="columns">
        <CandidateView
          prompt={candidate.promptBlocks}
          figure={candidate.figure}
          choices={candidate.choices}
          solution={candidate.solutionBlocks}
        />
        <div className="stack lg">
          <CandidateChecks
            checks={candidate.checks}
            errors={
              candidate.validation?.valid === false
                ? candidate.validation.errors
                : []
            }
          />
          <details className="card">
            <summary
              className="h2"
              style={{ cursor: "pointer", minHeight: 32 }}
            >
              Where it came from
            </summary>
            <dl className="kv" style={{ marginTop: 10 }}>
              <dt>Request</dt>
              <dd className="mono">{candidate.requestId}</dd>
              <dt>Generator</dt>
              <dd>{`${candidate.provenance.provider} · ${candidate.provenance.model}`}</dd>
              <dt>Content hash</dt>
              <dd className="mono">{`${candidate.contentHash.slice(0, 12)}…`}</dd>
            </dl>
            <pre className="code" tabIndex={0}>
              {candidate.canonicalSpec
                ? JSON.stringify(candidate.canonicalSpec, null, 2)
                : "No canonical spec was stored."}
            </pre>
          </details>
          {open ? (
            <>
              <ReviewActions
                busy={busy}
                canApprove={canApprove}
                onDecide={(decision, reason) => {
                  void onDecide(decision, reason)
                }}
              />
              {error ? (
                <p className="err" role="alert">
                  {error}
                </p>
              ) : null}
            </>
          ) : (
            <p className="notice info">
              <Icon name="check" />
              <span>
                {candidate.reviewedAt
                  ? `Decided ${formatCalendarDay(candidate.reviewedAt)}.`
                  : "Decided."}
                {candidate.reviewReason
                  ? ` Note: ${candidate.reviewReason}.`
                  : ""}
                {candidate.testVersionId ? " It is in a draft quiz." : ""}
              </span>
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

const TOAST: Record<MathReviewDecision, string> = {
  approved: "Approved.",
  rejected: "Rejected.",
  regeneration_requested: "Asked again. A replacement is on its way.",
}

export const Route = createFileRoute("/_shell/candidates/$candidateId")({
  loader: ({ params, abortController }) =>
    getMathCandidate(params.candidateId, abortController.signal),
  component: CandidateRoute,
})

function CandidateRoute() {
  const candidate = Route.useLoaderData()
  const navigate = useNavigate()
  const decide = async (decision: MathReviewDecision, reason: string) => {
    await reviewMathCandidate(
      candidate.id,
      decision,
      reason === "" ? undefined : reason,
    )
    // Show the next question waiting for review, as the prototype does.
    const next = (
      await listMathCandidatePage({ status: "in_review" }, { limit: 1 })
    ).items.at(0)

    showToast(`${TOAST[decision]}${next ? " Showing the next one." : ""}`)

    if (next) {
      await navigate({
        to: "/candidates/$candidateId",
        params: { candidateId: next.id },
      })
    } else {
      await navigate({
        to: "/candidates/review",
        search: { status: "in_review" },
      })
    }
  }

  return <CandidateScreen candidate={candidate} decide={decide} />
}
