import {
  formatInlineMath,
  type AdminTestDetail,
  type VersionDetail,
} from "@pp/common"
import { Link, createFileRoute } from "@tanstack/react-router"
import { Icon } from "../components/Icon.js"
import { LearnerPreview } from "../components/LearnerPreview.js"
import { QuizActionDialogs } from "../components/QuizActionDialogs.js"
import { getAdminTest } from "../lib/admin-api.js"
import { findNode } from "../lib/draft-order.js"
import { renderInlineHtml } from "../lib/formula.js"
import { formFromQuestion } from "../lib/question-form.js"
import { getVersion } from "../lib/quiz-api.js"
import { useQuizActions } from "../lib/use-quiz-actions.js"

export const Route = createFileRoute(
  "/_shell/questions/$versionId/$questionId",
)({
  loader: async ({ params }) => {
    const detail = await getVersion(params.versionId)

    return { detail, test: await getAdminTest(detail.testId) }
  },
  component: PublishedQuestionRoute,
})

function PublishedQuestionRoute() {
  const { detail, test } = Route.useLoaderData()
  const { questionId } = Route.useParams()

  return (
    <PublishedQuestionScreen
      detail={detail}
      questionId={questionId}
      test={test}
    />
  )
}

export function PublishedQuestionScreen({
  detail,
  questionId,
  test,
}: {
  readonly detail: VersionDetail
  readonly questionId: string
  readonly test: Pick<
    AdminTestDetail,
    "id" | "title" | "draftVersionId" | "publishedVersion" | "status"
  > & { readonly archived?: boolean }
}) {
  const found = findNode(detail, { kind: "q", id: questionId })
  const archived = test.archived ?? test.status === "archived"
  const canRevise = detail.published && !archived
  const quiz = {
    id: test.id,
    title: test.title,
    archived,
    hasDraft: Boolean(test.draftVersionId),
    published: true,
    draftVersion: null,
    draftRevision: null,
    publishedVersion: test.publishedVersion ?? null,
  }
  const actions = useQuizActions(quiz)

  if (!found?.question) {
    return (
      <div className="wrap narrow">
        <div className="card empty">
          <p className="h2">That question isn&apos;t here</p>
        </div>
      </div>
    )
  }

  const { question } = found
  const form = formFromQuestion(question)
  // KaTeX output with trust disabled, or escaped text.
  const solution = question.solutionBlocks
    ? renderInlineHtml(formatInlineMath(question.solutionBlocks, ""))
    : null

  return (
    <div className="wrap narrow stack lg">
      <div className="pagehead">
        <div className="grow">
          <h1 className="title" tabIndex={-1} data-title>
            Question
          </h1>
          <p className="sub">
            {test.title} · {found.section?.title}
          </p>
        </div>
        <div className="actions">
          {test.draftVersionId ? (
            <Link
              className="btn"
              to="/quizzes/$testId/edit"
              params={{ testId: test.id }}
              search={{ node: `q:${question.id}` }}
            >
              Edit in draft
            </Link>
          ) : (
            canRevise && (
              <button
                className="btn"
                type="button"
                onClick={() => {
                  actions.ask("revise")
                }}
              >
                Revise quiz to edit
              </button>
            )
          )}
        </div>
      </div>
      <p className="notice info">
        <Icon name="lock" />
        <span>
          {detail.published
            ? "This is the published version. It cannot be changed."
            : "This version is not published."}
        </span>
      </p>
      <div className="card">
        <LearnerPreview
          prompt={form.prompt}
          type={form.type}
          figure={question.figure}
          choices={form.choices}
        />
        <div className="stack">
          {question.choices.map((choice, index) =>
            choice.isCorrect ? (
              <p key={choice.id}>
                <span className="chip good">Correct</span> {"ABCDEFGH"[index]}:{" "}
                {choice.label}
              </p>
            ) : null,
          )}
        </div>
      </div>
      {solution?.ok ? (
        <div className="card">
          <p className="eyebrow">Worked solution</p>
          {/* eslint-disable-next-line react/no-danger */}
          <p dangerouslySetInnerHTML={{ __html: solution.html }} />
        </div>
      ) : null}
      <QuizActionDialogs
        quiz={quiz}
        pending={actions.pending}
        busy={actions.busy}
        onConfirm={() => void actions.confirm()}
        onCancel={() => {
          actions.cancel()
        }}
      />
    </div>
  )
}
