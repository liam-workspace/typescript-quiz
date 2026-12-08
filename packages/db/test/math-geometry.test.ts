import { GEOMETRY_CONSTRAINTS, type MathProblemSpec } from "@pp/common"
import type pg from "pg"
import { expect, it, vi } from "vitest"
import {
  createGenerationRequest,
  createReplacementGenerationRequest,
  importApprovedMathCandidates,
  insertGenerationCandidate,
  isMathProblemTaken,
  listCandidatePage,
  listCandidates,
  listGenerationRequests,
  reviewCandidate,
  type CandidatePresentation,
} from "../src/admin.js"
import { InvalidCursorError } from "../src/repositories/catalog.repository.js"
import { withDatabase } from "./helpers/database.js"

vi.setConfig({ testTimeout: 30_000 })

const int = (value: number) => ({ kind: "integer" as const, value })
const ans = (n: number) => ({
  kind: "integer" as const,
  numerator: n,
  denominator: 1,
})
const text = (value: string) => ({ kind: "text" as const, value })
const math = (tex: string) => ({ kind: "math" as const, tex, display: false })

const geoRequest = {
  parameters: {
    templateCode: "rectangle-area-v1",
    count: 2,
    curriculumBrief: {
      level: "primary-step-1",
      objectiveTags: ["area"],
      language: "en",
      difficulty: "introductory",
      solutionPolicy: "after_test",
    },
  },
  provider: "test",
  model: "math",
  promptTemplateVersion: "1",
  seed: "geo",
}

/** Rectangle spec with four choices; the correct one is first. */
function rectSpec(w: number, h: number): MathProblemSpec {
  const wrong = [2 * (w + h), w + h, w * h + w]

  return {
    family: "rectangle_area",
    seed: `geo:${w}x${h}`,
    variables: {},
    expression: { kind: "multiply", left: int(w), right: int(h) },
    answer: ans(w * h),
    constraints: GEOMETRY_CONSTRAINTS.rectangle_area,
    figure: { kind: "rect", w, h },
    choices: [w * h, ...wrong].map((n, i) => ({
      answer: ans(n),
      isCorrect: i === 0,
    })),
  }
}

function rectPresentation(w: number, h: number): CandidatePresentation {
  const spec = rectSpec(w, h)

  return {
    promptBlocks: [text("What is the area of this rectangle?")],
    choices: (spec.choices ?? []).map((c) => ({
      label: `${c.answer.numerator} cm²`,
      labelBlocks: [text(`${c.answer.numerator} cm²`)],
      isCorrect: c.isCorrect,
    })),
    solutionBlocks: [
      text("Area is length times width."),
      math(`${w} \\times ${h} = ${w * h}`),
    ],
  }
}

it("gives a geometry candidate a content hash and enforces the duplicate rule", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    const first = await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(8, 5),
      presentation: rectPresentation(8, 5),
    })
    const again = await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: { ...rectSpec(8, 5), seed: "other-seed" },
      presentation: rectPresentation(8, 5),
    })
    const swapped = await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(5, 8),
      presentation: rectPresentation(5, 8),
    })

    expect(first.status).toBe("in_review")
    expect(first.contentHash).toMatch(/^[0-9a-f]{64}$/u)
    expect(again).toMatchObject({
      status: "rejected",
      validation: { source: "duplicate", duplicateContentHash: first.contentHash },
    })
    expect(swapped.status).toBe("in_review")
    expect(swapped.contentHash).not.toBe(first.contentHash)
  })
})

it("still returns no hash for a family it does not know", async () => {
  await withDatabase(async (pool) => {
    const { rows } = await pool.query<{ known: string | null; unknown: string | null }>(
      `SELECT math_candidate_content_hash($1::jsonb) AS known,
              math_candidate_content_hash($2::jsonb) AS unknown`,
      [
        JSON.stringify(rectSpec(8, 5)),
        JSON.stringify({ ...rectSpec(8, 5), family: "circle_area" }),
      ],
    )

    expect(rows[0].known).toMatch(/^[0-9a-f]{64}$/u)
    expect(rows[0].unknown).toBeNull()

    const triangle = await pool.query<{ hash: string | null }>(
      "SELECT math_candidate_content_hash($1::jsonb) AS hash",
      [JSON.stringify({ ...rectSpec(8, 5), family: "triangle_third_angle" })],
    )

    expect(triangle.rows[0].hash).toMatch(/^[0-9a-f]{64}$/u)
  })
})

it("reports family and figure on every candidate summary", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(8, 5),
      presentation: rectPresentation(8, 5),
    })
    await insertGenerationCandidate(pool, {
      requestId: job.id,
      providerFailure: "Provider request failed",
    })

    expect(await listCandidates(pool, job.id)).toMatchObject([
      { family: "rectangle_area", figure: { kind: "rect", w: 8, h: 5 } },
      { family: null, figure: null },
    ])
  })
})

it("counts candidates on each listed request", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(8, 5),
      presentation: rectPresentation(8, 5),
    })
    await insertGenerationCandidate(pool, {
      requestId: job.id,
      providerFailure: "Provider request failed",
    })
    const empty = await createGenerationRequest(pool, { ...geoRequest, seed: "e" })

    const page = await listGenerationRequests(pool)

    expect(page.items.find((r) => r.id === job.id)).toMatchObject({
      candidateCount: 2,
      validCount: 1,
      inReviewCount: 1,
    })
    expect(page.items.find((r) => r.id === empty.id)).toMatchObject({
      candidateCount: 0,
      validCount: 0,
      inReviewCount: 0,
    })
  })
})

