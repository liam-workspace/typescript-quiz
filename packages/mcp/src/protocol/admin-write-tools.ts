import { z } from "zod"
import {
  DESTRUCTIVE,
  WRITE,
  cursor,
  cursorProperty,
  defineTool,
  id,
  limit,
  limitProperty,
  search,
  searchProperty,
  uuidProperty,
  withQuery,
  type AdminTool,
} from "./admin-tools.js"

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
const mediaKind = z.enum(["audio", "image"])
/** A copy of `MEDIA_MIME_TYPES` in @pp/common; a test pins it to the source. */
const MEDIA_MIME_TYPES = [
  "audio/mpeg",
  "audio/wav",
  "image/png",
  "image/jpeg",
  "image/webp",
] as const
const SAMPLE_V = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const SAMPLE_T = "9b2d1f4e-7a53-4c18-8e60-5d1b3a7c2f90"
const strip = (
  args: Record<string, unknown>,
  ...drop: readonly string[]
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(args).filter(([key]) => !drop.includes(key)),
  )

const SAMPLE_S = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
const SAMPLE_G = "a3bb189e-8bf9-3888-9912-ace4e6543002"
const SAMPLE_Q = "c9bf9e57-1685-4c89-bafb-ff5af830be8a"
const hasChange = (
  args: Record<string, unknown>,
  ignore: readonly string[],
): boolean =>
  Object.keys(args).some(
    (key) => !ignore.includes(key) && args[key] !== undefined,
  )

const MIN_SIZE = 0.00001
const size = z.number().min(MIN_SIZE).max(100_000)

/** Same rules as `figureSchema` in @pp/common (a test pins the parity); the gateway never imports it at run time. */
export const figureArgument = z
  .discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("rect"), w: size, h: size }),
    z.strictObject({ kind: z.literal("triangle"), a: size, b: size }),
    z.strictObject({ kind: z.literal("circle"), r: size }),
    z.strictObject({
      kind: z.literal("angle"),
      deg: z.union([z.literal("?"), z.number().min(MIN_SIZE).lt(180)]),
    }),
  ])
  .refine((f) => f.kind !== "triangle" || f.a + f.b < 180, {
    message: "the two angles of a triangle must add up to less than 180",
    path: ["b"],
  })

const figureProperty = {
  description:
    "A geometry figure drawn from numbers (all lengths in cm): {kind:'rect',w,h}, {kind:'triangle',a,b} (two known angles, a+b<180), {kind:'circle',r} or {kind:'angle',deg} (deg may be '?'). For a prompt about the area or perimeter of a rectangle, the third angle of a triangle, or the diameter of a circle, the marked answer must equal the computed value (e.g. 8 by 5 area: '40 cm²'), or the call is refused with figure_mismatch. Other diagrams: upload an image and use a stimulus. On update_question, null removes the figure.",
  oneOf: [
    {
      type: "object",
      required: ["kind", "w", "h"],
      additionalProperties: false,
      properties: {
        kind: { const: "rect" },
        w: { type: "number", minimum: MIN_SIZE },
        h: { type: "number", minimum: MIN_SIZE },
      },
    },
    {
      type: "object",
      required: ["kind", "a", "b"],
      additionalProperties: false,
      properties: {
        kind: { const: "triangle" },
        a: { type: "number", minimum: MIN_SIZE },
        b: { type: "number", minimum: MIN_SIZE },
      },
    },
    {
      type: "object",
      required: ["kind", "r"],
      additionalProperties: false,
      properties: {
        kind: { const: "circle" },
        r: { type: "number", minimum: MIN_SIZE },
      },
    },
    {
      type: "object",
      required: ["kind", "deg"],
      additionalProperties: false,
      properties: {
        kind: { const: "angle" },
        deg: {
          oneOf: [
            { type: "number", minimum: MIN_SIZE, exclusiveMaximum: 180 },
            { const: "?" },
          ],
        },
      },
    },
  ],
}

const blocks = z.array(
  z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("text"), value: z.string() }),
    z.strictObject({
      kind: z.literal("math"),
      tex: z.string().min(1).max(4096),
      display: z.boolean(),
    }),
  ]),
)
const blocksProperty = {
  type: "array",
  description:
    "Text and formula blocks: {kind:'text',value} and {kind:'math',tex,display}. Send prompt as the plain-text version too.",
  items: { type: "object" },
}

