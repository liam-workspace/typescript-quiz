import { createHash, randomUUID } from "node:crypto"
import {
  withTransaction,
  type PgPool,
  type PgQueryable,
} from "@liam-workspace/node-postgres"
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleInit,
  type OnModuleDestroy,
} from "@nestjs/common"
import {
  adminPaginationSchema,
  isGeometryFamily,
  verifyMathProblem,
  type ContentBlock,
  type MathAnswer,
  type MathProblemSpec,
} from "@pp/common"
import {
  claimQueuedGenerationRequest,
  completeGenerationRequest,
  createGenerationRequest,
  createReplacementGenerationRequest,
  insertAdminAudit,
  isMathProblemTaken,
  listCandidatePage,
  listCandidates,
  listGenerationRequests,
  loadCandidateDetail,
  renewGenerationClaim,
  type AuditActor,
  type CandidateDetail,
  type GenerationCandidateInput,
  type GenerationClaim,
} from "@pp/db/admin"
import { z } from "zod"
import { ProblemException } from "../attempts/problem.exception.js"
import { REQUEST_POOL, JOB_POOL } from "../database/tokens.js"
import {
  geometryCandidate,
  geometryWording,
  isGeometryTemplate,
  makeGeometryProblem,
  type GeometryProblem,
} from "./geometry-templates.js"
import { candidateChecks } from "./candidate-checks.js"

const briefSchema = z.strictObject({
  level: z.enum(["primary-step-1", "primary-step-2"]),
  objectiveTags: z
    .array(z.string().regex(/^[a-z0-9][a-z0-9:-]{0,79}$/u))
    .min(1)
    .max(10),
  language: z.literal("en"),
  difficulty: z.literal("introductory"),
  solutionPolicy: z.enum(["after_test", "hidden"]),
})
const TEMPLATE_CODES = [
  "fraction-addition-v1",
  "percentage-of-quantity-v1",
  "rectangle-area-v1",
  "triangle-third-angle-v1",
] as const
const batchSchema = z.strictObject({
  templateCode: z.enum(TEMPLATE_CODES),
  count: z.number().int().min(1).max(20),
  curriculumBrief: briefSchema,
  // Set only by "Ask again"; clients may not send it.
  replacesCandidateId: z.uuid().optional(),
})
const requestSchema = batchSchema.omit({ replacesCandidateId: true })
const TEMPLATE_FAMILY: Record<
  (typeof TEMPLATE_CODES)[number],
  MathProblemSpec["family"]
> = {
  "fraction-addition-v1": "fraction_addition",
  "percentage-of-quantity-v1": "percentage_of_quantity",
  "rectangle-area-v1": "rectangle_area",
  "triangle-third-angle-v1": "triangle_third_angle",
}
const REPLACEMENT_SEARCH_LIMIT = 200
const pageSchema = z.strictObject({
  limit: z
    .string()
    .regex(/^\d+$/u)
    .transform(Number)
    .pipe(adminPaginationSchema.shape.limit)
    .default(25),
  cursor: z.uuid().nullable().default(null),
})
const candidateStatuses = [
  "draft",
  "in_review",
  "approved",
  "rejected",
  "regeneration_requested",
] as const
const candidatePageSchema = z.strictObject({
  limit: pageSchema.shape.limit,
  cursor: pageSchema.shape.cursor,
  status: z.enum(candidateStatuses).optional(),
  requestId: z.uuid().optional(),
  unimported: z.enum(["true", "false"]).optional(),
})
const detailQuerySchema = z.strictObject({
  includeAudit: z.enum(["true", "false"]).optional(),
})
const reasonSchema = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine(databaseText)
  .optional()
const reviewSchema = z.strictObject({
  decision: z.enum(["approved", "rejected", "regeneration_requested"]),
  reason: reasonSchema,
})
type ReviewDecision = "approved" | "rejected" | "regeneration_requested"
const wording = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .refine(databaseText)
  .refine((value) => !/[<>\\]|(?:https?:|www\.)/iu.test(value))
const enrichmentSchema = z.strictObject({
  prompt: wording,
  explanation: wording,
})
type Brief = z.infer<typeof briefSchema>
type Batch = z.infer<typeof batchSchema>
type TemplateCode = Batch["templateCode"]
type ArithmeticTemplateCode = Exclude<
  TemplateCode,
  "rectangle-area-v1" | "triangle-third-angle-v1"
>
type Problem = ReturnType<typeof makeProblem> | GeometryProblem

