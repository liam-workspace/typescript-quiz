import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
// Relative imports on purpose: the gateway has no run-time dependency on @pp/common; only these pins read it.
import {
  MEDIA_MIME_TYPES,
  addGroupSchema,
  idSchema,
  reorderSchema,
  stimulusIssues,
  uploadTicketRequestSchema,
} from "../../../common/src/draft-contract.js"
import { figureSchema } from "../../../common/src/figure.js"
import { ZodError } from "zod"
import { ADMIN_LIST_LIMIT, ID_PATTERN, adminTools, id } from "./admin-tools.js"
import { adminWriteTools, figureArgument } from "./admin-write-tools.js"

const V = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const T = "9b2d1f4e-7a53-4c18-8e60-5d1b3a7c2f90"
const sampleTicket = "5a1e4c3b-2d7f-4b8a-9c6e-1f0a2b3c4d5e"
const byName = (name: string) =>
  adminWriteTools.find((tool) => tool.name === name)!
const spec = readFileSync(
  new URL("../../../../docs/api/openapi.yaml", import.meta.url),
  "utf8",
)

/** The operation `method` exists under `contractPath` in the contract. */
function documented(contractPath: string, method: string): boolean {
  const start = spec.indexOf(`\n  ${contractPath}:\n`)

  if (start === -1) {
    return false
  }

  const rest = spec.slice(start + 1)
  const end = rest.slice(1).search(/\n {2}\/\S*:\n|\ncomponents:/u)
  const block = end === -1 ? rest : rest.slice(0, end + 1)

  return block.includes(`\n    ${method.toLowerCase()}:\n`)
}

describe("lifecycle tools", () => {
  it("maps each tool to its endpoint, method and body", () => {
    const cases: Array<[string, Record<string, unknown>, unknown]> = [
      [
        "create_quiz",
        { title: "Quiz", level: "primary-step-1" },
        {
          method: "POST",
          path: "/api/admin/tests",
          body: { title: "Quiz", level: "primary-step-1" },
        },
      ],
      [
        "update_draft",
        { versionId: V, revision: 3, title: "New" },
        {
          method: "PATCH",
          path: `/api/admin/drafts/${V}`,
          body: { revision: 3, title: "New" },
        },
      ],
      [
        "revise_quiz",
        { testId: T },
        { method: "POST", path: `/api/admin/tests/${T}/draft` },
      ],
      [
        "delete_draft",
        { testId: T, revision: 4 },
        { method: "DELETE", path: `/api/admin/tests/${T}/draft?revision=4` },
      ],
      [
        "delete_quiz",
        { testId: T },
        { method: "DELETE", path: `/api/admin/tests/${T}` },
      ],
      [
        "archive_quiz",
        { testId: T },
        { method: "PUT", path: `/api/admin/tests/${T}/archive` },
      ],
      [
        "unarchive_quiz",
        { testId: T },
        { method: "DELETE", path: `/api/admin/tests/${T}/archive` },
      ],
      [
        "import_quiz",
        { document: { title: "A", slug: "a", sections: [] } },
        {
          method: "POST",
          path: "/api/admin/tests/import",
          body: { title: "A", slug: "a", sections: [] },
        },
      ],
      [
        "validate_draft",
        { versionId: V },
        { method: "GET", path: `/api/admin/drafts/${V}/validation` },
      ],
      [
        "publish_quiz",
        { testId: T, revision: 5 },
        {
          method: "POST",
          path: `/api/admin/tests/${T}/publish`,
          body: { revision: 5 },
        },
      ],
    ]

    for (const [name, args, call] of cases) {
      expect(byName(name).requestFor(args), name).toEqual(call)
    }
  })

  it("destructive tools are exactly publish, delete and archive; reads are read-only", () => {
    const destructive = adminWriteTools
      .filter((t) => t.annotations?.destructiveHint === true)
      .map((t) => t.name)

    expect(destructive.sort()).toEqual(
      [
        "archive_quiz",
        "delete_draft",
        "delete_quiz",
        "publish_quiz",
        "remove_question",
        "remove_question_group",
        "remove_section",
      ].sort(),
    )
    for (const name of ["get_version", "validate_draft"]) {
      expect(byName(name).annotations?.readOnlyHint, name).toBe(true)
    }
    for (const name of [
      "create_quiz",
      "update_draft",
      "revise_quiz",
      "unarchive_quiz",
      "import_quiz",
    ]) {
      expect(byName(name).annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: false,
      })
    }
  })

  it("states idempotency: reads, archive, unarchive, edits in place and reorder are idempotent, the rest are not", () => {
    const idempotent = adminWriteTools
      .filter((t) => t.annotations?.idempotentHint === true)
      .map((t) => t.name)

    expect(idempotent.sort()).toEqual([
      "archive_quiz",
      "get_media_upload",
      "get_version",
      "list_media",
      "reorder_draft",
      "unarchive_quiz",
      "update_question",
      "update_question_group",
      "update_section",
      "validate_draft",
    ])
  })

  it("documents exactly the arguments the validator accepts, and nothing else", () => {
    for (const tool of adminWriteTools) {
      expect(
        Object.keys(tool.inputSchema.properties ?? {}).sort(),
        tool.name,
      ).toEqual([...tool.argumentNames].sort())
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false)
    }
  })

  it("every tool cites a documented operation: the path exists and has that method", () => {
    for (const tool of adminWriteTools) {
      expect(tool.contractPath.startsWith("/admin/"), tool.name).toBe(true)
      expect(
        documented(tool.contractPath, tool.method),
        `${tool.name} ${tool.method} ${tool.contractPath}`,
      ).toBe(true)
    }
  })

  it.each([
    ["update_draft", { versionId: V, title: "no revision" }],
    ["update_draft", { versionId: V, revision: 1 }],
    ["update_draft", { versionId: "../me", revision: 1, title: "x" }],
    ["update_draft", { versionId: V, revision: 0, title: "x" }],
    [
      "update_draft",
      { versionId: V, revision: 1, title: "x", path: "/api/me" },
    ],
    ["delete_draft", { testId: T }],
    ["delete_draft", { testId: `${T}/draft`, revision: 1 }],
    ["delete_quiz", { testId: `${T}?x=1` }],
    ["publish_quiz", { testId: T }],
    ["publish_quiz", { testId: T, revision: 1.5 }],
    ["create_quiz", { title: "" }],
    ["create_quiz", { title: "x", slug: "Bad Slug" }],
    ["import_quiz", { document: "text" }],
    ["import_quiz", {}],
    ["validate_draft", { versionId: `${V}%2f..` }],
  ])("refuses %s %j before building a request", (name, args) => {
    expect(() => byName(name).requestFor(args)).toThrow(ZodError)
  })
})

