import { z } from "zod"
import {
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
]
