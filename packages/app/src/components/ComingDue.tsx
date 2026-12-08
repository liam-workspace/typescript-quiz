import { useTranslation } from "react-i18next"
import type { TestCard } from "../lib/api-types.js"
import { dueState, formatDueDay } from "../lib/library-groups.js"

export interface ComingDueProps {
  readonly tests: readonly TestCard[]
  readonly today: string
  readonly locale: string
}

/** The prototype's "Coming due" card. Hidden when nothing is due (the phone column has no side panel to keep tidy). */
export function ComingDue({ tests, today, locale }: ComingDueProps) {
  const { t } = useTranslation("runner")

  if (tests.length === 0) {
    return null
  }

  return (
    <section className="m-card" aria-labelledby="coming-due-title">
      <h2 id="coming-due-title" className="m-eyebrow">
        {t("library.comingDue")}
      </h2>
      <ul className="m-stack">
        {tests.map((test) => (
          <li key={test.id}>
            <a href={`#test-${test.id}`} className="m-row">
              <span className="min-w-0 flex-1 font-bold">{test.title}</span>
              <span
                className="m-chip"
                data-tone={dueState(test, today) === "overdue" ? "bad" : "warn"}
              >
                {formatDueDay(test.dueDate ?? "", locale)}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