const S = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
const G = "a3bb189e-8bf9-3888-9912-ace4e6543002"
const Q = "c9bf9e57-1685-4c89-bafb-ff5af830be8a"
const choices = [
  { label: "40 cm²", isCorrect: true },
  { label: "13 cm²", isCorrect: false },
]

describe("content tools", () => {
  it("maps each tool, keeping the path ids out of the body", () => {
    const cases: Array<[string, Record<string, unknown>, unknown]> = [
      [
        "add_section",
        {
          versionId: V,
          revision: 1,
          title: "Geo",
          type: "geometry",
          durationSeconds: 600,
          navigation: "free",
          allowAnswerChange: true,
        },
        {
          method: "POST",
          path: `/api/admin/drafts/${V}/sections`,
          body: {
            revision: 1,
            title: "Geo",
            type: "geometry",
            durationSeconds: 600,
            navigation: "free",
            allowAnswerChange: true,
          },
        },
      ],
      [
        "update_section",
        { versionId: V, sectionId: S, revision: 2, playback: null },
        {
          method: "PATCH",
          path: `/api/admin/drafts/${V}/sections/${S}`,
          body: { revision: 2, playback: null },
        },
      ],
      [
        "remove_section",
        { versionId: V, sectionId: S, revision: 2 },
        {
          method: "DELETE",
          path: `/api/admin/drafts/${V}/sections/${S}?revision=2`,
        },
      ],
      [
        "add_question_group",
        {
          versionId: V,
          revision: 3,
          sectionId: S,
          stimulus: { type: "passage", bodyText: "Text" },
        },
        {
          method: "POST",
          path: `/api/admin/drafts/${V}/groups`,
          body: {
            revision: 3,
            sectionId: S,
            stimulus: { type: "passage", bodyText: "Text" },
          },
        },
      ],
      [
        "update_question_group",
        { versionId: V, groupId: G, revision: 3, stimulus: null },
        {
          method: "PATCH",
          path: `/api/admin/drafts/${V}/groups/${G}`,
          body: { revision: 3, stimulus: null },
        },
      ],
      [
        "remove_question_group",
        { versionId: V, groupId: G, revision: 3 },
        {
          method: "DELETE",
          path: `/api/admin/drafts/${V}/groups/${G}?revision=3`,
        },
      ],
      [
        "add_question",
        {
          versionId: V,
          revision: 4,
          groupId: G,
          prompt: "What is the area of this rectangle?",
          type: "single_choice",
          points: 1,
          choices,
          figure: { kind: "rect", w: 8, h: 5 },
        },
        {
          method: "POST",
          path: `/api/admin/drafts/${V}/questions`,
          body: {
            revision: 4,
            groupId: G,
            prompt: "What is the area of this rectangle?",
            type: "single_choice",
            points: 1,
            choices,
            figure: { kind: "rect", w: 8, h: 5 },
          },
        },
      ],
      [
        "update_question",
        { versionId: V, questionId: Q, revision: 5, figure: null, points: 2 },
        {
          method: "PATCH",
          path: `/api/admin/drafts/${V}/questions/${Q}`,
          body: { revision: 5, figure: null, points: 2 },
        },
      ],
      [
        "remove_question",
        { versionId: V, questionId: Q, revision: 5 },
        {
          method: "DELETE",
          path: `/api/admin/drafts/${V}/questions/${Q}?revision=5`,
        },
      ],
      [
        "reorder_draft",
        { versionId: V, revision: 6, questions: { [G]: [Q] } },
        {
          method: "PUT",
          path: `/api/admin/drafts/${V}/order`,
          body: { revision: 6, questions: { [G]: [Q] } },
        },
      ],
    ]

    for (const [name, args, call] of cases) {
      expect(byName(name).requestFor(args), name).toEqual(call)
    }
  })

  it("remove tools are destructive; the others write without being destructive", () => {
    for (const name of [
      "remove_section",
      "remove_question_group",
      "remove_question",
    ]) {
      expect(byName(name).annotations, name).toMatchObject({
        readOnlyHint: false,
        destructiveHint: true,
      })
    }
    for (const name of [
      "add_section",
      "update_section",
      "add_question_group",
      "update_question_group",
      "add_question",
      "update_question",
      "reorder_draft",
    ]) {
      expect(byName(name).annotations, name).toMatchObject({
        readOnlyHint: false,
        destructiveHint: false,
      })
    }
  })

  it("the figure argument accepts and refuses exactly what the shared schema does", () => {
    const samples: unknown[] = [
      { kind: "rect", w: 8, h: 5 },
      { kind: "rect", w: 0, h: 5 },
      { kind: "rect", w: 0.000001, h: 5 },
      { kind: "rect", w: 0.00001, h: 100_000 },
      { kind: "rect", w: 5, h: 100_001 },
      { kind: "rect", w: "8", h: 5 },
      { kind: "rect", w: 8, h: 5, unit: "cm" },
      { kind: "triangle", a: 50, b: 60 },
      { kind: "triangle", a: 90, b: 90 },
      { kind: "triangle", a: 179.9, b: 0.05 },
      { kind: "circle", r: 6 },
      { kind: "circle", r: -1 },
      { kind: "angle", deg: 40 },
      { kind: "angle", deg: "?" },
      { kind: "angle", deg: 180 },
      { kind: "angle", deg: 0 },
      { kind: "hexagon", r: 1 },
      null,
      "rect",
      7,
    ]

    for (const sample of samples) {
      expect(
        figureArgument.safeParse(sample).success,
        JSON.stringify(sample),
      ).toBe(figureSchema.safeParse(sample).success)
    }
  })

  it("a figure goes through add_question and update_question; a bad one is refused before any request", () => {
    expect(() =>
      byName("add_question").requestFor({
        versionId: V,
        revision: 1,
        groupId: G,
        prompt: "p",
        type: "single_choice",
        points: 1,
        choices,
        figure: { kind: "rect", w: 0, h: 1 },
      }),
    ).toThrow(ZodError)
    expect(() =>
      byName("update_question").requestFor({
        versionId: V,
        questionId: Q,
        revision: 1,
        figure: { kind: "triangle", a: 100, b: 100 },
      }),
    ).toThrow(ZodError)
    expect(
      byName("update_question").requestFor({
        versionId: V,
        questionId: Q,
        revision: 1,
        figure: { kind: "circle", r: 6 },
      }),
    ).toMatchObject({ body: { figure: { kind: "circle", r: 6 } } })
  })

  it.each([
    [
      "add_section",
      {
        versionId: V,
        revision: 1,
        title: "x",
        type: "art",
        durationSeconds: 60,
        navigation: "free",
        allowAnswerChange: true,
      },
    ],
    [
      "add_section",
      {
        versionId: V,
        revision: 1,
        title: "x",
        type: "math",
        durationSeconds: 0,
        navigation: "free",
        allowAnswerChange: true,
      },
    ],
    ["update_section", { versionId: V, sectionId: S, revision: 1 }],
    ["remove_section", { versionId: V, sectionId: "../x", revision: 1 }],
    [
      "add_question_group",
      { versionId: V, revision: 1, sectionId: S, stimulus: { type: "audio" } },
    ],
    ["update_question_group", { versionId: V, groupId: G, revision: 1 }],
    [
      "add_question",
      {
        versionId: V,
        revision: 1,
        groupId: G,
        prompt: "p",
        type: "single_choice",
        points: 1,
        choices: [choices[0]],
      },
    ],
    [
      "add_question",
      {
        versionId: V,
        revision: 1,
        groupId: G,
        prompt: "p",
        type: "single_choice",
        points: 1,
        choices: [choices[0], choices[0]],
      },
    ],
    [
      "add_question",
      {
        versionId: V,
        revision: 1,
        groupId: G,
        prompt: "p",
        type: "single_choice",
        points: 1,
        choices: [{ id: Q, ...choices[0] }, choices[1]],
      },
    ],
    [
      "add_question",
      {
        versionId: V,
        groupId: G,
        prompt: "p",
        type: "single_choice",
        points: 1,
        choices,
      },
    ],
    ["update_question", { versionId: V, questionId: Q, revision: 1 }],
    [
      "update_question",
      { versionId: V, questionId: Q, revision: 1, questionKey: "q9" },
    ],
    ["remove_question", { versionId: V, questionId: `${Q}/..`, revision: 1 }],
    ["reorder_draft", { versionId: V, revision: 1 }],
    ["reorder_draft", { versionId: V, revision: 1, questions: { nope: [Q] } }],
  ])("refuses %s %j", (name, args) => {
    expect(() => byName(name).requestFor(args)).toThrow(ZodError)
  })
})

