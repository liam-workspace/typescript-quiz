import type { JSX, MouseEvent } from "react"
import type { MathReviewDecision } from "../lib/math-types.js"

export interface ReviewActionsProps {
  readonly busy: boolean
  readonly canApprove: boolean
  readonly onDecide: (decision: MathReviewDecision, reason: string) => void
}

export function ReviewActions({
  busy,
  canApprove,
  onDecide,
}: ReviewActionsProps): JSX.Element {
  // The note is read from the form at click time, so no state is kept here.
  const decide =
    (decision: MathReviewDecision) =>
    (event: MouseEvent<HTMLButtonElement>) => {
      const note = new FormData(event.currentTarget.form ?? undefined).get(
        "reason",
      )

      onDecide(decision, typeof note === "string" ? note.trim() : "")
    }

  return (
    <form
      className="card stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
      }}
    >
      <div className="field">
        <label htmlFor="reason">Note (optional)</label>
        <textarea
          className="input"
          id="reason"
          name="reason"
          rows={2}
          maxLength={2000}
        />
      </div>
      <div className="actions">
        <button
          type="button"
          className="btn"
          disabled={busy || !canApprove}
          aria-describedby={canApprove ? undefined : "whyno"}
          onClick={decide("approved")}
        >
          Approve
        </button>
        <button
          type="button"
          className="btn sec"
          disabled={busy}
          onClick={decide("regeneration_requested")}
        >
          Ask again
        </button>
        <button
          type="button"
          className="btn danger sec"
          disabled={busy}
          onClick={decide("rejected")}
        >
          Reject
        </button>
      </div>
      {canApprove ? null : (
        <p className="reason" id="whyno">
          A failed check blocks approval.
        </p>
      )}
    </form>
  )
}
