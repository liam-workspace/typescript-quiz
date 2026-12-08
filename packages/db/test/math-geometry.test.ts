import { GEOMETRY_CONSTRAINTS, type MathProblemSpec } from "@pp/common"
import type pg from "pg"
import { expect, it, vi } from "vitest"
import {
  createGenerationRequest,
  insertGenerationCandidate,
  type CandidatePresentation,
} from "../src/admin.js"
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
