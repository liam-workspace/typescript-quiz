import { z } from "zod"
import type { NavigationMode, QuestionType, SectionType, StimulusType } from "./domain/test.js"
import type { Figure } from "./figure.js"
import {
  choiceIssues,
  contentBlockSchema,
  playbackSchema,
  questionBaseSchema,
  sectionTypeSchema,
  stimulusSchema,
  testChoiceSchema,
  type ContentBlock,
} from "./interchange/test-document.js"

/** Any 8-4-4-4-12 hex id. Not `z.uuid()`: seeded ids are not RFC-4122 variants. */
export const idSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu)

export const revisionSchema = z.number().int().min(1).max(2_147_483_647)

export const levelSchema = z.enum(["primary-step-1", "primary-step-2"])

export type QuizLevel = z.infer<typeof levelSchema>

export const slugSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, "use lowercase letters, digits and single hyphens")

export function slugify(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 80)
    .replace(/-+$/u, "")
}

const titleSchema = z.string().trim().min(1).max(200)
const beyondRevision = (value: Record<string, unknown>): boolean =>
  Object.keys(value).some((k) => k !== "revision" && value[k] !== undefined)

export const createQuizSchema = z.strictObject({
  title: titleSchema,
  slug: slugSchema.optional(),
  level: levelSchema.nullable().optional(),
})

export const patchDraftSchema = z
  .strictObject({
    revision: revisionSchema,
    title: titleSchema.optional(),
    level: levelSchema.nullable().optional(),
  })
  .refine(beyondRevision, { message: "title or level is required" })

const sectionFields = z.strictObject({
  title: titleSchema,
  type: sectionTypeSchema,
  durationSeconds: z.number().int().min(1).max(86_400),
  navigation: z.enum(["free", "forward_only"]),
  allowAnswerChange: z.boolean(),
  playback: playbackSchema,
  instructions: z.array(z.string().trim().min(1).max(500)).max(20),
})

export const addSectionSchema = sectionFields
  .partial({ playback: true, instructions: true })
  .extend({ revision: revisionSchema })

export const updateSectionSchema = sectionFields
  .partial()
  .extend({ revision: revisionSchema })
  .refine(beyondRevision, { message: "at least one editable field is required" })

export type StimulusInput = z.infer<typeof stimulusSchema>

/** The shapes the stimulus table accepts (its CHECK constraints), as readable messages. */
export function stimulusIssues(st: StimulusInput | null | undefined): string[] {
  if (!st) {
    return []
  }

  const out: string[] = []

  if (st.type === "passage" && (!st.bodyText || st.mediaFilename)) {
    out.push("a passage needs bodyText and no media file")
  }

  if (st.type === "audio" && !st.mediaFilename) {
    out.push("an audio stimulus needs mediaFilename")
  }

  if (st.type === "image" && !st.mediaFilename && !st.imageSvg) {
    out.push("an image stimulus needs mediaFilename or imageSvg")
  }

  if (st.type === "mixed" && (!st.bodyText || !st.mediaFilename)) {
    out.push("a mixed stimulus needs bodyText and mediaFilename")
  }

  return out
}

export const addGroupSchema = z
  .strictObject({
    revision: revisionSchema,
    sectionId: idSchema,
    stimulus: stimulusSchema.optional(),
  })
  .superRefine((g, ctx) => {
    for (const message of stimulusIssues(g.stimulus)) {
      ctx.addIssue({ code: "custom", message, path: ["stimulus"] })
    }
  })

export const updateGroupSchema = z
  .strictObject({
    revision: revisionSchema,
    stimulus: stimulusSchema.nullable(),
  })
  .superRefine((g, ctx) => {
    for (const message of stimulusIssues(g.stimulus)) {
      ctx.addIssue({ code: "custom", message, path: ["stimulus"] })
    }
  })

/**
 * `figure` is `unknown` here on purpose: the service runs `figureProblem`, which
 * answers a bad figure with a 422 `invalid_figure` violation instead of a 400.
 */
export const addQuestionSchema = questionBaseSchema
  .extend({
    revision: revisionSchema,
    groupId: idSchema,
    questionKey: z.string().min(1).max(64).optional(),
    figure: z.unknown().optional(),
    choices: z.array(testChoiceSchema).min(2).max(20),
  })
  .strict()
  .superRefine((q, ctx) => {
    for (const message of choiceIssues(q)) {
      ctx.addIssue({ code: "custom", message, path: ["choices"] })
    }
  })

const updateChoiceSchema = testChoiceSchema.extend({
  id: idSchema.optional(),
  label: z.string().trim().min(1).max(2_000),
})

/**
 * `choices`, when sent, is the question's whole new list; `figure: null` removes it.
 *
 * `revision` is optional ONLY while the admin draft editor (replaced in Task 33)
 * still sends none; the server then saves last-write-wins. Task 39 has an explicit extra step that makes it required
 * and drops the revision-less server path.
 */