const playback = z.strictObject({
  maxPlays: z.number().int().min(1).nullable(),
  allowPause: z.boolean(),
  allowSeek: z.boolean(),
})
const playbackProperty = {
  oneOf: [
    {
      type: "object",
      required: ["maxPlays", "allowPause", "allowSeek"],
      additionalProperties: false,
      properties: {
        maxPlays: {
          type: ["integer", "null"],
          minimum: 1,
          description: "null means unlimited.",
        },
        allowPause: { type: "boolean" },
        allowSeek: { type: "boolean" },
      },
    },
    { type: "null" },
  ],
  description:
    "Rules for timed media in the section; null for none. A stimulus may only be stricter than the section.",
}

const sectionType = z.enum([
  "listening",
  "reading",
  "vocabulary",
  "grammar",
  "math",
  "geometry",
])
const sectionProperties = {
  title: { type: "string", minLength: 1, maxLength: 200 },
  type: {
    type: "string",
    enum: ["listening", "reading", "vocabulary", "grammar", "math", "geometry"],
  },
  durationSeconds: {
    type: "integer",
    minimum: 1,
    maximum: 86400,
    description:
      "The quiz duration is the sum of its sections, kept by the server.",
  },
  navigation: { type: "string", enum: ["free", "forward_only"] },
  allowAnswerChange: { type: "boolean" },
  playback: playbackProperty,
  instructions: {
    type: "array",
    maxItems: 20,
    items: { type: "string", minLength: 1, maxLength: 500 },
    description: "Shown before the section, in order.",
  },
}
const sectionFields = {
  title,
  type: sectionType,
  durationSeconds: z.number().int().min(1).max(86_400),
  navigation: z.enum(["free", "forward_only"]),
  allowAnswerChange: z.boolean(),
  playback: playback.nullable(),
  instructions: z.array(z.string().trim().min(1).max(500)).max(20),
}

const stimulusShape = z.strictObject({
  type: z.enum(["audio", "passage", "image", "mixed"]),
  title: z.string().min(1).optional(),
  bodyText: z.string().min(1).optional(),
  mediaFilename: z.string().min(1).optional(),
  imageSvg: z.string().min(1).max(20_000).optional(),
  maxPlays: z.number().int().min(1).optional(),
  allowPause: z.boolean().optional(),
  allowSeek: z.boolean().optional(),
})
const stimulusIssue = (st: z.infer<typeof stimulusShape>): string | null => {
  if (st.type === "passage" && (!st.bodyText || st.mediaFilename)) {
    return "a passage needs bodyText and no media file"
  }

  if (st.type === "audio" && !st.mediaFilename) {
    return "an audio stimulus needs mediaFilename"
  }

  if (st.type === "image" && !st.mediaFilename && !st.imageSvg) {
    return "an image stimulus needs mediaFilename or imageSvg"
  }

  if (st.type === "mixed" && (!st.bodyText || !st.mediaFilename)) {
    return "a mixed stimulus needs bodyText and mediaFilename"
  }

  return null
}
const stimulus = stimulusShape.refine((st) => stimulusIssue(st) === null, {
  error: (issue) =>
    stimulusIssue(issue.input as z.infer<typeof stimulusShape>) ??
    "invalid stimulus",
})
const stimulusProperty = {
  type: "object",
  description:
    "Material shown with the questions. passage: bodyText. audio: mediaFilename (the filename from list_media or get_media_upload). image: mediaFilename or imageSvg. mixed: bodyText and mediaFilename.",
  required: ["type"],
  additionalProperties: false,
  properties: {
    type: { type: "string", enum: ["audio", "passage", "image", "mixed"] },
    title: { type: "string" },
    bodyText: { type: "string" },
    mediaFilename: { type: "string" },
    imageSvg: { type: "string" },
    maxPlays: { type: "integer", minimum: 1 },
    allowPause: { type: "boolean" },
    allowSeek: { type: "boolean" },
  },
}