export interface MathEnrichmentProvider {
  readonly provider: string
  readonly model: string
  enrich(
    brief: Brief,
    spec: MathProblemSpec,
    signal: AbortSignal,
    idempotencyKey: string,
  ): Promise<unknown>
}

export const MATH_WORDING_PROVIDER = "MATH_WORDING_PROVIDER"

// An offline adapter keeps the first two templates usable without a provider account.
export const templateWordingProvider: MathEnrichmentProvider = {
  provider: "local",
  model: "template-v1",
  enrich(_brief, spec) {
    if (isGeometryFamily(spec.family)) {
      return Promise.resolve(geometryWording(spec))
    }

    return Promise.resolve(
      spec.family === "fraction_addition"
        ? {
            prompt: "Add the fractions.",
            explanation: "Keep the denominator and add the numerators.",
          }
        : {
            prompt: "Find the percentage of the given quantity.",
            explanation:
              "Multiply the quantity by the percentage divided by one hundred.",
          },
    )
  },
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)

  if (!result.success) {
    throw new ProblemException({
      type: "invalid_math_request",
      status: 400,
      title: "The math request failed validation.",
      issues: result.error.issues,
    })
  }

  return result.data
}
// PostgreSQL text/jsonb cannot represent NUL or unpaired UTF-16 surrogates.
function databaseText(value: string): boolean {
  return value.isWellFormed() && !value.includes("\0")
}
function missing(): ProblemException {
  return new ProblemException({
    type: "math_candidate_not_found",
    status: 404,
    title: "No such math candidate exists.",
  })
}

const withChecks = (candidate: CandidateDetail) => ({
  ...candidate,
  checks: candidateChecks(candidate),
})

function answer(numerator: number, denominator: number): MathAnswer {
  return {
    kind: denominator === 1 ? "integer" : "rational",
    numerator,
    denominator,
  }
}
function displayAnswer(value: MathAnswer) {
  return value.denominator === 1
    ? String(value.numerator)
    : `\\frac{${value.numerator}}{${value.denominator}}`
}

function makeProblem(code: ArithmeticTemplateCode, seed: string, index: number) {
  const offset = createHash("sha256").update(seed).digest().readUInt16BE(0)
  const n = (offset + index) % 24
  const fraction = code === "fraction-addition-v1"
  const denominator = fraction ? 4 + Math.floor(n / 4) : 1
  const left = fraction ? 1 + (n % 4) : [10, 25, 50][n % 3]
  const right = fraction ? 1 + (offset % 3) : 20 * (1 + Math.floor(n / 3))
  const numerator = fraction ? left + right : (left * right) / 100
  const result = answer(numerator, denominator)
  const expression: MathProblemSpec["expression"] = fraction
    ? {
        kind: "add",
        left: { kind: "fraction", numerator: left, denominator },
        right: { kind: "fraction", numerator: right, denominator },
      }
    : {
        kind: "multiply",
        left: { kind: "fraction", numerator: left, denominator: 100 },
        right: { kind: "integer", value: right },
      }
  const exprTex = fraction
    ? `\\frac{${left}}{${denominator}}+\\frac{${right}}{${denominator}}`
    : `${left}\\%\\times ${right}`
  const correctIndex = (offset + index) % 4
  const answers = Array.from({ length: 4 }, (_, position) => {
    const delta = (position - correctIndex + 4) % 4

    return {
      answer: answer(numerator + delta, denominator),
      isCorrect: delta === 0,
    }
  })
  const spec: MathProblemSpec = {
    family: fraction ? "fraction_addition" : "percentage_of_quantity",
    seed: `${seed}:${index}`,
    variables: {},
    expression,
    answer: result,
    constraints: { min: 0, max: 200, nonNegative: true },
    choices: answers,
  }
  const choices = answers.map((choice) => {
    const tex = displayAnswer(choice.answer)
    const label =
      choice.answer.denominator === 1
        ? String(choice.answer.numerator)
        : `${choice.answer.numerator}/${choice.answer.denominator}`

    return {
      label,
      labelBlocks: [{ kind: "math" as const, tex, display: false }],
      isCorrect: choice.isCorrect,
    }
  })

  return { spec, exprTex, choices }
}