it("pages candidates across requests by status, oldest first for the review queue", async () => {
  await withDatabase(async (pool) => {
    const a = await createGenerationRequest(pool, geoRequest)
    const b = await createGenerationRequest(pool, { ...geoRequest, seed: "b" })
    const ids: string[] = []

    for (const [job, w] of [[a, 8], [a, 9], [b, 10]] as const) {
      const row = await insertGenerationCandidate(pool, {
        requestId: job.id,
        canonicalSpec: rectSpec(w, 4),
        presentation: rectPresentation(w, 4),
      })
      ids.push(row.id)
    }

    await reviewCandidate(pool, { candidateId: ids[2], decision: "approved", reviewerSubject: "r" })

    const first = await listCandidatePage(pool, { status: "in_review" }, { limit: 1, cursor: null })

    expect(first.items.map((c) => c.id)).toEqual([ids[0]])
    expect(first.nextCursor).toBe(ids[0])

    const second = await listCandidatePage(pool, { status: "in_review" }, { limit: 1, cursor: first.nextCursor })

    expect(second.items.map((c) => c.id)).toEqual([ids[1]])
    expect(second.nextCursor).toBeNull()
    expect((await listCandidatePage(pool, { requestId: b.id })).items.map((c) => c.id)).toEqual([ids[2]])
    expect((await listCandidatePage(pool, { status: "approved", unimported: true })).items.map((c) => c.id)).toEqual([ids[2]])
    await expect(
      listCandidatePage(pool, {}, { limit: 5, cursor: "not-a-uuid" }),
    ).rejects.toBeInstanceOf(InvalidCursorError)
  })
})

it("leaves imported candidates out of the unimported filter", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    const ratio = await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: {
        family: "ratio",
        expression: {
          kind: "divide",
          left: int(6),
          right: int(8),
        },
        answer: { kind: "rational", numerator: 3, denominator: 4 },
        seed: "ratio",
        constraints: { min: 0, max: 10, nonNegative: true },
        variables: {},
      },
      presentation: {
        promptBlocks: [math("\\frac{6}{8}")],
        choices: [
          { label: "3:4", labelBlocks: [math("\\frac{3}{4}")], isCorrect: true },
          { label: "4:3", labelBlocks: [text("4:3")], isCorrect: false },
        ],
        solutionBlocks: [text("Divide both terms by two.")],
      },
    })
    const rect = await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(8, 4),
      presentation: rectPresentation(8, 4),
    })

    for (const id of [ratio.id, rect.id]) {
      await reviewCandidate(pool, {
        candidateId: id,
        decision: "approved",
        reviewerSubject: "r",
      })
    }

    await importApprovedMathCandidates(pool, {
      candidateIds: [ratio.id],
      actor: { subject: "admin", clientId: "quiz-admin-web" },
      title: "Ratios",
      slug: "ratios",
      durationSeconds: 60,
    })

    const page = await listCandidatePage(pool, {
      status: "approved",
      unimported: true,
    })

    expect(page.items.map((c) => c.id)).toEqual([rect.id])
    expect(
      (await listCandidatePage(pool, { status: "approved" })).items,
    ).toHaveLength(2)
  })
})

it("queues a one-question replacement that copies its source request", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    const other = await createGenerationRequest(pool, {
      ...geoRequest,
      model: "other",
      seed: "other",
    })
    const candidate = await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(8, 5),
      presentation: rectPresentation(8, 5),
    })
    await insertGenerationCandidate(pool, {
      requestId: other.id,
      canonicalSpec: rectSpec(9, 5),
      presentation: rectPresentation(9, 5),
    })

    const replacement = await createReplacementGenerationRequest(pool, candidate.id)

    expect(replacement).toMatchObject({
      status: "queued",
      provider: "test",
      model: "math",
      promptTemplateVersion: "1",
      parameters: {
        templateCode: "rectangle-area-v1",
        count: 1,
        replacesCandidateId: candidate.id,
      },
    })
    expect(replacement?.seed).not.toBe(job.seed)
    expect(replacement?.id).not.toBe(job.id)
    expect(replacement?.id).not.toBe(other.id)
    expect(
      await createReplacementGenerationRequest(pool, "00000000-0000-4000-8000-000000000000"),
    ).toBeNull()
    expect(await createReplacementGenerationRequest(pool, "not-a-uuid")).toBeNull()
    const queued = await listGenerationRequests(pool, { limit: 10, cursor: null })

    expect(queued.items).toHaveLength(3)
    expect(queued.items.map((r) => r.id)).toEqual(
      expect.arrayContaining([job.id, other.id, replacement?.id]),
    )
  })
})

it("knows which problems the queue already holds", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(8, 5),
      presentation: rectPresentation(8, 5),
    })
    await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(7, 3),
      presentation: rectPresentation(7, 3),
    })

    expect(await isMathProblemTaken(pool, rectSpec(8, 5))).toBe(true)
    expect(await isMathProblemTaken(pool, rectSpec(7, 3))).toBe(true)
    expect(await isMathProblemTaken(pool, { ...rectSpec(8, 5), seed: "x" })).toBe(true)
    expect(await isMathProblemTaken(pool, rectSpec(9, 5))).toBe(false)
  })
})
