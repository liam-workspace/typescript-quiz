import { createFileRoute } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { Icon } from "../components/Icon.js"
import { QuestionRow } from "../components/QuestionRow.js"
import { useQuestionSearch } from "../lib/use-question-search.js"

export const Route = createFileRoute("/_shell/questions/")({
  component: QuestionsScreen,
})

export function QuestionsScreen() {
  const [typed, setTyped] = useState("")
  const [search, setSearch] = useState("")
  const list = useQuestionSearch(search)

  // Ask the server once typing pauses, so each key does not reload the list.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(typed.trim())
    }, 300)

    return () => {
      clearTimeout(timer)
    }
  }, [typed])

  return (
    <div className="wrap stack lg">
      <div className="pagehead">
        <div className="grow">
          <h1 className="title" tabIndex={-1} data-title>
            Questions
          </h1>
          <p className="sub">
            Every question in the latest version of each quiz.
          </p>
        </div>
      </div>
      <div className="filters">
        <div className="search">
          <label className="sr" htmlFor="qsearch">
            Search question text
          </label>
          <input
            className="input"
            type="search"
            id="qsearch"
            placeholder="Search question text"
            maxLength={200}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value)
            }}
          />
        </div>
      </div>
      {list.error ? (
        <p className="notice bad" role="alert">
          <Icon name="alert" />
          Could not load questions. Try again.
        </p>
      ) : null}
      {!list.loading && !list.error && list.items.length === 0 ? (
        <div className="card empty">
          <span className="ticon">
            <Icon name="search" size="lg" />
          </span>
          <p className="h2">No questions match</p>
          <p className="sub">Try fewer words.</p>
        </div>
      ) : (
        <div className="list" aria-busy={list.loading}>
          {list.items.map((question) => (
            <QuestionRow key={question.id} question={question} />
          ))}
        </div>
      )}
      {list.hasMore ? (
        <button
          className="btn sec"
          type="button"
          disabled={list.loading}
          onClick={() => void list.more()}
        >
          Load more
        </button>
      ) : null}
    </div>
  )
}
