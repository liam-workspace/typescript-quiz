import type {
  ContentBlock,
  GeometryFigure,
  MathProblemSpec,
  MathValidationResult,
} from "@pp/common"

export type MathTemplateCode =
  | "fraction-addition-v1"
  | "percentage-of-quantity-v1"
  | "rectangle-area-v1"
  | "triangle-third-angle-v1"

export type MathLevel = "primary-step-1" | "primary-step-2"

export type MathSolutionPolicy = "after_test" | "hidden"

export type MathCandidateStatus =
  | "draft"
  | "in_review"
  | "approved"
  | "rejected"
  | "regeneration_requested"

export type MathReviewDecision =
  | "approved"
  | "rejected"
  | "regeneration_requested"

export interface MathRequestInput {
  readonly templateCode: MathTemplateCode
  readonly count: number
  readonly level: MathLevel
  readonly objectiveTags: string[]
  readonly solutionPolicy: MathSolutionPolicy
}

export interface MathImportInput {
  readonly candidateIds: string[]
  readonly title: string
  readonly slug: string
  readonly durationSeconds: number
  readonly level: MathLevel
}

export interface MathGenerationRequest {
  readonly id: string
  readonly templateId: string | null
  readonly parameters: {
    readonly templateCode?: string
    readonly count?: number
    readonly curriculumBrief?: { readonly level?: string }
    readonly replacesCandidateId?: string
  }
  readonly provider: string
  readonly model: string
  readonly promptTemplateVersion: string
  readonly seed: string
  readonly createdAt: string
  readonly status: "queued" | "processing" | "completed"
  readonly candidateCount: number
  readonly validCount: number
  readonly inReviewCount: number
}

export interface MathRequestPage {
  readonly items: MathGenerationRequest[]
  readonly nextCursor: string | null
}

export interface MathCandidateChoice {
  readonly label: string
  readonly labelBlocks: ContentBlock[]
  readonly isCorrect: boolean
}

export interface MathCandidateSummary {
  readonly id: string
  readonly requestId: string
  readonly status: MathCandidateStatus
  readonly promptBlocks: ContentBlock[] | null
  readonly choices: MathCandidateChoice[] | null
  readonly solutionBlocks: ContentBlock[] | null
  readonly contentHash: string
  readonly validation:
    | (MathValidationResult & {
        readonly source: "provider" | "math" | "presentation" | "duplicate"
        readonly duplicateContentHash?: string
      })
    | null
  readonly reviewReason: string | null
  readonly reviewerSubject: string | null
  readonly reviewedAt: string | null
  readonly testVersionId: string | null
  readonly createdAt: string
  readonly family: string | null
  readonly figure: GeometryFigure | null
}

export interface MathCandidateCheck {
  readonly id: "answer" | "choices" | "wording" | "formulas" | "figure"
  readonly label: string
  readonly passed: boolean
}

export interface MathCandidateDetail extends MathCandidateSummary {
  readonly canonicalSpec: MathProblemSpec | null
  readonly provenance: {
    readonly templateId: string | null
    readonly provider: string
    readonly model: string
    readonly promptTemplateVersion: string
    readonly seed: string
  }
  readonly checks: MathCandidateCheck[]
}

export interface MathCandidatePage {
  readonly items: MathCandidateSummary[]
  readonly nextCursor: string | null
}