export const updateQuestionSchema = z
  .strictObject({
    revision: revisionSchema.optional(),
    prompt: z.string().trim().min(1).max(20_000).optional(),
    promptBlocks: z.array(contentBlockSchema).nullable().optional(),
    type: z.enum(["single_choice", "multi_choice"]).optional(),
    points: z.number().int().positive().max(1000).optional(),
    tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    figure: z.unknown().optional(),
    choices: z.array(updateChoiceSchema).min(2).max(20).optional(),
  })
  .refine(beyondRevision, { message: "at least one editable field is required" })

export const draftQuestionPatchSchema = updateQuestionSchema

export type DraftQuestionPatch = z.infer<typeof updateQuestionSchema>

export const reorderSchema = z
  .strictObject({
    revision: revisionSchema,
    sections: z.array(idSchema).max(100).optional(),
    groups: z.record(idSchema, z.array(idSchema).max(200)).optional(),
    questions: z.record(idSchema, z.array(idSchema).max(500)).optional(),
  })
  .refine(
    (o) => o.sections !== undefined || o.groups !== undefined || o.questions !== undefined,
    { message: "nothing to reorder" },
  )

export type DraftOrder = Omit<z.infer<typeof reorderSchema>, "revision">

export type AddSectionInput = Omit<z.infer<typeof addSectionSchema>, "revision">

export type UpdateSectionInput = Omit<z.infer<typeof updateSectionSchema>, "revision">

export type AddQuestionInput = Omit<
  z.infer<typeof addQuestionSchema>,
  "revision" | "groupId"
>

export const publishSchema = z.strictObject({ revision: revisionSchema })

/** `DELETE ...?revision=3` carries its revision in the query string. */
export const revisionQuerySchema = z.strictObject({
  revision: z
    .string()
    .regex(/^\d{1,10}$/u)
    .transform(Number)
    .pipe(revisionSchema),
})

export const MEDIA_MIME_TYPES = [
  "audio/mpeg",
  "audio/wav",
  "image/png",
  "image/jpeg",
  "image/webp",
] as const

export const uploadTicketRequestSchema = z
  .strictObject({
    kind: z.enum(["audio", "image"]),
    mimeType: z.enum(MEDIA_MIME_TYPES),
  })
  .refine((t) => t.mimeType.startsWith(`${t.kind}/`), {
    message: "mimeType does not match kind",
    path: ["mimeType"],
  })

export interface DraftViolation {
  rule: string
  detail: string
  questionId?: string
  sectionId?: string
  groupId?: string
}

export interface ValidationResult {
  versionId: string
  revision: number
  valid: boolean
  violations: DraftViolation[]
}

export interface DraftMutation {
  revision: number
}

export interface VersionChoice {
  id: string
  label: string
  labelBlocks: ContentBlock[] | null
  isCorrect: boolean
  imageSvg: string | null
}

export interface VersionQuestion {
  id: string
  questionKey: string
  ordinal: number
  prompt: string
  promptBlocks: ContentBlock[] | null
  type: QuestionType
  points: number
  tags: string[]
  figure: Figure | null
  /** A verified worked solution exists: the text cannot be edited. */
  locked: boolean
  solutionBlocks: ContentBlock[] | null
  choices: VersionChoice[]
}

export interface VersionStimulus {
  id: string
  type: StimulusType
  title: string | null
  bodyText: string | null
  mediaFilename: string | null
  mediaKind: "audio" | "image" | null
  imageSvg: string | null
  maxPlays: number | null
  allowPause: boolean | null
  allowSeek: boolean | null
}

export interface VersionGroup {
  id: string
  ordinal: number
  stimulus: VersionStimulus | null
  questions: VersionQuestion[]
}

export interface VersionSection {
  id: string
  ordinal: number
  title: string
  type: SectionType
  durationSeconds: number
  navigation: NavigationMode
  allowAnswerChange: boolean
  playback: { maxPlays: number | null; allowPause: boolean; allowSeek: boolean } | null
  instructions: string[]
  groups: VersionGroup[]
}

export interface VersionDetail {
  versionId: string
  testId: string
  slug: string
  version: number
  revision: number
  published: boolean
  title: string
  level: QuizLevel | null
  durationSeconds: number
  sections: VersionSection[]
}

export interface AdminMediaItem {
  id: string
  kind: "audio" | "image"
  filename: string
  originalName: string | null
  mimeType: string
  byteSize: number
  checksum: string
  createdAt: string
  usedBy: number
}

export interface AdminMediaPage {
  items: AdminMediaItem[]
  nextCursor: string | null
}

export interface UploadTicketCreated {
  id: string
  /** Shown once; only its SHA-256 is stored. */
  token: string
  expiresAt: string
  uploadUrl: string
  browserUrl: string
  curl: string
}

export interface UploadTicketStatus {
  id: string
  kind: "audio" | "image"
  mimeType: string
  status: "pending" | "used" | "expired"
  expiresAt: string
  usedAt: string | null
  media: AdminMediaItem | null
}
