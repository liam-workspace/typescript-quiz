import { describe, expect, it } from "vitest"
import { ApiError } from "./api-client.js"
import { describeProblem, isDraftChanged, problemOf } from "./problem.js"

const apiError = (problem: unknown) => Object.assign(Object.create(ApiError.prototype) as ApiError, { problem })

describe("problemOf", () => {
  it("reads the type, the current revision and the violations", () => {
    const error = apiError({
      type: "draft_changed", title: "The draft changed since you read it.", status: 409, revision: 7,
      violations: [{ rule: "no_sections", detail: "The quiz has no sections" }],
    })

    expect(problemOf(error)).toMatchObject({ type: "draft_changed", revision: 7, violations: [{ rule: "no_sections" }] })
    expect(isDraftChanged(error)).toBe(true)
  })

  it("is null for anything that is not an API problem", () => {
    expect(problemOf(new Error("x"))).toBeNull()
    expect(problemOf(apiError(undefined))).toBeNull()
    expect(isDraftChanged(new Error("x"))).toBe(false)
  })

  it("describes the most specific thing it has", () => {
    expect(describeProblem(apiError({ type: "validation_failed", title: "Refused", status: 422, violations: [{ rule: "figure_mismatch", detail: "It should be 40 cm²." }, { rule: "invalid_formula", detail: "Bad formula" }] }))).toBe("It should be 40 cm². Bad formula")
    expect(describeProblem(apiError({ type: "invalid_draft_group", title: "Bad group", status: 400, issues: [{ message: "an audio stimulus needs mediaFilename" }] }))).toBe("an audio stimulus needs mediaFilename")
    expect(describeProblem(apiError({ type: "slug_taken", title: "A quiz with this slug already exists.", status: 409 }))).toBe("A quiz with this slug already exists.")
    expect(describeProblem(new Error("boom"))).toBe("Something went wrong. Try again.")
  })
})