async function enrichCandidate(
  adapter: MathEnrichmentProvider,
  brief: Brief,
  problem: Problem,
  leaseSignal: AbortSignal,
  idempotencyKey: string,
): Promise<GenerationCandidateInput> {
  const { spec } = problem
  leaseSignal.throwIfAborted()
  const signal = AbortSignal.any([leaseSignal, AbortSignal.timeout(10_000)])
  const cancelled = Promise.withResolvers<never>()
  const onAbort = () => cancelled.reject(new Error("Provider timed out"))
  signal.addEventListener("abort", onAbort, { once: true })
  let rawResponse: unknown = undefined

  try {
    rawResponse = await Promise.race([
      adapter.enrich(
        structuredClone(brief),
        structuredClone(spec),
        signal,
        idempotencyKey,
      ),
      cancelled.promise,
    ])
  } catch (error) {
    leaseSignal.throwIfAborted()

    return {
      providerFailure: "Provider request failed",
      rawResponse: error instanceof Error ? error.message : error,
    }
  } finally {
    signal.removeEventListener("abort", onAbort)
  }

  const parsed = enrichmentSchema.safeParse(rawResponse)

  if (!parsed.success) {
    return {
      canonicalSpec: spec,
      validationErrors: ["Provider wording failed the presentation schema"],
      rawResponse,
    }
  }

  if ("solutionTex" in problem) {
    return geometryCandidate(problem, parsed.data, rawResponse)
  }

  const { exprTex, choices } = problem
  const mathBlock = (tex: string): ContentBlock => ({
    kind: "math",
    tex,
    display: false,
  })

  return {
    canonicalSpec: spec,
    rawResponse,
    presentation: {
      promptBlocks: [
        { kind: "text", value: parsed.data.prompt },
        mathBlock(exprTex),
      ],
      solutionBlocks: [
        { kind: "text", value: parsed.data.explanation },
        mathBlock(`${exprTex}=${displayAnswer(spec.answer)}`),
      ],
      choices,
    },
  }
}

