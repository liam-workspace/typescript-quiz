import { describe, expect, it } from "vitest"
import { readProblem } from "./problem.js"

describe("readProblem", () => {
  it("reads a well-formed problem and lets the HTTP status win", () => {
    expect(
      readProblem(
        { type: "attempt_expired", title: "Expired", status: 200, detail: "d" },
        410,
      ),
    ).toEqual({
      type: "attempt_expired",
      title: "Expired",
      status: 410,
      detail: "d",
    })
  })

  it("keeps an attempt only when every field is valid", () => {
    const attempt = {
      id: "a1",
      status: "expired",
      submittedAt: "2026-01-01T00:00:00Z",
      resultUrl: "/attempts/a1/result",
    }
    const base = { type: "attempt_expired", title: "Expired" }

    expect(readProblem({ ...base, attempt }, 410).attempt).toEqual(attempt)
    expect(
      readProblem({ ...base, attempt: { ...attempt, resultUrl: 5 } }, 410)
        .attempt,
    ).toBeUndefined()
  })

  it.each([null, undefined, "<html>", 7, [], {}, { type: 1, title: "x" }])(
    "turns %j into a problem that carries only the status",
    (body) => {
      expect(readProblem(body, 502)).toEqual({
        type: "about:blank",
        title: "HTTP 502",
        status: 502,
      })
    },
  )
})