const choice = z.strictObject({
  id: id.optional(),
  label: z.string().min(1),
  labelBlocks: blocks.optional(),
  isCorrect: z.boolean(),
  imageSvg: z.string().min(1).max(20_000).optional(),
})
const choicesProperty = {
  type: "array",
  minItems: 2,
  maxItems: 20,
  description:
    "At least 2. single_choice needs exactly one isCorrect, multi_choice at least one. When updating a question this is the WHOLE new list: keep a choice by sending its id, add one by leaving id out, delete one by leaving it out of the list.",
  items: {
    type: "object",
    required: ["label", "isCorrect"],
    properties: {
      id: uuidProperty,
      label: { type: "string" },
      labelBlocks: blocksProperty,
      isCorrect: { type: "boolean" },
      imageSvg: { type: "string" },
    },
  },
}
const questionType = z.enum(["single_choice", "multi_choice"])
const tags = z.array(z.string().trim().min(1).max(60)).max(20)
const groupOrder = z.record(id, z.array(id).max(200))
const questionOrder = z.record(id, z.array(id).max(500))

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
    description:
      "Change a draft's title or level; send at least one of them. Returns the new revision.",
    contractPath: "/admin/drafts/{versionId}",
    method: "PATCH",
    annotations: WRITE,
    schema: z
      .strictObject({
        versionId: id,
        revision,
        title: title.optional(),
        level: level.nullable().optional(),
      })
      .refine((a) => a.title !== undefined || a.level !== undefined, {
        message: "title or level is required",
      }),
    properties: {
      versionId: uuidProperty,
      revision: revisionProperty,
      title: { type: "string", minLength: 1, maxLength: 200 },
      level: { oneOf: [levelProperty, { type: "null" }] },
    },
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
    properties: {
      document: {
        type: "object",
        description:
          "title, slug, level?, durationSeconds, sections[] as in export_quiz.",
      },
    },
    required: ["document"],
    sample: {
      document: { title: "A", slug: "a", durationSeconds: 60, sections: [] },
    },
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
  defineTool({
    name: "add_section",
    description:
      "Add a section at the end of a draft. geometry sections hold questions with figures. Returns the section id and the new revision. Then add_question_group.",
    contractPath: "/admin/drafts/{versionId}/sections",
    method: "POST",
    annotations: WRITE,
    schema: z.strictObject({
      versionId: id,
      revision,
      ...sectionFields,
      playback: sectionFields.playback.optional(),
      instructions: sectionFields.instructions.optional(),
    }),
    properties: {
      versionId: uuidProperty,
      revision: revisionProperty,
      ...sectionProperties,
    },
    required: [
      "versionId",
      "revision",
      "title",
      "type",
      "durationSeconds",
      "navigation",
      "allowAnswerChange",
    ],
    sample: {
      versionId: SAMPLE_V,
      revision: 1,
      title: "Geometry",
      type: "geometry",
      durationSeconds: 600,
      navigation: "free",
      allowAnswerChange: true,
    },
    path: (a) => `/api/admin/drafts/${a.versionId}/sections`,
    body: (a) => strip(a, "versionId"),
  }),
  defineTool({
    name: "update_section",
    description:
      "Change any field of a section; send only what changes. Playback may not become looser than a stimulus already in the section.",
    contractPath: "/admin/drafts/{versionId}/sections/{sectionId}",
    method: "PATCH",
    annotations: { ...WRITE, idempotentHint: true },
    schema: z
      .strictObject({
        versionId: id,
        sectionId: id,
        revision,
        title: title.optional(),
        type: sectionType.optional(),
        durationSeconds: sectionFields.durationSeconds.optional(),
        navigation: sectionFields.navigation.optional(),
        allowAnswerChange: z.boolean().optional(),
        playback: playback.nullable().optional(),
        instructions: sectionFields.instructions.optional(),
      })
      .refine((a) => hasChange(a, ["versionId", "sectionId", "revision"]), {
        message: "at least one field to change is required",
      }),
    properties: {
      versionId: uuidProperty,
      sectionId: uuidProperty,
      revision: revisionProperty,
      ...sectionProperties,
    },
    required: ["versionId", "sectionId", "revision"],
    sample: {
      versionId: SAMPLE_V,
      sectionId: SAMPLE_S,
      revision: 2,
      title: "Renamed",
    },
    path: (a) => `/api/admin/drafts/${a.versionId}/sections/${a.sectionId}`,
    body: (a) => strip(a, "versionId", "sectionId"),
  }),
  defineTool({
    name: "remove_section",
    description:
      "DESTRUCTIVE. Remove a section and every group and question in it from the draft. Published versions are not affected. Ask the person first.",
    contractPath: "/admin/drafts/{versionId}/sections/{sectionId}",
    method: "DELETE",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ versionId: id, sectionId: id, revision }),
    properties: {
      versionId: uuidProperty,
      sectionId: uuidProperty,
      revision: revisionProperty,
    },
    required: ["versionId", "sectionId", "revision"],
    sample: { versionId: SAMPLE_V, sectionId: SAMPLE_S, revision: 2 },
    path: (a) =>
      `/api/admin/drafts/${a.versionId}/sections/${a.sectionId}?revision=${a.revision}`,
  }),
  defineTool({
    name: "add_question_group",
    description:
      "Add a question group at the end of a section, optionally with the material (stimulus) its questions share. Returns the group id; then add_question.",
    contractPath: "/admin/drafts/{versionId}/groups",
    method: "POST",
    annotations: WRITE,
    schema: z.strictObject({
      versionId: id,
      revision,
      sectionId: id,
      stimulus: stimulus.optional(),
    }),
    properties: {
      versionId: uuidProperty,
      revision: revisionProperty,
      sectionId: uuidProperty,
      stimulus: stimulusProperty,
    },
    required: ["versionId", "revision", "sectionId"],
    sample: { versionId: SAMPLE_V, revision: 2, sectionId: SAMPLE_S },
    path: (a) => `/api/admin/drafts/${a.versionId}/groups`,
    body: (a) => strip(a, "versionId"),
  }),
  defineTool({
    name: "update_question_group",
    description:
      "Replace a group's stimulus with the one given, or remove it with stimulus null.",
    contractPath: "/admin/drafts/{versionId}/groups/{groupId}",
    method: "PATCH",
    annotations: { ...WRITE, idempotentHint: true },
    schema: z.strictObject({
      versionId: id,
      groupId: id,
      revision,
      stimulus: stimulus.nullable(),
    }),
    properties: {
      versionId: uuidProperty,
      groupId: uuidProperty,
      revision: revisionProperty,
      stimulus: { oneOf: [stimulusProperty, { type: "null" }] },
    },
    required: ["versionId", "groupId", "revision", "stimulus"],
    sample: {
      versionId: SAMPLE_V,
      groupId: SAMPLE_G,
      revision: 3,
      stimulus: null,
    },
    path: (a) => `/api/admin/drafts/${a.versionId}/groups/${a.groupId}`,
    body: (a) => ({ revision: a.revision, stimulus: a.stimulus }),
  }),
  defineTool({
    name: "remove_question_group",
    description:
      "DESTRUCTIVE. Remove a group and all its questions from the draft. Ask the person first.",
    contractPath: "/admin/drafts/{versionId}/groups/{groupId}",
    method: "DELETE",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ versionId: id, groupId: id, revision }),
    properties: {
      versionId: uuidProperty,
      groupId: uuidProperty,
      revision: revisionProperty,
    },
    required: ["versionId", "groupId", "revision"],
    sample: { versionId: SAMPLE_V, groupId: SAMPLE_G, revision: 3 },
    path: (a) =>
      `/api/admin/drafts/${a.versionId}/groups/${a.groupId}?revision=${a.revision}`,
  }),
  defineTool({
    name: "add_question",
    description:
      "Add a question at the end of a group. questionKey is generated when omitted and never changes. For a geometry question give a `figure`; the marked answer must then match it for the recognised prompts. Returns the question id and the new revision.",
    contractPath: "/admin/drafts/{versionId}/questions",
    method: "POST",
    annotations: WRITE,
    schema: z
      .strictObject({
        versionId: id,
        revision,
        groupId: id,
        prompt: z.string().min(1).max(20_000),
        promptBlocks: blocks.optional(),
        type: questionType,
        points: z.number().int().min(1).max(1000),
        tags: tags.optional(),
        choices: z
          .array(choice.omit({ id: true }))
          .min(2)
          .max(20),
        figure: figureArgument.optional(),
        questionKey: z.string().min(1).max(64).optional(),
      })
      .refine(
        (q) =>
          q.type === "single_choice"
            ? q.choices.filter((c) => c.isCorrect).length === 1
            : q.choices.some((c) => c.isCorrect),
        {
          message:
            "mark exactly one correct choice for single_choice, at least one for multi_choice",
          path: ["choices"],
        },
      ),
    properties: {
      versionId: uuidProperty,
      revision: revisionProperty,
      groupId: uuidProperty,
      prompt: { type: "string", minLength: 1 },
      promptBlocks: blocksProperty,
      type: { type: "string", enum: ["single_choice", "multi_choice"] },
      points: { type: "integer", minimum: 1 },
      tags: { type: "array", items: { type: "string" } },
      choices: choicesProperty,
      figure: figureProperty,
      questionKey: { type: "string", maxLength: 64 },
    },
    required: [
      "versionId",
      "revision",
      "groupId",
      "prompt",
      "type",
      "points",
      "choices",
    ],
    sample: {
      versionId: SAMPLE_V,
      revision: 3,
      groupId: SAMPLE_G,
      prompt: "Pick one",
      type: "single_choice",
      points: 1,
      choices: [
        { label: "a", isCorrect: true },
        { label: "b", isCorrect: false },
      ],
    },
    path: (a) => `/api/admin/drafts/${a.versionId}/questions`,
    body: (a) => strip(a, "versionId"),
  }),
  defineTool({
    name: "update_question",
    description:
      "Change a question: send only what changes. choices, when sent, is the whole new list. figure null removes the figure. Choices sent without an id get new ids, so replaying the same call is refused with draft_changed (the revision is stale). A question with a verified worked solution (locked: true in get_version) cannot be edited: move it with reorder_draft, or remove it and add a new one.",
    contractPath: "/admin/drafts/{versionId}/questions/{questionId}",
    method: "PATCH",
    annotations: { ...WRITE, idempotentHint: true },
    schema: z
      .strictObject({
        versionId: id,
        questionId: id,
        revision,
        prompt: z.string().min(1).max(20_000).optional(),
        promptBlocks: blocks.nullable().optional(),
        type: questionType.optional(),
        points: z.number().int().min(1).max(1000).optional(),
        tags: tags.optional(),
        figure: figureArgument.nullable().optional(),
        choices: z.array(choice).min(2).max(20).optional(),
      })
      .refine((a) => hasChange(a, ["versionId", "questionId", "revision"]), {
        message: "at least one field to change is required",
      }),
    properties: {
      versionId: uuidProperty,
      questionId: uuidProperty,
      revision: revisionProperty,
      prompt: { type: "string", minLength: 1 },
      promptBlocks: {
        ...blocksProperty,
        description: "[] or null clears the formula blocks.",
      },
      type: { type: "string", enum: ["single_choice", "multi_choice"] },
      points: { type: "integer", minimum: 1 },
      tags: { type: "array", items: { type: "string" } },
      choices: choicesProperty,
      figure: figureProperty,
    },
    required: ["versionId", "questionId", "revision"],
    sample: {
      versionId: SAMPLE_V,
      questionId: SAMPLE_Q,
      revision: 4,
      points: 2,
    },
    path: (a) => `/api/admin/drafts/${a.versionId}/questions/${a.questionId}`,
    body: (a) => strip(a, "versionId", "questionId"),
  }),
  defineTool({
    name: "remove_question",
    description:
      "DESTRUCTIVE. Remove a question from the draft (a question with a verified solution may be removed). Ask the person first.",
    contractPath: "/admin/drafts/{versionId}/questions/{questionId}",
    method: "DELETE",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ versionId: id, questionId: id, revision }),
    properties: {
      versionId: uuidProperty,
      questionId: uuidProperty,
      revision: revisionProperty,
    },
    required: ["versionId", "questionId", "revision"],
    sample: { versionId: SAMPLE_V, questionId: SAMPLE_Q, revision: 4 },
    path: (a) =>
      `/api/admin/drafts/${a.versionId}/questions/${a.questionId}?revision=${a.revision}`,
  }),
  defineTool({
    name: "reorder_draft",
    description:
      "Reorder a draft. sections: all section ids in the new order. groups: {sectionId: [all its group ids in order]}. questions: {groupId: [the group's whole new question list]}; a question listed under another group moves there, and no question may be left out of a group you list. Nothing changes unless the whole request is valid.",
    contractPath: "/admin/drafts/{versionId}/order",
    method: "PUT",
    annotations: { ...WRITE, idempotentHint: true },
    schema: z
      .strictObject({
        versionId: id,
        revision,
        sections: z.array(id).max(100).optional(),
        groups: groupOrder.optional(),
        questions: questionOrder.optional(),
      })
      .refine(
        (a) =>
          a.sections !== undefined ||
          a.groups !== undefined ||
          a.questions !== undefined,
        { message: "nothing to reorder" },
      ),
    properties: {
      versionId: uuidProperty,
      revision: revisionProperty,
      sections: { type: "array", items: uuidProperty },
      groups: {
        type: "object",
        additionalProperties: { type: "array", items: uuidProperty },
      },
      questions: {
        type: "object",
        additionalProperties: { type: "array", items: uuidProperty },
      },
    },
    required: ["versionId", "revision"],
    sample: { versionId: SAMPLE_V, revision: 5, sections: [SAMPLE_S] },
    path: (a) => `/api/admin/drafts/${a.versionId}/order`,
    body: (a) => strip(a, "versionId"),
  }),
  defineTool({
    name: "list_media",
    description:
      "The media library, newest first: id, filename (the value to cite as a stimulus's mediaFilename), originalName, kind, size and usedBy (how many stimuli use it). Filter by kind or search the names.",
    contractPath: "/admin/media",
    schema: z.strictObject({
      kind: mediaKind.optional(),
      search,
      limit,
      cursor,
    }),
    properties: {
      kind: { type: "string", enum: ["audio", "image"] },
      search: searchProperty,
      limit: limitProperty,
      cursor: cursorProperty,
    },
    sample: {},
    path: (a) =>
      withQuery("/api/admin/media", {
        kind: a.kind,
        search: a.search,
        limit: a.limit,
        cursor: a.cursor,
      }),
  }),
  defineTool({
    name: "create_media_upload",
    description:
      "Start uploading an audio or image file (png, jpeg, webp, mp3 or wav; not SVG). The result has an id, a one-time `token` (shown once here, valid 10 minutes, works once) and two ways to send the file. From a shell: run the `curl` command it returns after replacing /path/to/file (the ;type= part is required). From a browser (claude.ai, Claude Desktop): ask the person to open `browserUrl`, signed in as admin, and choose the file. Then call get_media_upload with the id: when its status is used it returns the media filename to cite in a stimulus. Do not repeat the token anywhere else. Short pictures can be sent as an inline SVG (imageSvg) with no upload.",
    contractPath: "/admin/media/upload-tickets",
    method: "POST",
    annotations: WRITE,
    schema: z
      .strictObject({ kind: mediaKind, mimeType: z.enum(MEDIA_MIME_TYPES) })
      .refine((a) => a.mimeType.startsWith(`${a.kind}/`), {
        message: "mimeType does not match kind",
        path: ["mimeType"],
      }),
    properties: {
      kind: { type: "string", enum: ["audio", "image"] },
      mimeType: { type: "string", enum: [...MEDIA_MIME_TYPES] },
    },
    required: ["kind", "mimeType"],
    sample: { kind: "audio", mimeType: "audio/mpeg" },
    path: () => "/api/admin/media/upload-tickets",
    body: (a) => ({ kind: a.kind, mimeType: a.mimeType }),
  }),
  defineTool({
    name: "get_media_upload",
    description:
      "Check an upload ticket: status pending, used or expired. When used, `media` has the id and filename to cite as mediaFilename in add_question_group / update_question_group. Identical bytes resolve to the file already stored.",
    contractPath: "/admin/media/upload-tickets/{ticketId}",
    schema: z.strictObject({ ticketId: id }),
    properties: { ticketId: uuidProperty },
    required: ["ticketId"],
    sample: { ticketId: SAMPLE_V },
    path: (a) => `/api/admin/media/upload-tickets/${a.ticketId}`,
  }),
]