@Injectable()
export class MathGenerationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MathGenerationService.name)
  private timer?: NodeJS.Timeout
  private running?: Promise<void>
  private stopping = false
  constructor(
    @Inject(REQUEST_POOL) private readonly pool: PgPool,
    @Inject(JOB_POOL) private readonly jobs: PgPool,
    @Inject(MATH_WORDING_PROVIDER)
    private readonly adapter: MathEnrichmentProvider,
  ) {}

  onModuleInit() {
    // Periodic claims also pick up work queued before startup or left with an expired lease.
    this.timer = setInterval(() => this.wakeWorker(), 5_000)
    this.timer.unref()
  }
  async onModuleDestroy() {
    this.stopping = true
    clearInterval(this.timer)
    await this.running
  }
  private wakeWorker() {
    if (!this.running && !this.stopping) {
      this.running = this.drain()
        .catch(() =>
          this.logger.error("Unable to process the math generation queue"),
        )
        .finally(() => {
          this.running = undefined
        })
    }
  }
  private async drain() {
    while (!this.stopping) {
      // eslint-disable-next-line no-await-in-loop -- Claim the next batch after the current one finishes.
      const claim = await claimQueuedGenerationRequest(this.jobs)

      if (!claim) {
        return
      }

      // eslint-disable-next-line no-await-in-loop -- One active lease per worker.
      await this.processClaim(claim)
    }
  }
  private async processClaim(claim: GenerationClaim) {
    const lease = new AbortController()
    const heartbeat: { pending?: Promise<void> } = {}
    const timer = setInterval(() => {
      heartbeat.pending ??= renewGenerationClaim(this.jobs, claim)
        .then((owned) => {
          if (!owned) {
            lease.abort()
          }
        })
        .catch(() => lease.abort())
        .finally(() => {
          delete heartbeat.pending
        })
    }, 60_000)
    let outcomes: GenerationCandidateInput[] = []

    try {
      outcomes = await this.generate(claim, lease.signal)
    } catch (error) {
      outcomes = [
        {
          providerFailure: "Provider request failed",
          rawResponse: error instanceof Error ? error.message : error,
        },
      ]
    } finally {
      clearInterval(timer)
      await heartbeat.pending
    }

    lease.signal.throwIfAborted()
    await completeGenerationRequest(this.jobs, claim, outcomes)
  }
  private async problemFor(
    batch: Batch,
    seed: string,
    index: number,
  ): Promise<Problem> {
    const build = (position: number): Problem =>
      isGeometryTemplate(batch.templateCode)
        ? makeGeometryProblem(batch.templateCode, seed, position)
        : makeProblem(batch.templateCode, seed, position)

    if (!batch.replacesCandidateId) {
      return build(index)
    }

    // A replacement must be a different problem from every one already held.
    // Probes run one at a time, each a single pooled query (the job pool has 2 connections).
    for (let step = 0; step < REPLACEMENT_SEARCH_LIMIT; step += 1) {
      const problem = build(index + step)

      // eslint-disable-next-line no-await-in-loop -- Probe candidates in order.
      if (!(await isMathProblemTaken(this.jobs, problem.spec))) {
        return problem
      }
    }

    // Everything nearby is taken: let the duplicate rule reject it visibly.
    return build(index)
  }
  private async generate(request: GenerationClaim, leaseSignal: AbortSignal) {
    const batch = batchSchema.parse(request.parameters)

    if (
      request.provider !== this.adapter.provider ||
      request.model !== this.adapter.model ||
      request.promptTemplateVersion !== "1"
    ) {
      throw new Error(
        "Recorded wording provider or template version is unavailable",
      )
    }

    const outcomes: GenerationCandidateInput[] = []
    for (let index = 0; index < batch.count; index += 1) {
      // eslint-disable-next-line no-await-in-loop -- Probe the replacement search in batch order.
      const problem = await this.problemFor(batch, request.seed, index)
      outcomes.push(
        // eslint-disable-next-line no-await-in-loop -- Bound provider concurrency and preserve batch order.
        await enrichCandidate(
          this.adapter,
          batch.curriculumBrief,
          problem,
          leaseSignal,
          `math-generation:${request.id}:${index}`,
        ),
      )
    }

    return outcomes
  }
  async createRequest(body: unknown, actor: AuditActor) {
    const batch = parse(requestSchema, body)
    const request = await withTransaction(this.pool, async (tx) => {
      const template = await tx.query<{ id: string }>(
        `INSERT INTO math_problem_template (name,version,family) VALUES ($1,'1',$2)
        ON CONFLICT (name,version) DO UPDATE SET name=EXCLUDED.name RETURNING id`,
        [batch.templateCode, TEMPLATE_FAMILY[batch.templateCode]],
      )
      const job = await createGenerationRequest(tx, {
        templateId: template.rows[0].id,
        parameters: batch,
        provider: this.adapter.provider,
        model: this.adapter.model,
        promptTemplateVersion: "1",
        seed: randomUUID(),
      })
      await insertAdminAudit(tx, actor, {
        action: "math_generation_requested",
        resourceType: "math_generation_request",
        resourceId: job.id,
        metadata: { templateCode: batch.templateCode, count: batch.count },
      })

      return job
    })
    this.wakeWorker()

    return {
      requestId: request.id,
      status: "queued" as const,
      candidatesUrl: `/api/admin/math/generation-requests/${request.id}/candidates`,
    }
  }
  /**
   * The one review transition: a conditional update from the allowed statuses
   * inside the caller's transaction, then the decision's audit row. A caller
   * that lost a race matches nothing and gets 409 (404 if the row is gone).
   */
  private async transition(
    tx: PgQueryable,
    id: string,
    from: readonly string[],
    to: ReviewDecision,
    actor: AuditActor,
    reason: string | undefined,
  ) {
    const claimed = await tx.query(
      `UPDATE ai_generation_candidate SET status=$2, reviewer_subject=$3,
        reviewed_at=now(), updated_at=now(), validator_reports=(
          CASE WHEN validator_reports IS NULL THEN '{}'::jsonb
               WHEN jsonb_typeof(validator_reports)='object' THEN validator_reports
               ELSE jsonb_build_object('previousReports',validator_reports) END
        ) || jsonb_build_object('reviewReason',$4::text)
        WHERE id=$1 AND status = ANY($5::text[])`,
      [id, to, actor.subject, reason ?? null, from],
    )

    if (!claimed.rowCount) {
      const exists = await tx.query(
        "SELECT 1 FROM ai_generation_candidate WHERE id=$1",
        [id],
      )

      throw exists.rowCount
        ? new ProblemException({
            type: "invalid_candidate_transition",
            status: 409,
            title: "This candidate cannot make the requested review transition.",
          })
        : missing()
    }

    await insertAdminAudit(tx, actor, {
      action: "math_candidate_reviewed",
      resourceType: "math_candidate",
      resourceId: id,
      metadata: { decision: to, ...(reason === undefined ? {} : { reason }) },
    })
  }
  /**
   * "Ask again": the candidate leaves review and one replacement is queued.
   * The conditional update is what makes a double click or two admins safe:
   * the second caller waits on the row, re-reads a status that is no longer
   * `in_review`, matches nothing and gets 409, so only one replacement exists.
   */
  async requestReplacement(
    id: string,
    rawReason: unknown,
    actor: AuditActor,
  ) {
    if (!z.uuid().safeParse(id).success) {
      throw missing()
    }

    const reason = parse(reasonSchema, rawReason)
    const request = await withTransaction(this.pool, async (tx) => {
      await this.transition(
        tx,
        id,
        ["in_review"],
        "regeneration_requested",
        actor,
        reason,
      )
      const replacement = await createReplacementGenerationRequest(tx, id)

      if (!replacement) {
        throw missing()
      }

      await insertAdminAudit(tx, actor, {
        action: "math_generation_requested",
        resourceType: "math_generation_request",
        resourceId: replacement.id,
        metadata: { replacesCandidateId: id },
      })

      return replacement
    })
    this.wakeWorker()

    return { requestId: request.id }
  }
  requests(query: unknown) {
    return listGenerationRequests(this.pool, parse(pageSchema, query))
  }
  async candidates(id: string) {
    const exists =
      z.uuid().safeParse(id).success &&
      (
        await this.pool.query(
          "SELECT 1 FROM ai_generation_request WHERE id=$1",
          [id],
        )
      ).rowCount

    if (!exists) {
      throw new ProblemException({
        type: "generation_request_not_found",
        status: 404,
        title: "No such generation request exists.",
      })
    }

    return listCandidates(this.pool, id)
  }
  async detail(id: string, query: unknown, actor: AuditActor) {
    const { includeAudit } = parse(detailQuerySchema, query)
    const audit = includeAudit === "true"
    const candidate =
      z.uuid().safeParse(id).success &&
      (await loadCandidateDetail(this.pool, id, { includeAudit: audit }))

    if (!candidate) {
      throw missing()
    }

    if (audit) {
      await insertAdminAudit(this.pool, actor, {
        action: "math_candidate_raw_viewed",
        resourceType: "math_candidate",
        resourceId: id,
      })
    }

    return withChecks(candidate)
  }
  candidatePage(query: unknown) {
    const { limit, cursor, status, requestId, unimported } = parse(
      candidatePageSchema,
      query,
    )

    return listCandidatePage(
      this.pool,
      { status, requestId, unimported: unimported === "true" },
      { limit, cursor },
    )
  }

  async review(id: string, body: unknown, actor: AuditActor) {
    const decision = parse(reviewSchema, body)

    if (!z.uuid().safeParse(id).success) {
      throw missing()
    }

    if (decision.decision === "regeneration_requested") {
      // "Ask again" is one transition, owned by requestReplacement.
      await this.requestReplacement(id, decision.reason, actor)
      const updated = await loadCandidateDetail(this.pool, id)

      if (!updated) {
        throw missing()
      }

      return withChecks(updated)
    }

    // The repository's standalone review commits its own transaction. This HTTP
    // decision must commit together with the immutable audit entry.
    const updated = await withTransaction(this.pool, async (tx) => {
      const { rows } = await tx.query<
        Pick<CandidateDetail, "status" | "validation" | "canonicalSpec"> & {
          ownsContent: boolean
        }
      >(
        `SELECT status, validator_reports->'validation' AS validation, canonical_spec AS "canonicalSpec",
                content_hash = math_candidate_content_hash(canonical_spec) AS "ownsContent"
           FROM ai_generation_candidate WHERE id=$1 FOR UPDATE`,
        [id],
      )
      const candidate = rows.at(0)

      if (!candidate) {
        throw missing()
      }

      const canReview =
        decision.decision === "rejected"
          ? candidate.status === "in_review" || candidate.status === "draft"
          : candidate.status === "in_review" &&
            candidate.validation?.valid === true &&
            candidate.ownsContent &&
            candidate.canonicalSpec !== null &&
            verifyMathProblem(candidate.canonicalSpec).valid

      if (!canReview) {
        throw new ProblemException({
          type: "invalid_candidate_transition",
          status: 409,
          title: "This candidate cannot make the requested review transition.",
        })
      }

      await this.transition(
        tx,
        id,
        [candidate.status],
        decision.decision,
        actor,
        decision.reason,
      )
      const result = await loadCandidateDetail(tx, id)

      if (!result) {
        throw missing()
      }

      return result
    })

    return withChecks(updated)
  }
}
