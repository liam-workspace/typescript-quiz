import { describe, expect, it } from "vitest"
import {
  adminPaginationSchema,
  adminTestFilterSchema,
  type AdminAuditAction,
  type AdminQuestion,
} from "../src/admin-contract.js"
import { draftQuestionPatchSchema } from "../src/draft-contract.js"

const ID_A = "a0000000-0000-0000-0000-00000000000a"
const ID_B = "a0000000-0000-0000-0000-00000000000b"

describe("admin contracts", () => {
  it("accepts persisted and planned audit action values", () => {
    const actions: AdminAuditAction[] = [
      "attempt_detail_viewed",
      "draft_question_updated",
    ]
    expect(actions).toEqual(["attempt_detail_viewed", "draft_question_updated"])
  })

  it("accepts bounded pagination and optional catalogue filters", () => {
    expect(adminPaginationSchema.parse({ limit: 25, cursor: null })).toEqual({
      limit: 25,
      cursor: null,
    })
    expect(
      adminTestFilterSchema.parse({ status: "published", search: "math" }),
    ).toEqual({
      status: "published",
      search: "math",
    })
  })

  it("rejects malformed pagination and unknown filter properties", () => {
    expect(
      adminPaginationSchema.safeParse({ limit: 0, cursor: null }).success,
    ).toBe(false)
    expect(
      adminTestFilterSchema.safeParse({ status: "invalid", extra: true })
        .success,
    ).toBe(false)
  })

  it("accepts prompt and choice edits including correct-choice state", () => {
    const patch = {
      revision: 1,
      prompt: "Updated?",
      choices: [
        { id: ID_A, label: "A", isCorrect: false },
        { id: ID_B, label: "B", isCorrect: true },
      ],
    }

    expect(draftQuestionPatchSchema.parse(patch)).toEqual(patch)
  })

  it("still refuses an empty patch", () => {
    expect(draftQuestionPatchSchema.safeParse({ revision: 1 }).success).toBe(false)
    expect(draftQuestionPatchSchema.safeParse({}).success).toBe(false)
  })

  it("accepts choices without an id, to add one", () => {
    expect(
      draftQuestionPatchSchema.safeParse({
        revision: 1,
        choices: [
          { label: "A", isCorrect: true },
          { id: ID_B, label: "B", isCorrect: false },
        ],
      }).success,
    ).toBe(true)
  })

  it("requires the revision on a question patch", () => {
    expect(draftQuestionPatchSchema.safeParse({ prompt: "x" }).success).toBe(false)
    expect(draftQuestionPatchSchema.safeParse({ revision: 1, prompt: "x" }).success).toBe(true)
  })

  it("refuses a malformed choice id and a missing isCorrect", () => {
    expect(
      draftQuestionPatchSchema.safeParse({
        revision: 1,
        choices: [
          { id: "", label: "A", isCorrect: true },
          { id: ID_B, label: "B", isCorrect: false },
        ],
      }).success,
    ).toBe(false)
    expect(
      draftQuestionPatchSchema.safeParse({
        revision: 1,
        choices: [
          { id: ID_A, label: "A" },
          { id: ID_B, label: "B", isCorrect: false },
        ],
      }).success,
    ).toBe(false)
  })

  it("rejects unknown fields on the patch", () => {
    expect(
      draftQuestionPatchSchema.safeParse({ revision: 1, answerKey: ["a"] }).success,
    ).toBe(false)
    expect(
      draftQuestionPatchSchema.safeParse({ revision: 1, prompt: "valid", extra: true })
        .success,
    ).toBe(false)
  })

  it("requires at least two choices", () => {
    expect(
      draftQuestionPatchSchema.safeParse({
        revision: 1,
        choices: [{ id: ID_A, label: "A", isCorrect: true }],
      }).success,
    ).toBe(false)
  })

  it("rejects blank choice labels", () => {
    expect(
      draftQuestionPatchSchema.safeParse({
        revision: 1,
        choices: [
          { id: ID_A, label: "", isCorrect: true },
          { id: ID_B, label: "B", isCorrect: false },
        ],
      }).success,
    ).toBe(false)
  })

  it("includes correct-choice state in the admin question projection", () => {
    const question: AdminQuestion = {
      id: "question-1",
      prompt: "Pick one",
      choices: [{ id: "choice-a", label: "A", isCorrect: true }],
    }
    expect(question.choices[0]?.isCorrect).toBe(true)
  })
})
