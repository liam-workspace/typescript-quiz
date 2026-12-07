import { z } from "zod"
import {
  DESTRUCTIVE,
  WRITE,
  defineTool,
  uuidProperty,
  type AdminTool,
} from "./admin-tools.js"

const id = z.uuid()
const level = z.enum(["primary-step-1", "primary-step-2"])
const levelProperty = {
  type: "string",
  enum: ["primary-step-1", "primary-step-2"],
}
const title = z.string().trim().min(1).max(200)
const revision = z.number().int().min(1).max(2_147_483_647)
const revisionProperty = {
  type: "integer",
  minimum: 1,
  maximum: 2_147_483_647,
  description:
    "The draft revision you last read (get_version, or the revision returned by your previous change). If the draft moved on, the call fails with draft_changed and the current revision: read it again, then retry.",
}
const SAMPLE_V = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const SAMPLE_T = "9b2d1f4e-7a53-4c18-8e60-5d1b3a7c2f90"
const strip = (
  args: Record<string, unknown>,
  ...drop: readonly string[]
): Record<string, unknown> =>
  Object.fromEntries(Object.entries(args).filter(([key]) => !drop.includes(key)))

export const adminWriteTools: readonly AdminTool[] = [
  defineTool({
    name: "get_version",
    description:
      "One version of a quiz with every id (sections, groups, questions, choices), the answer key, figures, worked solutions and the draft's current revision. Read it before editing a draft: every change needs the revision it returns.",
    contractPath: "/admin/versions/{versionId}",
    schema: z.strictObject({ versionId: id }),
    properties: { versionId: uuidProperty },
    required: ["versionId"],
    sample: { versionId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301" },
    path: (a) => `/api/admin/versions/${a.versionId}`,
  }),
  defineTool({
    name: "create_quiz",
    description:
      "Create a new quiz with an empty draft (revision 1). The slug comes from the title when omitted. Returns testId, versionId, revision. Then add sections with add_section.",
    contractPath: "/admin/tests",
    method: "POST",
    annotations: WRITE,
    schema: z.strictObject({
      title,
      slug: z
        .string()
        .min(1)
        .max(80)
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
        .optional(),
      level: level.nullable().optional(),
    }),
    properties: {
      title: { type: "string", minLength: 1, maxLength: 200 },
      slug: {
        type: "string",
        pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$",
        maxLength: 80,
      },
      level: { oneOf: [levelProperty, { type: "null" }] },
    },
    required: ["title"],
    sample: { title: "Practice Test" },
    path: () => "/api/admin/tests",
    body: (a) => a,
  }),
  defineTool({
    name: "update_draft",
    description: "Change a draft's title or level; send at least one of them. Returns the new revision.",
    contractPath: "/admin/drafts/{versionId}",
    method: "PATCH",
    annotations: WRITE,
    schema: z.strictObject({ versionId: id, revision, title: title.optional(), level: level.nullable().optional() }).refine((a) => a.title !== undefined || a.level !== undefined, { message: "title or level is required" }),
    properties: { versionId: uuidProperty, revision: revisionProperty, title: { type: "string", minLength: 1, maxLength: 200 }, level: { oneOf: [levelProperty, { type: "null" }] } },
    required: ["versionId", "revision"],
    sample: { versionId: SAMPLE_V, revision: 1, title: "New title" },
    path: (a) => `/api/admin/drafts/${a.versionId}`,
    body: (a) => strip(a, "versionId"),
  }),
  defineTool({
    name: "revise_quiz",
    description:
      "Start a new draft of a published quiz by cloning its current version (worked solutions, figures and question keys included). One draft per quiz. Returns the new versionId; learners keep seeing the published version until you publish.",
    contractPath: "/admin/tests/{testId}/draft",
    method: "POST",
    annotations: WRITE,
    schema: z.strictObject({ testId: id }),
    properties: { testId: uuidProperty },
    required: ["testId"],
    sample: { testId: SAMPLE_T },
    path: (a) => `/api/admin/tests/${a.testId}/draft`,
  }),
  defineTool({
    name: "delete_draft",
    description:
      "DESTRUCTIVE. Delete the draft of a quiz that also has a published version. All unpublished changes are lost. Ask the person first.",
    contractPath: "/admin/tests/{testId}/draft",
    method: "DELETE",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ testId: id, revision }),
    properties: { testId: uuidProperty, revision: revisionProperty },
    required: ["testId", "revision"],
    sample: { testId: SAMPLE_T, revision: 1 },
    path: (a) => `/api/admin/tests/${a.testId}/draft?revision=${a.revision}`,
  }),
  defineTool({
    name: "delete_quiz",
    description:
      "DESTRUCTIVE and permanent. Delete a quiz that was never published, with its draft. A published quiz cannot be deleted: archive it instead. Ask the person first.",
    contractPath: "/admin/tests/{testId}",
    method: "DELETE",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ testId: id }),
    properties: { testId: uuidProperty },
    required: ["testId"],
    sample: { testId: SAMPLE_T },
    path: (a) => `/api/admin/tests/${a.testId}`,
  }),
  defineTool({
    name: "archive_quiz",
    description:
      "Hide a quiz from learners' library and stop new attempts. Past results stay and attempts in progress can finish. Reversible with unarchive_quiz. Ask the person first.",
    contractPath: "/admin/tests/{testId}/archive",
    method: "PUT",
    annotations: { ...DESTRUCTIVE, idempotentHint: true },
    schema: z.strictObject({ testId: id }),
    properties: { testId: uuidProperty },
    required: ["testId"],
    sample: { testId: SAMPLE_T },
    path: (a) => `/api/admin/tests/${a.testId}/archive`,
  }),
  defineTool({
    name: "unarchive_quiz",
    description: "Put an archived quiz back in the learners' library.",
    contractPath: "/admin/tests/{testId}/archive",
    method: "DELETE",
    annotations: { ...WRITE, idempotentHint: true },
    schema: z.strictObject({ testId: id }),
    properties: { testId: uuidProperty },
    required: ["testId"],
    sample: { testId: SAMPLE_T },
    path: (a) => `/api/admin/tests/${a.testId}/archive`,
  }),
  defineTool({
    name: "import_quiz",
    description:
      "Create a draft from a whole quiz document in the interchange format (the shape export_quiz returns). The document may carry a `figure` on geometry questions. A quiz that already has a draft answers draft_exists: edit or delete that draft first. Returns testId, versionId, revision 1.",
    contractPath: "/admin/tests/import",
    method: "POST",
    annotations: WRITE,
    schema: z.strictObject({ document: z.record(z.string(), z.unknown()) }),
    properties: { document: { type: "object", description: "title, slug, level?, durationSeconds, sections[] as in export_quiz." } },
    required: ["document"],
    sample: { document: { title: "A", slug: "a", durationSeconds: 60, sections: [] } },
    path: () => "/api/admin/tests/import",
    body: (a) => a.document,
  }),
  defineTool({
    name: "validate_draft",
    description:
      "Dry run of the publication checks on a draft: returns valid and the violations (rule, detail, questionId, sectionId, groupId). Fix every violation, then publish_quiz.",
    contractPath: "/admin/drafts/{versionId}/validation",
    schema: z.strictObject({ versionId: id }),
    properties: { versionId: uuidProperty },
    required: ["versionId"],
    sample: { versionId: SAMPLE_V },
    path: (a) => `/api/admin/drafts/${a.versionId}/validation`,
  }),
  defineTool({
    name: "publish_quiz",
    description:
      "DESTRUCTIVE: a published version can never change again. Publish the draft you read at this revision; refused with violations while validate_draft would report any. Ask the person first.",
    contractPath: "/admin/tests/{testId}/publish",
    method: "POST",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ testId: id, revision }),
    properties: { testId: uuidProperty, revision: revisionProperty },
    required: ["testId", "revision"],
    sample: { testId: SAMPLE_T, revision: 1 },
    path: (a) => `/api/admin/tests/${a.testId}/publish`,
    body: (a) => ({ revision: a.revision }),
  }),
]
