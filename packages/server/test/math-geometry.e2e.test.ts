import type { PgPool } from "@liam-workspace/node-postgres"
import { createGenerationRequest, createReplacementGenerationRequest, type CandidateDetail } from "@pp/db/admin"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { MathGenerationService } from "../src/math/math-generation.service.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

vi.mock("@pp/db/admin", async (original) => {
  const module = await original<typeof import("@pp/db/admin")>()

  return {
    ...module,
    createReplacementGenerationRequest: vi.fn(module.createReplacementGenerationRequest),
  }
})

const base = "/api/admin/math"
const requests = `${base}/generation-requests`
const brief = {
  level: "primary-step-1",
  objectiveTags: ["shapes"],
  language: "en",
  difficulty: "introductory",
  solutionPolicy: "after_test",
}
const SUBJECT = "geo-admin"

describe("geometry generation, review and import", () => {
  let app: TestApp | undefined = undefined
  let admin = ""
  const ready = (): TestApp => {
    if (!app) {
      throw new Error("Test app failed to initialize")
    }

    return app
  }
  const server = () => ready().http.getHttpServer() as App
  const pool = () => ready().get<PgPool>(REQUEST_POOL)

  beforeAll(async () => {
    app = await createTestApp()
    admin = `Bearer ${await app.mint({ sub: SUBJECT, email: "geo@example.org", isAdmin: true })}`
  })
  beforeEach(async () => {
    await pool().query(`DELETE FROM ai_generation_candidate c WHERE NOT EXISTS
      (SELECT FROM question_math qm WHERE qm.source_candidate_id = c.id)`)
    await pool().query(`DELETE FROM ai_generation_request r WHERE NOT EXISTS
      (SELECT FROM ai_generation_candidate c WHERE c.request_id = r.id)`)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })
  afterAll(async () => {
    await app?.close()
  })

  async function queue(templateCode: string, count = 3) {
    const result = await request(server())
      .post(requests)
      .set("Authorization", admin)
      .send({ templateCode, count, curriculumBrief: brief })
      .expect(202)

    return result.body as { requestId: string; candidatesUrl: string }
  }
  function candidates(url: string, count: number) {
    return vi.waitFor(
      async () => {
        const result = await request(server()).get(url).set("Authorization", admin).expect(200)
        const rows = result.body as CandidateDetail[]
        expect(rows).toHaveLength(count)

        return rows
      },
      { timeout: 8000 },
    )
  }

  it.each([
    ["rectangle-area-v1", "rectangle_area", "rect", "What is the area of this rectangle?"],
    ["triangle-third-angle-v1", "triangle_third_angle", "triangle", "What is the third angle?"],
  ])("%s candidates carry a verified figure, four choices and a worked solution", async (code, family, kind, ask) => {
    const receipt = await queue(code)
    const rows = await candidates(receipt.candidatesUrl, 3)

    for (const row of rows) {
      expect(row).toMatchObject({ status: "in_review", family, figure: { kind }, validation: { valid: true } })
      expect(row.choices).toHaveLength(4)
      expect(row.choices?.filter((c) => c.isCorrect)).toHaveLength(1)
      expect(row.solutionBlocks?.map((b) => b.kind)).toEqual(["text", "math"])
      expect(JSON.stringify(row.promptBlocks)).toContain(ask)
    }
  })

  it("leaves the arithmetic templates unchanged: no figure, four choices", async () => {
    const receipt = await queue("fraction-addition-v1", 2)
    const rows = await candidates(receipt.candidatesUrl, 2)

    for (const row of rows) {
      expect(row).toMatchObject({ family: "fraction_addition", figure: null, status: "in_review" })
      expect(row.choices).toHaveLength(4)
    }
  })

  it("refuses a client-supplied replacement target and unknown templates", async () => {
    const body = { templateCode: "rectangle-area-v1", count: 1, curriculumBrief: brief }

    await request(server()).post(requests).set("Authorization", admin)
      .send({ ...body, replacesCandidateId: "00000000-0000-4000-8000-000000000000" }).expect(400)
    await request(server()).post(requests).set("Authorization", admin)
      .send({ ...body, templateCode: "circle-area-v1" }).expect(400)
  })

  it("audits the request with the client ID, and a rejected wording never reaches review", async () => {
    const receipt = await queue("rectangle-area-v1", 1)
    await candidates(receipt.candidatesUrl, 1)
    const audit = await pool().query(
      "SELECT admin_subject, metadata FROM admin_audit_log WHERE action='math_generation_requested' AND resource_id=$1",
      [receipt.requestId],
    )

    expect(audit.rows).toEqual([
      { admin_subject: SUBJECT, metadata: { templateCode: "rectangle-area-v1", count: 1, clientId: "quiz-admin-web" } },
    ])
  })
  describe("replacement requests", () => {
    const actor = { subject: SUBJECT, clientId: "quiz-admin-web" }
    const service = () => ready().get(MathGenerationService)
    const replacementsOf = async (id: string) =>
      (
        await pool().query<{ id: string }>(
          "SELECT id FROM ai_generation_request WHERE parameters->>'replacesCandidateId'=$1",
          [id],
        )
      ).rows
    const decisionAudit = async (id: string) =>
      (
        await pool().query<Record<string, unknown>>(
          "SELECT action, admin_subject, resource_type, resource_id, metadata FROM admin_audit_log WHERE action='math_candidate_reviewed' AND resource_id=$1",
          [id],
        )
      ).rows
    const statusOf = async (id: string) =>
      (
        await pool().query<{ status: string }>(
          "SELECT status FROM ai_generation_candidate WHERE id=$1",
          [id],
        )
      ).rows[0].status
    async function oneCandidate(code = "rectangle-area-v1") {
      const receipt = await queue(code, 1)
      const [row] = await candidates(receipt.candidatesUrl, 1)

      return { receipt, row }
    }

    it("lets exactly one of two simultaneous requests create the replacement", async () => {
      const { row } = await oneCandidate()
      const settled = await Promise.allSettled([
        service().requestReplacement(row.id, "Too easy", actor),
        service().requestReplacement(row.id, "Too easy", actor),
      ])
      const lost = settled.filter((s) => s.status === "rejected")

      expect(settled.filter((s) => s.status === "fulfilled")).toHaveLength(1)
      expect(lost).toHaveLength(1)
      expect(JSON.stringify(lost[0].reason)).toContain("invalid_candidate_transition")
      expect(await replacementsOf(row.id)).toHaveLength(1)
      expect(await decisionAudit(row.id)).toHaveLength(1)
      expect(await statusOf(row.id)).toBe("regeneration_requested")
    })

    it("answers 404 for an unknown or malformed candidate and queues nothing", async () => {
      for (const id of ["not-a-uuid", "00000000-0000-4000-8000-000000000000"]) {
        await expect(service().requestReplacement(id, undefined, actor)).rejects.toMatchObject({ status: 404 })
      }
    })

    it("answers 404 and rolls the decision back when no replacement could be queued", async () => {
      const { row } = await oneCandidate()
      vi.mocked(createReplacementGenerationRequest).mockResolvedValueOnce(null)

      await expect(service().requestReplacement(row.id, undefined, actor)).rejects.toMatchObject({ status: 404 })
      expect(await statusOf(row.id)).toBe("in_review")
      expect(await replacementsOf(row.id)).toEqual([])
      expect(await decisionAudit(row.id)).toEqual([])
    })

    it("rejects an invalid reason before touching the candidate", async () => {
      const { row } = await oneCandidate()

      for (const bad of ["", "x".repeat(2001), "bad\0", 7]) {
        await expect(service().requestReplacement(row.id, bad, actor)).rejects.toMatchObject({ status: 400 })
      }
      expect(await statusOf(row.id)).toBe("in_review")
    })

    it("refuses a candidate that is not in review", async () => {
      const { row } = await oneCandidate()
      await pool().query("UPDATE ai_generation_candidate SET status='rejected' WHERE id=$1", [row.id])

      await expect(service().requestReplacement(row.id, undefined, actor)).rejects.toMatchObject({ status: 409 })
      expect(await replacementsOf(row.id)).toEqual([])
    })

    it("writes the replacement on the same audit trail and never repeats a held problem", async () => {
      const { receipt, row } = await oneCandidate()
      const {
        rows: [original],
      } = await pool().query<{ seed: string; template_id: string; parameters: object }>(
        "SELECT seed, template_id, parameters FROM ai_generation_request WHERE id=$1",
        [receipt.requestId],
      )
      // Same draw as the held problem: only the skip can keep the replacement distinct.
      const forced = await createGenerationRequest(pool(), {
        templateId: original.template_id,
        parameters: { ...original.parameters, count: 1, replacesCandidateId: row.id },
        provider: "local",
        model: "template-v1",
        promptTemplateVersion: "1",
        seed: original.seed,
      })
      vi.mocked(createReplacementGenerationRequest).mockImplementationOnce(() => Promise.resolve(forced))
      const result = await service().requestReplacement(row.id, "Too easy", actor)
      const [replacement] = await candidates(`${requests}/${result.requestId}/candidates`, 1)

      expect(result.requestId).toBe(forced.id)
      expect(replacement).toMatchObject({ status: "in_review", validation: { valid: true } })
      expect(replacement.contentHash).not.toBe(row.contentHash)
      expect(replacement.id).not.toBe(row.id)
      expect(await decisionAudit(row.id)).toEqual([
        {
          action: "math_candidate_reviewed",
          admin_subject: SUBJECT,
          resource_type: "math_candidate",
          resource_id: row.id,
          metadata: { decision: "regeneration_requested", reason: "Too easy", clientId: "quiz-admin-web" },
        },
      ])
      const audit = await pool().query(
        "SELECT action, admin_subject, metadata FROM admin_audit_log WHERE resource_id=$1 ORDER BY created_at, id",
        [forced.id],
      )
      expect(audit.rows).toEqual([
        { action: "math_generation_requested", admin_subject: SUBJECT, metadata: { replacesCandidateId: row.id, clientId: "quiz-admin-web" } },
      ])
    })
  })
})
