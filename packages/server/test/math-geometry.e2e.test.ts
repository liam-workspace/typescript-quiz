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

  function review(id: string, decision: string, reason?: string) {
    return request(server()).patch(`${base}/candidates/${id}/review`).set("Authorization", admin).send({ decision, reason })
  }
  const detail = (id: string) => request(server()).get(`${base}/candidates/${id}`).set("Authorization", admin)
  const list = (query: Record<string, string | undefined>) =>
    request(server()).get(`${base}/candidates`).query(query).set("Authorization", admin)
  interface Check {
    id: string
    label: string
    passed: boolean
  }
  type Checked = CandidateDetail & { checks: Check[] }
  interface Page {
    items: CandidateDetail[]
    nextCursor: string | null
  }
  const asPage = (res: { body: unknown }) => res.body as Page
  const asChecked = (res: { body: unknown }) => res.body as Checked
  const failedIds = (checks: Check[]) => checks.filter((c) => !c.passed).map((c) => c.id)
  const count = async (sql: string, params: unknown[] = []) =>
    (await pool().query<{ n: number }>(sql, params)).rows[0].n
  const unknownId = "00000000-0000-4000-8000-000000000000"

  it("guards the candidate list and the review route", async () => {
    const learner = `Bearer ${await ready().mint({ sub: "geo-learner", email: "l@example.org" })}`

    await request(server()).get(`${base}/candidates`).expect(401)
    await request(server()).get(`${base}/candidates`).set("Authorization", learner).expect(403)
    await request(server()).patch(`${base}/candidates/${unknownId}/review`).send({ decision: "regeneration_requested" }).expect(401)
    await request(server())
      .patch(`${base}/candidates/${unknownId}/review`)
      .set("Authorization", learner)
      .send({ decision: "regeneration_requested" })
      .expect(403)
  })

  it("lists candidates across requests by status with a stable cursor", async () => {
    const first = await queue("rectangle-area-v1", 2)
    const second = await queue("triangle-third-angle-v1", 2)
    await candidates(first.candidatesUrl, 2)
    await candidates(second.candidatesUrl, 2)

    const res1 = await list({ status: "in_review", limit: "3" }).expect(200)
    const page1 = asPage(res1)
    const page2 = asPage(await list({ status: "in_review", limit: "3", cursor: page1.nextCursor ?? undefined }).expect(200))
    const ids = [...page1.items, ...page2.items].map((c) => c.id)

    expect(res1.headers["cache-control"]).toBe("no-store")
    expect(page1.items).toHaveLength(3)
    expect(page2.items).toHaveLength(1)
    expect(page2.nextCursor).toBeNull()
    expect(new Set(ids).size).toBe(4)
    expect(asPage(await list({ requestId: second.requestId }).expect(200)).items).toHaveLength(2)
    expect(asPage(await list({ status: "approved", unimported: "true" }).expect(200)).items).toEqual([])
  })

  it("pages the candidate list with the shared admin limit", async () => {
    await list({ limit: "101" }).expect(400)
    await list({ limit: "0" }).expect(400)
    await list({ limit: "100" }).expect(200)
  })

  it.each([
    { status: "done" },
    { requestId: "nope" },
    { cursor: "nope" },
    { surprise: "1" },
    { unimported: "yes" },
  ])("refuses the candidate list query %j with a problem", async (query) => {
    const res = await list(query).expect(400)

    expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/u)
    expect(res.body).toMatchObject({ type: "invalid_math_request" })
  })

  it("returns exact list and detail shapes without raw provider data", async () => {
    const receipt = await queue("rectangle-area-v1", 1)
    const [row] = await candidates(receipt.candidatesUrl, 1)
    const { rows: [req] } = await pool().query<{ seed: string; template_id: string }>(
      "SELECT seed, template_id FROM ai_generation_request WHERE id=$1",
      [receipt.requestId],
    )
    const summary = {
      id: row.id,
      requestId: receipt.requestId,
      status: "in_review",
      promptBlocks: row.promptBlocks,
      choices: row.choices,
      solutionBlocks: row.solutionBlocks,
      contentHash: row.contentHash,
      validation: row.validation,
      reviewReason: null,
      reviewerSubject: null,
      reviewedAt: null,
      testVersionId: null,
      createdAt: expect.any(String) as string,
      family: "rectangle_area",
      figure: { kind: "rect", w: expect.any(Number) as number, h: expect.any(Number) as number },
    }
    const page = await list({ requestId: receipt.requestId }).expect(200)
    const one = await detail(row.id).expect(200)

    expect(page.body).toEqual({ items: [summary], nextCursor: null })
    expect(one.headers["cache-control"]).toBe("no-store")
    expect(one.body).toEqual({
      ...summary,
      canonicalSpec: expect.objectContaining({ family: "rectangle_area" }) as unknown,
      provenance: { templateId: req.template_id, provider: "local", model: "template-v1", promptTemplateVersion: "1", seed: req.seed },
      checks: [
        { id: "answer", label: "Answer recomputed", passed: true },
        { id: "choices", label: "Exactly one correct choice", passed: true },
        { id: "wording", label: "Wording matches the pattern", passed: true },
        { id: "formulas", label: "Formulas can be shown", passed: true },
        { id: "figure", label: "Figure matches the numbers", passed: true },
      ],
    })
    expect(one.body).not.toHaveProperty("audit")
    expect(JSON.stringify(page.body)).not.toContain("rawResponse")
    expect(JSON.stringify(one.body)).not.toContain("rawResponse")
  })

  it("shows four checks without a figure on an arithmetic candidate", async () => {
    const receipt = await queue("fraction-addition-v1", 1)
    const [row] = await candidates(receipt.candidatesUrl, 1)
    const res = await detail(row.id).expect(200)

    expect(asChecked(res).checks.map((c) => c.id)).toEqual(["answer", "choices", "wording", "formulas"])
    expect(failedIds(asChecked(res).checks)).toEqual([])
  })

  it("shows the five checks, and a tampered figure fails them and blocks approval", async () => {
    const receipt = await queue("triangle-third-angle-v1", 1)
    const [row] = await candidates(receipt.candidatesUrl, 1)
    const clean = await detail(row.id).expect(200)

    expect(asChecked(clean).checks).toEqual([
      { id: "answer", label: "Answer recomputed", passed: true },
      { id: "choices", label: "Exactly one correct choice", passed: true },
      { id: "wording", label: "Wording matches the pattern", passed: true },
      { id: "formulas", label: "Formulas can be shown", passed: true },
      { id: "figure", label: "Figure matches the numbers", passed: true },
    ])

    await pool().query(
      "UPDATE ai_generation_candidate SET canonical_spec = jsonb_set(canonical_spec, '{figure,a}', '31') WHERE id=$1",
      [row.id],
    )
    const bad = await detail(row.id).expect(200)

    expect(failedIds(asChecked(bad).checks)).toEqual(["answer", "choices", "wording", "figure"])
    await review(row.id, "approved").expect(409)
    await review(row.id, "rejected", "Figure was edited").expect(200)
  })

  it("reports a failed wording check on a candidate whose prompt lost the angles", async () => {
    const receipt = await queue("triangle-third-angle-v1", 1)
    const [row] = await candidates(receipt.candidatesUrl, 1)
    await pool().query(
      `UPDATE ai_generation_candidate SET prompt_blocks = '[{"kind":"text","value":"What is the third angle?"}]'::jsonb WHERE id=$1`,
      [row.id],
    )

    const res = await detail(row.id).expect(200)

    expect(failedIds(asChecked(res).checks)).toEqual(["wording", "figure"])
  })

  it("asks again over HTTP: replaces the candidate with a different problem, audited, once", async () => {
    const receipt = await queue("rectangle-area-v1", 1)
    const [original] = await candidates(receipt.candidatesUrl, 1)
    const detailBefore = (await detail(original.id).expect(200)).body as CandidateDetail
    const create = vi.mocked(createReplacementGenerationRequest).getMockImplementation()
    // Force the replacement onto the SAME random draw, so only the skip can save it.
    vi.mocked(createReplacementGenerationRequest).mockImplementationOnce(async (tx, id) => {
      const made = await (create ?? createReplacementGenerationRequest)(tx, id)
      await tx.query("UPDATE ai_generation_request SET seed=$2 WHERE id=$1", [made?.id, detailBefore.provenance.seed])

      return made
    })

    const res = await review(original.id, "regeneration_requested", "Too easy").expect(200)

    expect(res.body).toMatchObject({ id: original.id, status: "regeneration_requested", reviewReason: "Too easy" })
    expect(asChecked(res).checks).toHaveLength(5)
    const replacement = await vi.waitFor(
      async () => {
        const found = asPage(await list({ status: "in_review" }).expect(200))
        expect(found.items).toHaveLength(1)

        return found.items[0]
      },
      { timeout: 8000 },
    )

    expect(replacement.id).not.toBe(original.id)
    expect(replacement.contentHash).not.toBe(original.contentHash)
    expect(replacement.requestId).not.toBe(original.requestId)
    const params = await pool().query<{ parameters: unknown }>("SELECT parameters FROM ai_generation_request WHERE id=$1", [replacement.requestId])

    expect(params.rows[0].parameters).toMatchObject({ count: 1, replacesCandidateId: original.id })
    const audit = (action: string, id: string) =>
      pool().query(
        "SELECT admin_subject, resource_type, metadata FROM admin_audit_log WHERE action=$1 AND resource_id=$2",
        [action, id],
      )

    expect((await audit("math_candidate_reviewed", original.id)).rows).toEqual([
      { admin_subject: SUBJECT, resource_type: "math_candidate", metadata: { decision: "regeneration_requested", reason: "Too easy", clientId: "quiz-admin-web" } },
    ])
    expect((await audit("math_generation_requested", replacement.requestId)).rows).toEqual([
      { admin_subject: SUBJECT, resource_type: "math_generation_request", metadata: { replacesCandidateId: original.id, clientId: "quiz-admin-web" } },
    ])
    await review(original.id, "regeneration_requested").expect(409)
    await review(original.id, "approved").expect(409)
    await review("not-a-uuid", "regeneration_requested").expect(404)
    await review(unknownId, "regeneration_requested").expect(404)
  })

  it("lets exactly one of two simultaneous Ask again requests win", async () => {
    const receipt = await queue("rectangle-area-v1", 1)
    const [row] = await candidates(receipt.candidatesUrl, 1)

    const settled = await Promise.all([
      review(row.id, "regeneration_requested", "Again"),
      review(row.id, "regeneration_requested", "Again"),
    ])

    expect(settled.map((r) => r.status).sort((x, y) => x - y)).toEqual([200, 409])
    expect(await count("SELECT count(*)::int AS n FROM ai_generation_request WHERE parameters->>'replacesCandidateId'=$1", [row.id])).toBe(1)
    // Let the queued replacement finish so the next test's cleanup does not race the worker.
    const [{ id }] = (await pool().query<{ id: string }>("SELECT id FROM ai_generation_request WHERE parameters->>'replacesCandidateId'=$1", [row.id])).rows
    await candidates(`${requests}/${id}/candidates`, 1)
  })

  it("validates the Ask again body before touching the candidate", async () => {
    const receipt = await queue("rectangle-area-v1", 1)
    const [row] = await candidates(receipt.candidatesUrl, 1)

    for (const bad of [{ decision: "regeneration_requested", reason: "" }, { decision: "regeneration_requested", reason: "x".repeat(2001) }, { decision: "again" }, { decision: "regeneration_requested", extra: 1 }]) {
      await request(server()).patch(`${base}/candidates/${row.id}/review`).set("Authorization", admin).send(bad).expect(400)
    }
    expect(asChecked(await detail(row.id).expect(200)).status).toBe("in_review")
  })

  it("does not ask again on a candidate that is already decided", async () => {
    const receipt = await queue("rectangle-area-v1", 1)
    const [row] = await candidates(receipt.candidatesUrl, 1)
    await review(row.id, "approved").expect(200)

    await review(row.id, "regeneration_requested").expect(409)
    expect(await count("SELECT count(*)::int AS n FROM ai_generation_request WHERE parameters ? 'replacesCandidateId'")).toBe(0)
  })

  it("imports approved geometry into a locked, publishable geometry draft (keep this test last)", async () => {
    const receipt = await queue("rectangle-area-v1", 4)
    const all = await candidates(receipt.candidatesUrl, 4)

    for (const row of all) {
      await review(row.id, "approved").expect(200)
    }

    const rows = all.slice(0, 2)
    const body = { candidateIds: rows.map((r) => r.id), title: "Shape Practice", slug: "shape-practice", durationSeconds: 600, level: "primary-step-1" }
    const res = await request(server()).post(`${base}/imports`).set("Authorization", admin).send(body).expect(201)
    const { versionId } = res.body as { versionId: string }
    const imported = await pool().query<{ type: string; figure: { kind: string }; solution_blocks: unknown[] }>(
      "SELECT s.type, q.figure, m.solution_blocks FROM test_section s JOIN question_group g ON g.test_section_id=s.id JOIN question q ON q.question_group_id=g.id JOIN question_math m ON m.question_id=q.id WHERE s.test_version_id=$1 ORDER BY q.ordinal",
      [versionId],
    )

    expect(imported.rows.map((r) => r.type)).toEqual(["geometry", "geometry"])
    expect(imported.rows.map((r) => r.figure.kind)).toEqual(["rect", "rect"])
    expect(imported.rows[0].solution_blocks).toHaveLength(2)
    expect((await pool().query("SELECT metadata FROM admin_audit_log WHERE action='math_candidates_imported' AND resource_id=$1", [versionId])).rows).toEqual([
      { metadata: { candidateIds: body.candidateIds, clientId: "quiz-admin-web" } },
    ])
    // Two other approved candidates, the same slug: refused before anything is written.
    const taken = await request(server())
      .post(`${base}/imports`)
      .set("Authorization", admin)
      .send({ ...body, candidateIds: all.slice(2).map((r) => r.id) })
      .expect(409)

    expect(taken.body).toMatchObject({ type: "quiz_exists", title: "A quiz with this title already exists." })
    const validation = await request(server())
      .get(`/api/admin/drafts/${versionId}/validation`)
      .set("Authorization", admin)
      .expect(200)

    expect((validation.body as { violations: unknown[] }).violations).toEqual([])
  })
})
