import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PgPool } from "@liam-workspace/node-postgres"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { seedPracticeTest } from "../../../scripts/seed-test.js"
import { JOB_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

interface SectionCardBody {
  type: string
  questionCount: number
}

interface TestCardBody {
  id: string
  slug: string
  title: string
  sections: SectionCardBody[]
}

interface CatalogBody {
  tests: TestCardBody[]
  nextCursor: string | null
}

interface TestBriefSectionBody {
  id: string
  type: string
  questionCount: number
}

interface TestBriefBody {
  id: string
  slug: string
  title: string
  sections: TestBriefSectionBody[]
}

/** Mirrors openapi.yaml's `AttemptStart`, which is flat. */
interface AttemptStartBody {
  id: string
  attemptNumber: number
  status: string
  resumed: boolean
}

function catalogBody(res: { body: unknown }): CatalogBody {
  return res.body as CatalogBody
}

function briefBody(res: { body: unknown }): TestBriefBody {
  return res.body as TestBriefBody
}

function attemptBody(res: { body: unknown }): AttemptStartBody {
  return res.body as AttemptStartBody
}

const SUB = "google-oauth2|seed-test"
const EMAIL = "tom@example.com"

describe("seed-test", () => {
  let app: TestApp | undefined = undefined

  let mediaRoot = ""

  beforeAll(async () => {
    // The seed writes silence.mp3 into MEDIA_ROOT now, because a media_asset
    // row without the bytes beside it is a stimulus whose audio 404s.
    mediaRoot = await mkdtemp(join(tmpdir(), "pp-seed-media-"))
    process.env.MEDIA_ROOT = mediaRoot
    app = await createTestApp()
  })

  afterAll(async () => {
    await rm(mediaRoot, { recursive: true, force: true })
    delete process.env.MEDIA_ROOT
    await app?.close()
  })

  function ready(): TestApp {
    if (!app) {
      throw new Error("Application failed to initialize")
    }

    return app
  }

  it("seeds a real 40-question test and is safe to run twice", async () => {
    const a = ready()
    const pool = a.get<PgPool>(JOB_POOL)

    const first = await seedPracticeTest(pool)

    expect(first.alreadySeeded).toBe(false)
    expect(typeof first.testId).toBe("string")
    expect(typeof first.versionId).toBe("string")

    const second = await seedPracticeTest(pool)

    expect(second.alreadySeeded).toBe(true)
    expect(second.testId).toBe(first.testId)
    expect(second.versionId).toBe(first.versionId)

    // Re-running must never create a second test_version row for this
    // slug -- that is exactly the `test_version_one_draft` trap the seed
    // script's idempotence guard exists to avoid.
    const { rows } = await pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM test_version tv
           JOIN test t ON t.id = tv.test_id
          WHERE t.slug = 'practice-test-01'`,
    )

    expect(rows[0].n).toBe("1")

    const token = await a.mint({ sub: SUB, email: EMAIL })

    await request(a.http.getHttpServer() as App)
      .post("/api/session")
      .set("Authorization", `Bearer ${token}`)
      .expect(201)

    // Other e2e files share this database and publish quizzes that sort
    // ahead of the seeded one, so follow the cursor instead of assuming page 1.
    const maxPages = 50
    let card: TestCardBody | undefined
    let cursor: string | null = null

    for (let page = 0; page < maxPages && !card; page += 1) {
      const query: string =
        cursor === null
          ? "limit=50"
          : `limit=50&cursor=${encodeURIComponent(cursor)}`
      const listRes = await request(a.http.getHttpServer() as App)
        .get(`/api/tests?${query}`)
        .set("Authorization", `Bearer ${token}`)
        .expect(200)
      const body = catalogBody(listRes)

      card = body.tests.find((t) => t.slug === "practice-test-01")
      cursor = body.nextCursor

      if (cursor === null) {
        break
      }
    }

    if (!card) {
      throw new Error(
        `practice-test-01 not found in the catalogue within ${maxPages} pages`,
      )
    }

    expect(card.id).toBe(first.testId)

    const cardSections = card.sections
    const listeningCard = cardSections.find((s) => s.type === "listening")
    const readingCard = cardSections.find((s) => s.type === "reading")

    expect(listeningCard?.questionCount).toBe(20)
    expect(readingCard?.questionCount).toBe(20)

    const briefRes = await request(a.http.getHttpServer() as App)
      .get("/api/tests/practice-test-01")
      .set("Authorization", `Bearer ${token}`)
      .expect(200)

    const brief = briefBody(briefRes)

    expect(brief.id).toBe(first.testId)
    expect(brief.sections).toHaveLength(2)

    const totalQuestions = brief.sections.reduce(
      (n, s) => n + s.questionCount,
      0,
    )

    expect(totalQuestions).toBe(40)

    const attemptRes = await request(a.http.getHttpServer() as App)
      .post("/api/attempts")
      .set("Authorization", `Bearer ${token}`)
      .send({ slug: "practice-test-01" })
      .expect(201)

    const attempt = attemptBody(attemptRes)

    expect(attempt.status).toBe("in_progress")
    expect(attempt.resumed).toBe(false)
    expect(attempt.attemptNumber).toBe(1)
    expect(typeof attempt.id).toBe("string")
  }, 120_000)
})
