import { describe, expect, it } from "vitest"
import { ApiError } from "./api-client.js"
import {
  describeProblem,
  problemMessages,
  isDraftChanged,
  problemOf,
} from "./problem.js"

const apiError = (problem: unknown) =>
  Object.assign(Object.create(ApiError.prototype) as ApiError, { problem })

describe("problemOf", () => {
  it("reads the type, the current revision and the violations", () => {
    const error = apiError({
      type: "draft_changed",
      title: "The draft changed since you read it.",
      status: 409,
      revision: 7,
      violations: [{ rule: "no_sections", detail: "The quiz has no sections" }],
    })

    expect(problemOf(error)).toMatchObject({
      type: "draft_changed",
      revision: 7,
      violations: [{ rule: "no_sections" }],
    })
    expect(isDraftChanged(error)).toBe(true)
  })

  it("is null for anything that is not an API problem", () => {
    expect(problemOf(new Error("x"))).toBeNull()
    expect(problemOf(apiError(undefined))).toBeNull()
    expect(isDraftChanged(new Error("x"))).toBe(false)
  })

  it.each([
    ["a string body", "Bad gateway"],
    ["an array", [{ type: "x", title: "y", status: 500 }]],
    ["a number", 502],
    ["no title", { type: "x", status: 500 }],
    ["a numeric type", { type: 5, title: "y", status: 500 }],
    ["a status that is text", { type: "x", title: "y", status: "500" }],
  ])("is null for %s instead of passing it through", (_name, body) => {
    expect(problemOf(apiError(body))).toBeNull()
    expect(describeProblem(apiError(body))).toBe(
      "Something went wrong. Try again.",
    )
  })

  it("drops violations and issues that do not have the text it reads", () => {
    const error = apiError({
      type: "x",
      title: "Refused",
      status: 422,
      revision: "7",
      violations: [{ rule: "a" }, 3],
      issues: "no",
    })

    expect(problemOf(error)).toEqual({
      type: "x",
      title: "Refused",
      status: 422,
    })
    expect(describeProblem(error)).toBe("Refused")
  })

  it("describes the most specific thing it has", () => {
    expect(
      describeProblem(
        apiError({
          type: "validation_failed",
          title: "Refused",
          status: 422,
          violations: [
            { rule: "figure_mismatch", detail: "It should be 40 cm²." },
            { rule: "invalid_formula", detail: "Bad formula" },
          ],
        }),
      ),
    ).toBe("It should be 40 cm². Bad formula")
    expect(
      describeProblem(
        apiError({
          type: "invalid_draft_group",
          title: "Bad group",
          status: 400,
          issues: [{ message: "an audio stimulus needs mediaFilename" }],
        }),
      ),
    ).toBe("an audio stimulus needs mediaFilename")
    expect(
      describeProblem(
        apiError({
          type: "slug_taken",
          title: "A quiz with this slug already exists.",
          status: 409,
        }),
      ),
    ).toBe("A quiz with this slug already exists.")
    expect(describeProblem(new Error("boom"))).toBe(
      "Something went wrong. Try again.",
    )
  })
})

describe("problemMessages", () => {
  it("gives one line for each violation and each issue, so a screen can list them", () => {
    expect(
      problemMessages(
        apiError({
          type: "validation_failed",
          title: "Refused",
          status: 422,
          violations: [
            { rule: "a", detail: "One." },
            { rule: "b", detail: "Two." },
          ],
        }),
      ),
    ).toEqual(["One.", "Two."])
    expect(
      problemMessages(
        apiError({
          type: "x",
          title: "Bad",
          status: 400,
          issues: [{ message: "Three." }],
        }),
      ),
    ).toEqual(["Three."])
    expect(
      problemMessages(apiError({ type: "x", title: "Bad", status: 400 })),
    ).toEqual(["Bad"])
    expect(problemMessages(new Error("boom"))).toEqual([
      "Something went wrong. Try again.",
    ])
  })
})
