import { describe, expect, it } from "vitest"
import { ApiError } from "./api-client.js"
import { describeMathError } from "./math-errors.js"

const problem = (type: string, title = "Server title", status = 409) =>
  new ApiError({ type, title, status }, status)

describe("describeMathError", () => {
  it.each([
    [
      "invalid_candidate_transition",
      "This question was already decided. Reload the list.",
    ],
    ["quiz_exists", "A quiz with this title already exists."],
    [
      "invalid_candidate_selection",
      "One of these questions changed or is already in a quiz. Reload the list.",
    ],
    ["math_candidate_not_found", "That question isn't here any more."],
  ])("explains %s", (type, text) => {
    expect(describeMathError(problem(type))).toBe(text)
  })

  it("falls back to the server's title, then to a plain sentence", () => {
    expect(
      describeMathError(
        problem(
          "invalid_math_request",
          "The math request failed validation.",
          400,
        ),
      ),
    ).toBe("The math request failed validation.")
    expect(describeMathError(new Error("boom"))).toBe(
      "Something went wrong. Try again.",
    )
    expect(describeMathError("x")).toBe("Something went wrong. Try again.")
  })
})