const accepts = (call: () => unknown): boolean => {
  try {
    call()

    return true
  } catch {
    return false
  }
}

describe("copied rules stay equal to the shared schemas", () => {
  const stimuli: unknown[] = [
    { type: "passage", bodyText: "Text" },
    { type: "passage" },
    { type: "passage", bodyText: "T", mediaFilename: "a.mp3" },
    { type: "audio", mediaFilename: "a.mp3" },
    { type: "audio" },
    { type: "audio", bodyText: "T" },
    { type: "image", mediaFilename: "a.png" },
    { type: "image", imageSvg: "<svg></svg>" },
    { type: "image" },
    { type: "mixed", bodyText: "T", mediaFilename: "a.mp3" },
    { type: "mixed", bodyText: "T" },
    { type: "mixed", mediaFilename: "a.mp3" },
    { type: "video" },
    { type: "audio", mediaFilename: "a.mp3", maxPlays: 0 },
  ]

  it("a stimulus gets the same verdict from add_question_group and addGroupSchema", () => {
    for (const stimulus of stimuli) {
      const accepted = accepts(() =>
        byName("add_question_group").requestFor({
          versionId: V,
          revision: 1,
          sectionId: S,
          stimulus,
        }),
      )

      expect(accepted, JSON.stringify(stimulus)).toBe(
        addGroupSchema.safeParse({ revision: 1, sectionId: S, stimulus })
          .success,
      )
    }
  })

  it("update_question_group agrees too, and stimulusIssues is what the shared schema applies", () => {
    for (const stimulus of stimuli) {
      const accepted = accepts(() =>
        byName("update_question_group").requestFor({
          versionId: V,
          groupId: G,
          revision: 1,
          stimulus,
        }),
      )

      expect(accepted, JSON.stringify(stimulus)).toBe(
        addGroupSchema.safeParse({ revision: 1, sectionId: S, stimulus })
          .success,
      )
    }

    expect(stimulusIssues({ type: "audio" })).toHaveLength(1)
  })

  it("the reorder caps equal reorderSchema", () => {
    const ids = (n: number) => Array.from({ length: n }, () => Q)
    const orders: Array<Record<string, unknown>> = [
      { sections: ids(100) },
      { sections: ids(101) },
      { groups: { [S]: ids(200) } },
      { groups: { [S]: ids(201) } },
      { questions: { [G]: ids(500) } },
      { questions: { [G]: ids(501) } },
    ]

    for (const order of orders) {
      const accepted = accepts(() =>
        byName("reorder_draft").requestFor({
          versionId: V,
          revision: 1,
          ...order,
        }),
      )

      expect(accepted, Object.keys(order).join()).toBe(
        reorderSchema.safeParse({ revision: 1, ...order }).success,
      )
    }
  })

  it("the formula bound equals the one renderFormula enforces", () => {
    const source = readFileSync(
      new URL("../../../db/src/formula.ts", import.meta.url),
      "utf8",
    )
    const bound = Number(/tex\.length > (\d+)/u.exec(source)?.[1])
    const call = (tex: string) => () =>
      byName("add_question").requestFor({
        versionId: V,
        revision: 1,
        groupId: G,
        prompt: "p",
        type: "single_choice",
        points: 1,
        choices,
        promptBlocks: [{ kind: "math", tex, display: false }],
      })

    expect(call("x".repeat(bound))).not.toThrow()
    expect(call("x".repeat(bound + 1))).toThrow(ZodError)
  })
})

