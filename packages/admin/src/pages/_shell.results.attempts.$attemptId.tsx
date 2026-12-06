import { Link, createFileRoute } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { z } from "zod"
import { Chip, type ChipTone } from "../components/Chip.js"
import { EmptyState } from "../components/EmptyState.js"
import { Icon } from "../components/Icon.js"
import { PageHead } from "../components/PageHead.js"
import { getAdminAttempt } from "../lib/admin-api.js"
import type { AdminAttemptDetail } from "../lib/api-types.js"
import { formatDay, percent, plural, shortId } from "../lib/format.js"
import { orNotFound } from "../lib/load.js"

const selectedChoices = z.object({ selectedChoiceIds: z.array(z.string()) })

type Answer = AdminAttemptDetail["answers"][number]

interface Verdict {
  readonly tone: ChipTone | undefined
  readonly label: string
}

// What the answer was, from the points it earned. The server scores each
// question; this only reads the result.
export function verdictOf(answer: Answer): Verdict {
  const chosen = selectedChoices.safeParse(answer.response)

  if (chosen.success && chosen.data.selectedChoiceIds.length === 0) {
    return { tone: undefined, label: "Left blank" }
  }

  if (answer.maxScore > 0 && answer.score >= answer.maxScore) {
    return { tone: "good", label: `Correct · ${plural(answer.score, "pt")}` }
  }

  if (answer.score > 0) {
    return {
      tone: "warn",
      label: `Partly · ${String(answer.score)} of ${plural(answer.maxScore, "pt")}`,
    }
  }

  // A response in a shape this screen does not know says nothing about why it
  // earned nothing, so do not call it wrong.
  return chosen.success
    ? { tone: "bad", label: "Wrong · 0 pt" }
    : { tone: undefined, label: "0 pt" }
}

function chosenText(response: unknown): string {
  const chosen = selectedChoices.safeParse(response)

  if (!chosen.success) {
    return "Response unavailable"
  }

  return chosen.data.selectedChoiceIds.length === 0
    ? "No option chosen"
    : `Chose ${chosen.data.selectedChoiceIds.map(shortId).join(", ")}`
}

export interface AttemptScreenProps {
  readonly attempt: AdminAttemptDetail
  // Buttons for the page: the route adds the link to the learner.
  readonly actions?: ReactNode
}

export function AttemptScreen({ attempt, actions }: AttemptScreenProps) {
  return (
    <div className="wrap narrow stack lg">
      <PageHead
        title={`${attempt.learnerName} · ${String(percent(attempt.score, attempt.maxScore))}%`}
        sub={`${attempt.testTitle} · ${formatDay(attempt.completedAt)}`}
        actions={actions}
      />
      <p className="notice info">
        <Icon name="shield" />
        <span>
          Read only. Opening this attempt is recorded in the audit log.
        </span>
      </p>
      {attempt.answers.length === 0 ? (
        <EmptyState
          icon="list"
          title="No answers recorded"
          text="This attempt has no questions."
        />
      ) : (
        <div className="list">
          {attempt.answers.map((answer, index) => {
            const verdict = verdictOf(answer)

            return (
              <div key={answer.questionId} className="item noicon">
                <span className="name">
                  <strong>Question {index + 1}</strong>
                  <br />
                  <span className="meta">{chosenText(answer.response)}</span>
                </span>
                <Chip tone={verdict.tone}>{verdict.label}</Chip>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function AttemptNotFound() {
  return (
    <div className="wrap stack lg">
      <EmptyState
        icon="search"
        title="That attempt isn't here"
        text="It may not be finished yet, or it was deleted."
        action={
          <Link className="btn" to="/results">
            All results
          </Link>
        }
      />
    </div>
  )
}

export const Route = createFileRoute("/_shell/results/attempts/$attemptId")({
  loader: ({ params }) => orNotFound(getAdminAttempt(params.attemptId)),
  // The detail is audited and holds answers: never reuse a cached copy.
  staleTime: 0,
  gcTime: 0,
  component: function AttemptRoute() {
    const attempt = Route.useLoaderData()

    return attempt ? (
      <AttemptScreen
        attempt={attempt}
        actions={
          <Link
            className="btn sec"
            to="/learners/$learnerId"
            params={{ learnerId: attempt.learnerId }}
          >
            Learner
          </Link>
        }
      />
    ) : (
      <AttemptNotFound />
    )
  },
})
