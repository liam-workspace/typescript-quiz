import { z } from "zod"
import {
  DESTRUCTIVE,
  WRITE,
  defineTool,
  id,
  uuidProperty,
  type AdminTool,
} from "./admin-tools.js"

const IDEMPOTENT_WRITE = { ...WRITE, idempotentHint: true }
/** Narrowing hides a quiz at once, so it is not an additive change. */
const IDEMPOTENT_DESTRUCTIVE = { ...DESTRUCTIVE, idempotentHint: true }

const learnerId = id
const testId = id

/** Same rules as `adminLearnerPatchSchema` in @pp/common; the gateway never imports it at run time. */
const displayName = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => value.isWellFormed() && !value.includes("\0"), {
    message: "contains characters that cannot be stored",
  })
const level = z.enum(["primary-step-1", "primary-step-2"])
const visibility = z.enum(["everyone", "assigned"])

/** A real calendar day within the API's range; never a timestamp. */
const dueDate = z.iso
  .date()
  .refine((day) => day >= "2000-01-01" && day <= "2100-12-31", {
    message: "outside 2000-01-01 to 2100-12-31",
  })

/** Drops the fields the caller left out; `null` (clear the level) stays. */
const defined = (fields: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  )

const SAMPLE_L = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const SAMPLE_T = "9b2d1f4e-7a53-4c18-8e60-5d1b3a7c2f90"

export const learnerTools: readonly AdminTool[] = [
  defineTool({
    name: "get_learner",
    description:
      "One learner's profile, status (active or paused), assigned quizzes with due dates and states, and latest finished attempts. isSelf marks the signed-in admin's own profile.",
    contractPath: "/admin/learners/{id}",
    schema: z.strictObject({ learnerId }),
    properties: { learnerId: uuidProperty },
    required: ["learnerId"],
    sample: { learnerId: SAMPLE_L },
    path: (a) => `/api/admin/learners/${a.learnerId}`,
  }),
  defineTool({
    name: "update_learner",
    description:
      "Change a learner's name or level (level null clears it), or pause or resume their access; send at least one field. disabled=true PAUSES access: the learner is refused from their very next request and sees 'Your practice is paused'; nothing is deleted and their unsent answers are kept. The signed-in admin's own profile cannot be paused (409 cannot_disable_self). Only use disabled when the person asked for it; ask first.",
    contractPath: "/admin/learners/{id}",
    method: "PATCH",
    annotations: DESTRUCTIVE,
    schema: z
      .strictObject({
        learnerId,
        displayName: displayName.optional(),
        level: level.nullable().optional(),
        disabled: z.boolean().optional(),
      })
      .refine(
        (a) =>
          a.displayName !== undefined ||
          a.level !== undefined ||
          a.disabled !== undefined,
        { message: "displayName, level or disabled is required" },
      ),
    properties: {
      learnerId: uuidProperty,
      displayName: { type: "string", minLength: 1, maxLength: 200 },
      level: {
        oneOf: [
          { type: "string", enum: ["primary-step-1", "primary-step-2"] },
          { type: "null" },
        ],
        description: "Null clears the level.",
      },
      disabled: {
        type: "boolean",
        description: "true pauses access, false resumes it.",
      },
    },
    required: ["learnerId"],
    sample: { learnerId: SAMPLE_L, displayName: "Mia" },
    path: (a) => `/api/admin/learners/${a.learnerId}`,
    body: ({ learnerId: _learnerId, ...patch }) => defined(patch),
  }),
  defineTool({
    name: "set_quiz_visibility",
    description:
      "Show a quiz to everyone ('everyone', the default) or only to the learners it is assigned to ('assigned'). Narrowing to 'assigned' hides the quiz at once from every learner it is not assigned to; a learner already inside an attempt can finish it. Ask the person first.",
    contractPath: "/admin/tests/{testId}/visibility",
    method: "PUT",
    annotations: IDEMPOTENT_DESTRUCTIVE,
    schema: z.strictObject({ testId, visibility }),
    properties: {
      testId: uuidProperty,
      visibility: { type: "string", enum: ["everyone", "assigned"] },
    },
    required: ["testId", "visibility"],
    sample: { testId: SAMPLE_T, visibility: "assigned" },
    path: (a) => `/api/admin/tests/${a.testId}/visibility`,
    body: (a) => ({ visibility: a.visibility }),
  }),
  defineTool({
    name: "list_assignments",
    description:
      "Who a quiz is assigned to, with each learner's due date and state, plus the quiz's visibility.",
    contractPath: "/admin/tests/{testId}/assignments",
    schema: z.strictObject({ testId }),
    properties: { testId: uuidProperty },
    required: ["testId"],
    sample: { testId: SAMPLE_T },
    path: (a) => `/api/admin/tests/${a.testId}/assignments`,
  }),
  defineTool({
    name: "assign_quiz",
    description:
      "Assign a quiz to a learner, or change the due date of an existing assignment: the call replaces it, so dueDate is required: a YYYY-MM-DD day, or null to clear it on purpose (an existing due date is lost otherwise). The due date is shown to the learner and never blocks them. Safe to repeat. 409 assignment_conflict means the quiz or learner changed meanwhile: retry.",
    contractPath: "/admin/tests/{testId}/assignments/{studentId}",
    method: "PUT",
    annotations: IDEMPOTENT_WRITE,
    schema: z.strictObject({
      testId,
      learnerId,
      dueDate: dueDate.nullable(),
    }),
    properties: {
      testId: uuidProperty,
      learnerId: uuidProperty,
      dueDate: {
        type: ["string", "null"],
        format: "date",
        description:
          "Calendar day YYYY-MM-DD from 2000-01-01 to 2100-12-31. Required: null means no due date and clears an existing one.",
      },
    },
    required: ["testId", "learnerId", "dueDate"],
    sample: { testId: SAMPLE_T, learnerId: SAMPLE_L, dueDate: "2026-12-10" },
    path: (a) => `/api/admin/tests/${a.testId}/assignments/${a.learnerId}`,
    body: (a) => ({ dueDate: a.dueDate }),
  }),
  defineTool({
    name: "unassign_quiz",
    description:
      "DESTRUCTIVE. Remove a learner's assignment. If the quiz is 'assigned' only, it leaves their library; an attempt in progress can still finish and past results stay. Ask the person first.",
    contractPath: "/admin/tests/{testId}/assignments/{studentId}",
    method: "DELETE",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ testId, learnerId }),
    properties: { testId: uuidProperty, learnerId: uuidProperty },
    required: ["testId", "learnerId"],
    sample: { testId: SAMPLE_T, learnerId: SAMPLE_L },
    path: (a) => `/api/admin/tests/${a.testId}/assignments/${a.learnerId}`,
  }),
]
