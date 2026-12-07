import { describe, expect, it } from "vitest"
import {
  addGroupSchema,
  addQuestionSchema,
  addSectionSchema,
  createQuizSchema,
  patchDraftSchema,
  reorderSchema,
  revisionQuerySchema,
  slugify,
  updateGroupSchema,
  updateQuestionSchema,
  updateSectionSchema,
  uploadTicketRequestSchema,
} from "../src/index.js"

const ID = "e0000000-0000-0000-0000-000000000001"
const choices = [
  { label: "yes", isCorrect: true },
  { label: "no", isCorrect: false },
]

describe("slugify and create", () => {
  it("makes a url-safe slug", () => {
    expect(slugify("Practice Test 4!")).toBe("practice-test-4")
    expect(slugify("  Café  Déjà vu ")).toBe("cafe-deja-vu")
    expect(slugify("数学")).toBe("")
    expect(slugify("a".repeat(120))).toHaveLength(80)
  })

  it("requires a title and refuses unknown keys", () => {
    expect(createQuizSchema.safeParse({ title: "  " }).success).toBe(false)
    expect(createQuizSchema.safeParse({ title: "T", level: null }).success).toBe(true)
    expect(createQuizSchema.safeParse({ title: "T", id: ID }).success).toBe(false)
    expect(createQuizSchema.safeParse({ title: "T", slug: "Bad Slug" }).success).toBe(false)
  })
})

describe("revision on every change", () => {
  it("patchDraft needs a revision and one field", () => {
    expect(patchDraftSchema.safeParse({ title: "x" }).success).toBe(false)
    expect(patchDraftSchema.safeParse({ revision: 1 }).success).toBe(false)
    expect(patchDraftSchema.safeParse({ revision: 0, title: "x" }).success).toBe(false)
    expect(patchDraftSchema.safeParse({ revision: 2, level: null }).success).toBe(true)
  })

  it("revisionQuery reads a positive integer string", () => {
    expect(revisionQuerySchema.parse({ revision: "7" })).toEqual({ revision: 7 })
    for (const bad of ["0", "x", "3.5", "", "-1", "99999999999"]) {
      expect(revisionQuerySchema.safeParse({ revision: bad }).success, bad).toBe(false)
    }
    expect(revisionQuerySchema.safeParse({}).success).toBe(false)
  })
})

describe("sections and groups", () => {
  const section = { revision: 1, title: "Geo", type: "geometry", durationSeconds: 600, navigation: "free", allowAnswerChange: true }

  it("adds a geometry section; playback and instructions are optional", () => {
    expect(addSectionSchema.safeParse(section).success).toBe(true)
    expect(addSectionSchema.safeParse({ ...section, durationSeconds: 0 }).success).toBe(false)
    expect(addSectionSchema.safeParse({ ...section, type: "art" }).success).toBe(false)
  })

  it("updates a section partially but not with nothing", () => {
    expect(updateSectionSchema.safeParse({ revision: 3, title: "New" }).success).toBe(true)
    expect(updateSectionSchema.safeParse({ revision: 3, playback: null }).success).toBe(true)
    expect(updateSectionSchema.safeParse({ revision: 3 }).success).toBe(false)
  })

  it("a group names its section; removing a stimulus is an explicit null", () => {
    expect(addGroupSchema.safeParse({ revision: 1, sectionId: ID }).success).toBe(true)
    expect(addGroupSchema.safeParse({ revision: 1 }).success).toBe(false)
    expect(updateGroupSchema.safeParse({ revision: 1, stimulus: null }).success).toBe(true)
    expect(updateGroupSchema.safeParse({ revision: 1 }).success).toBe(false)
  })

  it("refuses a stimulus the table would refuse, with a readable message", () => {
    const bad = (stimulus: object) => addGroupSchema.safeParse({ revision: 1, sectionId: ID, stimulus })

    expect(bad({ type: "audio" }).success).toBe(false)
    expect(bad({ type: "passage" }).success).toBe(false)
    expect(bad({ type: "passage", bodyText: "x", mediaFilename: "a.mp3" }).success).toBe(false)
    expect(bad({ type: "mixed", bodyText: "x" }).success).toBe(false)
    expect(bad({ type: "image" }).success).toBe(false)
    expect(bad({ type: "image", imageSvg: "<svg></svg>" }).success).toBe(true)
    expect(bad({ type: "audio", mediaFilename: "a.mp3", maxPlays: 1 }).success).toBe(true)
    expect(JSON.stringify(bad({ type: "audio" }).error?.issues)).toContain("an audio stimulus needs mediaFilename")
  })
})

describe("questions", () => {
  const base = { revision: 2, groupId: ID, prompt: "Q?", type: "single_choice", points: 1, choices }

  it("adds a question; questionKey and figure are optional", () => {
    expect(addQuestionSchema.safeParse(base).success).toBe(true)
    expect(addQuestionSchema.safeParse({ ...base, figure: { kind: "rect", w: 1, h: 1 } }).success).toBe(true)
  })

  it("leaves figure checking to figureProblem, so a bad figure still parses here", () => {
    expect(addQuestionSchema.safeParse({ ...base, figure: { kind: "rect", w: 0, h: 1 } }).success).toBe(true)
  })

  it("keeps the trimmed, non-blank, 2000-character label limit on updated choices", () => {
    const withLabel = (label: string) =>
      updateQuestionSchema.safeParse({
        revision: 2,
        choices: [{ label, isCorrect: true }, { label: "no", isCorrect: false }],
      }).success

    expect(withLabel("   ")).toBe(false)
    expect(withLabel("a".repeat(2001))).toBe(false)
    expect(withLabel("a".repeat(2000))).toBe(true)
  })

  it("keeps the choice rules", () => {
    expect(addQuestionSchema.safeParse({ ...base, choices: [choices[0]] }).success).toBe(false)
    expect(
      addQuestionSchema.safeParse({ ...base, choices: [choices[0], choices[0]] }).success,
    ).toBe(false)
  })

  it("update replaces the choice list, with ids optional, and never changes the key", () => {
    expect(
      updateQuestionSchema.safeParse({
        revision: 2,
        choices: [{ id: ID, label: "yes", isCorrect: true }, { label: "new", isCorrect: false }],
      }).success,
    ).toBe(true)
    expect(updateQuestionSchema.safeParse({ revision: 2, questionKey: "x", prompt: "p" }).success).toBe(false)
    expect(updateQuestionSchema.safeParse({ revision: 2, figure: null }).success).toBe(true)
    expect(updateQuestionSchema.safeParse({ revision: 2 }).success).toBe(false)
  })
})

describe("reorder and upload tickets", () => {
  it("needs something to reorder", () => {
    expect(reorderSchema.safeParse({ revision: 1 }).success).toBe(false)
    expect(reorderSchema.safeParse({ revision: 1, sections: [ID] }).success).toBe(true)
    expect(reorderSchema.safeParse({ revision: 1, questions: { [ID]: [ID] } }).success).toBe(true)
    expect(reorderSchema.safeParse({ revision: 1, questions: { nope: [ID] } }).success).toBe(false)
  })

  it("a ticket request binds a kind to a matching MIME type", () => {
    expect(uploadTicketRequestSchema.safeParse({ kind: "audio", mimeType: "audio/mpeg" }).success).toBe(true)
    expect(uploadTicketRequestSchema.safeParse({ kind: "audio", mimeType: "image/png" }).success).toBe(false)
    expect(uploadTicketRequestSchema.safeParse({ kind: "image", mimeType: "image/gif" }).success).toBe(false)
  })
})