describe("path ids", () => {
  const seeded = "a0000000-0000-0000-0000-000000000001"

  it("accepts a non-RFC-4122 hex id, as the server does, and refuses malformed ones", () => {
    expect(
      byName("get_version").requestFor({ versionId: seeded }),
    ).toMatchObject({ path: `/api/admin/versions/${seeded}` })
    expect(
      byName("remove_section").requestFor({
        versionId: seeded,
        sectionId: seeded,
        revision: 1,
      }),
    ).toMatchObject({ method: "DELETE" })
    expect(
      byName("revise_quiz").requestFor({ testId: seeded.toUpperCase() }),
    ).toMatchObject({ method: "POST" })
    for (const bad of [
      "a0000000-0000-0000-0000-00000000000",
      "a0000000-0000-0000-0000-00000000000g",
      `${seeded}/..`,
      `${seeded}?x=1`,
      "",
    ]) {
      expect(
        () => byName("get_version").requestFor({ versionId: bad }),
        bad,
      ).toThrow(ZodError)
    }
  })
})

describe("media tools and the whole list", () => {
  it("maps the media tools", () => {
    expect(
      byName("list_media").requestFor({
        kind: "audio",
        search: "farm",
        limit: 10,
        cursor: "c",
      }),
    ).toEqual({
      method: "GET",
      path: "/api/admin/media?kind=audio&search=farm&limit=10&cursor=c",
    })
    expect(byName("list_media").requestFor({})).toEqual({
      method: "GET",
      path: "/api/admin/media",
    })
    expect(
      byName("create_media_upload").requestFor({
        kind: "audio",
        mimeType: "audio/mpeg",
      }),
    ).toEqual({
      method: "POST",
      path: "/api/admin/media/upload-tickets",
      body: { kind: "audio", mimeType: "audio/mpeg" },
    })
    expect(
      byName("get_media_upload").requestFor({ ticketId: sampleTicket }),
    ).toEqual({
      method: "GET",
      path: `/api/admin/media/upload-tickets/${sampleTicket}`,
    })
  })

  it("refuses a MIME type that does not match the kind, a bad limit and a bad ticket id", () => {
    expect(() =>
      byName("create_media_upload").requestFor({
        kind: "audio",
        mimeType: "image/png",
      }),
    ).toThrow(ZodError)
    expect(() =>
      byName("create_media_upload").requestFor({
        kind: "image",
        mimeType: "image/gif",
      }),
    ).toThrow(ZodError)
    expect(() =>
      byName("create_media_upload").requestFor({
        kind: "image",
        mimeType: "image/svg+xml",
      }),
    ).toThrow(ZodError)
    expect(() =>
      byName("create_media_upload").requestFor({
        kind: "image",
        mimeType: "image/png",
        extra: 1,
      }),
    ).toThrow(ZodError)
    expect(() => byName("list_media").requestFor({ limit: 101 })).toThrow(
      ZodError,
    )
    expect(() => byName("list_media").requestFor({ limit: 0 })).toThrow(
      ZodError,
    )
    expect(() => byName("list_media").requestFor({ kind: "video" })).toThrow(
      ZodError,
    )
    expect(() =>
      byName("get_media_upload").requestFor({ ticketId: "../x" }),
    ).toThrow(ZodError)
    expect(() =>
      byName("get_media_upload").requestFor({ ticketId: `${sampleTicket}/..` }),
    ).toThrow(ZodError)
  })

  it("the ticket tool tells Claude both ways to send the file and that the token is shown once", () => {
    const text = byName("create_media_upload").description

    expect(text).toContain("curl")
    expect(text).toContain("browserUrl")
    expect(text).toContain("once")
    expect(byName("create_media_upload").annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
    })
    for (const name of ["list_media", "get_media_upload"]) {
      expect(byName(name).annotations, name).toMatchObject({
        readOnlyHint: true,
        idempotentHint: true,
      })
    }
  })

  it("lists every write tool once, with a unique name that does not collide with a read tool", () => {
    const names = [...adminTools, ...adminWriteTools].map((t) => t.name)

    expect(new Set(names).size).toBe(names.length)
    expect(adminWriteTools.map((t) => t.name)).toEqual([
      "get_version",
      "create_quiz",
      "update_draft",
      "revise_quiz",
      "delete_draft",
      "delete_quiz",
      "archive_quiz",
      "unarchive_quiz",
      "import_quiz",
      "validate_draft",
      "publish_quiz",
      "add_section",
      "update_section",
      "remove_section",
      "add_question_group",
      "update_question_group",
      "remove_question_group",
      "add_question",
      "update_question",
      "remove_question",
      "reorder_draft",
      "list_media",
      "create_media_upload",
      "get_media_upload",
    ])
  })

  it("every tool's sample arguments are valid, so the server tests can use them", () => {
    for (const tool of adminWriteTools) {
      expect(
        () => tool.requestFor(tool.sampleArguments),
        tool.name,
      ).not.toThrow()
    }
  })

  it("the list limit is the API's", () => {
    expect(byName("list_media").inputSchema.properties?.limit).toMatchObject({
      type: "integer",
      minimum: ADMIN_LIST_LIMIT.minimum,
      maximum: ADMIN_LIST_LIMIT.maximum,
    })
  })

  it("the ticket MIME types and kinds are the server's", () => {
    const advertised = (
      byName("create_media_upload").inputSchema.properties as Record<
        string,
        { enum: string[] }
      >
    ).mimeType.enum

    expect(advertised).toEqual([...MEDIA_MIME_TYPES])
    for (const mimeType of [
      "audio/mpeg",
      "audio/wav",
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/gif",
      "image/svg+xml",
      "audio/ogg",
      "video/mp4",
    ]) {
      for (const kind of ["audio", "image", "video"]) {
        const server = uploadTicketRequestSchema.safeParse({
          kind,
          mimeType,
        }).success
        const gateway = byName("create_media_upload").requestFor.bind(null, {
          kind,
          mimeType,
        })

        if (server) {
          expect(gateway, `${kind} ${mimeType}`).not.toThrow()
        } else {
          expect(gateway, `${kind} ${mimeType}`).toThrow(ZodError)
        }
      }
    }
  })
})

describe("the advertised id schema", () => {
  it("is the accepted pattern, not a stricter format", () => {
    const advertised = byName("get_version").inputSchema.properties
      ?.versionId as Record<string, unknown>
    const pattern = new RegExp(String(advertised.pattern), "u")

    expect(advertised.format).toBeUndefined()
    expect(advertised.pattern).toBe(ID_PATTERN)
    for (const value of [
      "a0000000-0000-0000-0000-000000000001",
      "A0000000-0000-0000-0000-00000000000F",
      "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
      "a0000000-0000-0000-0000-00000000000",
      "a0000000-0000-0000-0000-00000000000g",
      "a0000000-0000-0000-0000-000000000001\n",
      "x",
    ]) {
      expect(pattern.test(value), value).toBe(idSchema.safeParse(value).success)
      expect(id.safeParse(value).success, value).toBe(
        idSchema.safeParse(value).success,
      )
    }
  })
})
