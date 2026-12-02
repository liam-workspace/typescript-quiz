import type { Tool } from "@modelcontextprotocol/sdk/types.js"
import { z } from "zod"

/**
 * The API's own list limits (`adminPaginationSchema` in `@pp/common`: 1..100,
 * default 20). The gateway does not import `@pp/common` at run time; a test
 * pins this range to the schema so the two cannot drift.
 */
export const ADMIN_LIST_LIMIT = { minimum: 1, maximum: 100 } as const

export interface AdminTool {
  readonly name: string
  readonly description: string
  /** The key of the endpoint in docs/api/openapi.yaml (pinned by a test). */
  readonly contractPath: string
  readonly inputSchema: Tool["inputSchema"]
  readonly annotations: Tool["annotations"]
  readonly argumentNames: readonly string[]
  /** Validates the arguments (throws ZodError) and returns the API path. */
  pathFor(rawArguments: unknown): string
}

const READ_ONLY: Tool["annotations"] = {
  readOnlyHint: true,
  idempotentHint: true,
  openWorldHint: false,
}

const limit = z
  .number()
  .int()
  .min(ADMIN_LIST_LIMIT.minimum)
  .max(ADMIN_LIST_LIMIT.maximum)
  .optional()
const cursor = z.string().min(1).max(2_000).optional()
const search = z.string().trim().max(200).optional()
const id = z.uuid()

const limitProperty = {
  type: "integer",
  minimum: ADMIN_LIST_LIMIT.minimum,
  maximum: ADMIN_LIST_LIMIT.maximum,
  description: "Page size. The API default is 20.",
}
const cursorProperty = {
  type: "string",
  description: "nextCursor from the previous page.",
}
const searchProperty = { type: "string", maxLength: 200 }
const uuidProperty = { type: "string", format: "uuid" }

function withQuery(
  path: string,
  params: Record<string, string | number | undefined>,
): string {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      query.set(key, String(value))
    }
  }

  return query.size > 0 ? `${path}?${query}` : path
}

function defineTool<Shape extends z.ZodRawShape>(spec: {
  name: string
  description: string
  contractPath: string
  schema: z.ZodObject<Shape>
  properties: Record<string, object>
  required?: string[]
  path: (args: z.infer<z.ZodObject<Shape>>) => string
}): AdminTool {
  return {
    name: spec.name,
    description: spec.description,
    contractPath: spec.contractPath,
    inputSchema: {
      type: "object",
      properties: spec.properties,
      required: spec.required ?? [],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    argumentNames: Object.keys(spec.schema.shape),
    pathFor: (rawArguments) => spec.path(spec.schema.parse(rawArguments)),
  }
}

export const adminTools: readonly AdminTool[] = [
  defineTool({
    name: "get_admin_overview",
    description:
      "Counts of quizzes, attempts and learners, for orientation before drilling down.",
    contractPath: "/admin/overview",
    schema: z.strictObject({}),
    properties: {},
    path: () => "/api/admin/overview",
  }),
  defineTool({
    name: "list_quizzes",
    description:
      "List quizzes with their publication status (draft, published, archived). Page with cursor.",
    contractPath: "/admin/tests",
    schema: z.strictObject({
      limit,
      cursor,
      search,
      status: z.enum(["draft", "published", "archived"]).optional(),
    }),
    properties: {
      limit: limitProperty,
      cursor: cursorProperty,
      search: searchProperty,
      status: { type: "string", enum: ["draft", "published", "archived"] },
    },
    path: (a) =>
      withQuery("/api/admin/tests", {
        limit: a.limit,
        cursor: a.cursor,
        search: a.search,
        status: a.status,
      }),
  }),
  defineTool({
    name: "get_quiz",
    description: "A quiz with its sections and versions.",
    contractPath: "/admin/tests/{testId}",
    schema: z.strictObject({ testId: id }),
    properties: { testId: uuidProperty },
    required: ["testId"],
    path: (a) => `/api/admin/tests/${a.testId}`,
  }),
  defineTool({
    name: "export_quiz",
    description:
      "The full quiz document in the interchange format, answer key included. Defaults to the current published version; pass version for another.",
    contractPath: "/admin/tests/{testId}/export",
    schema: z.strictObject({
      testId: id,
      version: z.number().int().min(1).optional(),
    }),
    properties: {
      testId: uuidProperty,
      version: { type: "integer", minimum: 1 },
    },
    required: ["testId"],
    path: (a) =>
      withQuery(`/api/admin/tests/${a.testId}/export`, { version: a.version }),
  }),
  defineTool({
    name: "search_questions",
    description:
      "Search questions across quizzes, with their answer keys. Optionally limit to one quiz.",
    contractPath: "/admin/questions",
    schema: z.strictObject({ search, testId: id.optional(), limit, cursor }),
    properties: {
      search: searchProperty,
      testId: uuidProperty,
      limit: limitProperty,
      cursor: cursorProperty,
    },
    path: (a) =>
      withQuery("/api/admin/questions", {
        search: a.search,
        testId: a.testId,
        limit: a.limit,
        cursor: a.cursor,
      }),
  }),
  defineTool({
    name: "list_learners",
    description: "List learners who have signed in, with their level and activity.",
    contractPath: "/admin/learners",
    schema: z.strictObject({ search, limit, cursor }),
    properties: {
      search: searchProperty,
      limit: limitProperty,
      cursor: cursorProperty,
    },
    path: (a) =>
      withQuery("/api/admin/learners", {
        search: a.search,
        limit: a.limit,
        cursor: a.cursor,
      }),
  }),
  defineTool({
    name: "list_attempts",
    description:
      "List completed attempts with scores. Filter by quiz and/or learner. Page with cursor.",
    contractPath: "/admin/results",
    schema: z.strictObject({
      testId: id.optional(),
      learnerId: id.optional(),
      limit,
      cursor,
    }),
    properties: {
      testId: uuidProperty,
      learnerId: uuidProperty,
      limit: limitProperty,
      cursor: cursorProperty,
    },
    path: (a) =>
      withQuery("/api/admin/results", {
        testId: a.testId,
        learnerId: a.learnerId,
        limit: a.limit,
        cursor: a.cursor,
      }),
  }),
  defineTool({
    name: "get_attempt",
    description:
      "One completed attempt with the learner's answers. Reading it is recorded in the audit log.",
    contractPath: "/admin/results/attempts/{id}",
    schema: z.strictObject({ attemptId: id }),
    properties: { attemptId: uuidProperty },
    required: ["attemptId"],
    path: (a) => `/api/admin/results/attempts/${a.attemptId}`,
  }),
  defineTool({
    name: "get_result_rollups",
    description:
      "Score and timing rollups per quiz. Optionally limit to one quiz.",
    contractPath: "/admin/results/rollups",
    schema: z.strictObject({ testId: id.optional(), limit }),
    properties: { testId: uuidProperty, limit: limitProperty },
    path: (a) =>
      withQuery("/api/admin/results/rollups", {
        testId: a.testId,
        limit: a.limit,
      }),
  }),
]
