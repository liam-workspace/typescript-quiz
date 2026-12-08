import type { JSX } from "react"
import { plural } from "../lib/format.js"
import type { AdminTestDetail } from "../lib/api-types.js"
import { EmptyState } from "./EmptyState.js"
import { Icon } from "./Icon.js"

export function SectionList({
  sections,
}: {
  readonly sections: AdminTestDetail["sections"]
}): JSX.Element {
  return (
    <section className="stack" aria-labelledby="quiz-sections">
      <h2 className="h2" id="quiz-sections">
        Sections
      </h2>
      {sections.length === 0 ? (
        <EmptyState
          icon="list"
          title="No sections yet"
          text="The quiz has no sections."
        />
      ) : (
        <div className="list">
          {sections.map((section) => (
            <div key={section.id} className="item">
              <span className="ticon">
                <Icon name="list" />
              </span>
              <span className="name">
                <strong>{section.title}</strong>
                <br />
                <span className="meta">
                  {plural(section.questionCount, "question")}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
