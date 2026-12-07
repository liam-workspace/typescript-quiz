import type { AdminQuestion } from "@pp/common"
import { Link } from "@tanstack/react-router"
import { renderInlineHtml } from "../lib/formula.js"
import { Icon } from "./Icon.js"

export function QuestionRow({
  question,
}: {
  readonly question: AdminQuestion
}) {
  // KaTeX output with trust disabled, or escaped text; never raw question text.
  const html = renderInlineHtml(question.prompt)
  const label = html.ok ? (
    // eslint-disable-next-line react/no-danger
    <span dangerouslySetInnerHTML={{ __html: html.html }} />
  ) : (
    <span>{question.prompt}</span>
  )
  // The plain prompt names the link, so a screen reader never walks the
  // formula's markup.
  const name = `${question.prompt.replaceAll("$", "")}, ${question.testTitle ?? ""}, ${question.draft ? "Draft" : "Published"}`
  const content = (
    <>
      <span className="name">
        <strong>{label}</strong>
      </span>
      <Icon name="chev" />
      <span className="cols">
        <span className="chip clay">{question.sectionTitle ?? ""}</span>
        <span className="meta">{question.testTitle ?? ""}</span>
        <span className={`chip ${question.draft ? "warn" : "good"}`}>
          {question.draft ? "Draft" : "Published"}
        </span>
      </span>
    </>
  )

  return question.draft ? (
    <Link
      className="item noicon"
      aria-label={name}
      to="/quizzes/$testId/edit"
      params={{ testId: question.testId ?? "" }}
      search={{ node: `q:${question.id}` }}
    >
      {content}
    </Link>
  ) : (
    <Link
      className="item noicon"
      aria-label={name}
      to="/questions/$versionId/$questionId"
      params={{ versionId: question.versionId ?? "", questionId: question.id }}
    >
      {content}
    </Link>
  )
}
