import type { PgPool } from "@liam-workspace/node-postgres"
import type { VersionDetail } from "@pp/common"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { adminApi, type AdminApi } from "./helpers/admin-api.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

interface Reply {
  id: string
  revision: number
  questionKey: string
  versionId: string
  testId: string
  type: string
  version: number
  valid: boolean
  violations: Array<{ rule: string }>
  issues: unknown[]
  prompt: string
  choices: Array<{ label: string }>
  sections: Array<{ type: string; groups: Array<{ questions: Array<{ figure: unknown }> }> }>
}

const reply = (res: { body: unknown }): Reply => res.body as Reply

const section = { title: "Geometry", type: "geometry", durationSeconds: 600, navigation: "free", allowAnswerChange: true }
const rect = (label = "40 cm²") => ({
  prompt: "What is the area of this rectangle?", type: "single_choice", points: 1,
  figure: { kind: "rect", w: 8, h: 5 },
  choices: [{ label, isCorrect: true }, { label: "13 cm²", isCorrect: false }],
})

describe("draft editing over HTTP", () => {
  let app: TestApp | undefined
  let a: AdminApi | undefined

  beforeAll(async () => {
    app = await createTestApp()
    a = await adminApi(app)
  })
  afterAll(async () => {
    await app?.close()
  })

  const api = () => a!
  const sql = () => app!.get<PgPool>(REQUEST_POOL)

  /** A fresh quiz with one section and one group; returns ids and the revision to use next. */
  async function scaffold(title: string) {
    const made = reply(await api().post("/tests").send({ title }).expect(201))
    const s = reply(await api().post(`/drafts/${made.versionId}/sections`).send({ revision: 1, ...section }).expect(201))
    const g = reply(await api().post(`/drafts/${made.versionId}/groups`).send({ revision: 2, sectionId: s.id }).expect(201))

    return { ...made, sectionId: s.id, groupId: g.id, revision: g.revision }
  }

  it("authors a figure question end to end, validates it and publishes it", async () => {
    const q = await scaffold("Shapes")
    const added = reply(await api().post(`/drafts/${q.versionId}/questions`).send({ revision: q.revision, groupId: q.groupId, ...rect() }).expect(201))

    expect(added).toMatchObject({ revision: 4 })
    expect(added.questionKey).toMatch(/^q-[0-9a-f]{12}$/)

    const check = reply(await api().get(`/drafts/${q.versionId}/validation`).expect(200))
    expect(check).toMatchObject({ valid: true, revision: 4, violations: [] })

    const version = (await api().get(`/versions/${q.versionId}`).expect(200)).body as VersionDetail
    expect(version.durationSeconds).toBe(600)
    expect(version.sections[0].groups[0].questions[0].figure).toEqual({ kind: "rect", w: 8, h: 5 })

    expect(reply(await api().post(`/tests/${q.testId}/publish`).send({ revision: 4 }).expect(200)).version).toBe(1)
    const exported = reply(await api().get(`/tests/${q.testId}/export`).expect(200))
    expect(exported.sections[0]).toMatchObject({ type: "geometry" })
    expect(exported.sections[0].groups[0].questions[0].figure).toEqual({ kind: "rect", w: 8, h: 5 })
  })

  it("two editors with the same revision: the second gets 409 draft_changed with the new revision and changes nothing", async () => {
    const q = await scaffold("Conflict")

    await api().patch(`/drafts/${q.versionId}`).send({ revision: q.revision, title: "First" }).expect(200)
    const lost = reply(await api().patch(`/drafts/${q.versionId}`).send({ revision: q.revision, title: "Second" }).expect(409))

    expect(lost).toMatchObject({ type: "draft_changed", status: 409, revision: q.revision + 1 })
    expect(((await api().get(`/versions/${q.versionId}`)).body as VersionDetail).title).toBe("First")
  })

  it("refuses a question whose answer disagrees with its figure, or whose figure is bad, with violations", async () => {
    const q = await scaffold("Mismatch")

    const wrong = reply(await api().post(`/drafts/${q.versionId}/questions`).send({ revision: q.revision, groupId: q.groupId, ...rect("13 cm²") }).expect(422))
    expect(wrong).toMatchObject({ type: "validation_failed", violations: [{ rule: "figure_mismatch" }] })

    const bad = reply(await api().post(`/drafts/${q.versionId}/questions`).send({ revision: q.revision, groupId: q.groupId, ...rect(), figure: { kind: "rect", w: 0, h: 5 } }).expect(422))
    expect(bad.violations[0].rule).toBe("invalid_figure")

    expect(((await api().get(`/versions/${q.versionId}`)).body as VersionDetail).revision).toBe(q.revision)
  })

  it("edits a question: whole choice list replaced, revision returned; a locked math question is 409 but removable", async () => {
    const q = await scaffold("Question edits")
    const added = reply(await api().post(`/drafts/${q.versionId}/questions`).send({ revision: q.revision, groupId: q.groupId, prompt: "Pick one", type: "single_choice", points: 1, choices: [{ label: "a", isCorrect: true }, { label: "b", isCorrect: false }] }).expect(201))
    const [before] = ((await api().get(`/versions/${q.versionId}`)).body as VersionDetail).sections[0].groups[0].questions

    const patched = reply(await api().patch(`/drafts/${q.versionId}/questions/${added.id}`).send({
      revision: added.revision,
      choices: [{ id: before.choices[0].id, label: "A!", isCorrect: true }, { label: "c", isCorrect: false }, { label: "d", isCorrect: false }],
    }).expect(200))

    expect(patched).toMatchObject({ id: added.id, revision: added.revision + 1 })
    expect(patched.choices.map((c) => c.label)).toEqual(["A!", "c", "d"])

    await sql().query(`INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash) VALUES ($1,'{}','{}','[]','v1','h')`, [added.id])
    const locked = reply(await api().patch(`/drafts/${q.versionId}/questions/${added.id}`).send({ revision: patched.revision, prompt: "Changed?" }).expect(409))
    expect(locked.type).toBe("math_question_locked")

    const removed = reply(await api().del(`/drafts/${q.versionId}/questions/${added.id}?revision=${patched.revision}`).expect(200))
    expect(removed.revision).toBe(patched.revision + 1)
  })

  it("reorders, and a bad order is 400 invalid_order", async () => {
    const q = await scaffold("Order")
    const second = reply(await api().post(`/drafts/${q.versionId}/sections`).send({ revision: q.revision, ...section, title: "Second" }).expect(201))
    const ok = reply(await api().put(`/drafts/${q.versionId}/order`).send({ revision: second.revision, sections: [second.id, q.sectionId] }).expect(200))

    expect(ok.revision).toBe(second.revision + 1)
    expect(((await api().get(`/versions/${q.versionId}`)).body as VersionDetail).sections.map((s) => s.title)).toEqual(["Second", "Geometry"])

    const bad = reply(await api().put(`/drafts/${q.versionId}/order`).send({ revision: ok.revision, sections: [second.id] }).expect(400))
    expect(bad.type).toBe("invalid_order")
    await api().put(`/drafts/${q.versionId}/order`).send({ revision: ok.revision }).expect(400)
  })

  it("stimulus rules: an unknown media file is 400, a loosening playback is 422, a bad shape is 400", async () => {
    const q = await scaffold("Stimulus")

    expect(reply(await api().post(`/drafts/${q.versionId}/groups`).send({ revision: q.revision, sectionId: q.sectionId, stimulus: { type: "audio", mediaFilename: "nope.mp3" } }).expect(400)).type).toBe("media_not_found")
    expect(reply(await api().post(`/drafts/${q.versionId}/groups`).send({ revision: q.revision, sectionId: q.sectionId, stimulus: { type: "audio" } }).expect(400)).type).toBe("invalid_draft_group")

    const withCap = reply(await api().post(`/drafts/${q.versionId}/groups`).send({ revision: q.revision, sectionId: q.sectionId, stimulus: { type: "passage", bodyText: "x", maxPlays: 3 } }).expect(201))
    const loosened = reply(await api().patch(`/drafts/${q.versionId}/sections/${q.sectionId}`).send({ revision: withCap.revision, playback: { maxPlays: 2, allowPause: true, allowSeek: true } }).expect(422))

    expect(loosened.violations[0]).toMatchObject({ rule: "playback_loosened", sectionId: q.sectionId })
  })

  it("a published version cannot be edited; unknown ids are 404; malformed bodies are 400", async () => {
    const q = await scaffold("Frozen")
    const added = reply(await api().post(`/drafts/${q.versionId}/questions`).send({ revision: q.revision, groupId: q.groupId, ...rect() }).expect(201))

    await api().post(`/tests/${q.testId}/publish`).send({ revision: added.revision }).expect(200)
    expect(reply(await api().patch(`/drafts/${q.versionId}`).send({ revision: added.revision, title: "No" }).expect(409)).type).toBe("published_version_immutable")

    const open = await scaffold("Open")
    const zero = "00000000-0000-4000-8000-000000000000"

    expect(reply(await api().patch(`/drafts/${open.versionId}/sections/${zero}`).send({ revision: open.revision, title: "x" }).expect(404)).type).toBe("section_not_found")
    expect(reply(await api().del(`/drafts/${open.versionId}/groups/${zero}?revision=${open.revision}`).expect(404)).type).toBe("group_not_found")
    expect(reply(await api().patch(`/drafts/${open.versionId}/questions/${zero}`).send({ revision: open.revision, prompt: "x" }).expect(404)).type).toBe("draft_question_not_found")
    expect(reply(await api().patch("/drafts/not-a-uuid").send({ revision: 1, title: "x" }).expect(404)).type).toBe("draft_not_found")
    expect(reply(await api().patch(`/drafts/${open.versionId}`).send({ title: "no revision" }).expect(400)).type).toBe("invalid_draft")
    expect(reply(await api().post(`/drafts/${open.versionId}/sections`).send({ revision: open.revision, title: "x" }).expect(400)).issues).toBeInstanceOf(Array)
    expect(reply(await api().post(`/drafts/${open.versionId}/questions`).send({ revision: open.revision, groupId: open.groupId, prompt: "x", type: "single_choice", points: 1, choices: [{ label: "only", isCorrect: true }] }).expect(400)).type).toBe("invalid_draft_question")
  })
  it("a node id that is not a uuid is a 404 for that node, not a database error", async () => {
    const q = await scaffold("Bad ids")
    const ids = [
      ["patch", "sections", "section_not_found"], ["del", "sections", "section_not_found"],
      ["patch", "groups", "group_not_found"], ["del", "groups", "group_not_found"],
      ["del", "questions", "draft_question_not_found"],
    ] as const

    for (const [verb, kind, type] of ids) {
      const path = `/drafts/${q.versionId}/${kind}/nope`
      // eslint-disable-next-line no-await-in-loop -- Supertest binds and closes the shared server per request.
      const res = verb === "del" ? await api().del(`${path}?revision=${q.revision}`) : await api().patch(path).send({ revision: q.revision })

      expect(res.status).toBe(404)
      expect(reply(res).type).toBe(type)
    }
  })

  it("a question save needs the revision: missing is 400, stale is 409 draft_changed with the current revision, current saves", async () => {
    const q = await scaffold("Stale question")
    const added = reply(await api().post(`/drafts/${q.versionId}/questions`).send({ revision: q.revision, groupId: q.groupId, ...rect() }).expect(201))
    const path = `/drafts/${q.versionId}/questions/${added.id}`

    const missing = reply(await api().patch(path).send({ prompt: "No revision sent" }).expect(400))

    expect(missing).toMatchObject({ type: "invalid_draft_question_patch", status: 400 })

    const stale = reply(await api().patch(path).send({ revision: q.revision, prompt: "Late" }).expect(409))

    expect(stale).toMatchObject({ type: "draft_changed", status: 409, revision: added.revision })

    const saved = reply(await api().patch(path).send({ revision: added.revision, prompt: "Current revision" }).expect(200))

    expect(saved).toMatchObject({ prompt: "Current revision", revision: added.revision + 1 })
  })

  it("a refused question edit is 422 validation_failed with violations and leaves the draft unchanged", async () => {
    const q = await scaffold("Refused edit")
    const added = reply(await api().post(`/drafts/${q.versionId}/questions`).send({ revision: q.revision, groupId: q.groupId, ...rect() }).expect(201))
    const [before] = ((await api().get(`/versions/${q.versionId}`)).body as VersionDetail).sections[0].groups[0].questions

    const refused = reply(await api().patch(`/drafts/${q.versionId}/questions/${added.id}`).send({
      revision: added.revision,
      choices: [{ id: before.choices[0].id, label: "13 cm²", isCorrect: true }, { id: before.choices[1].id, label: "40 cm²", isCorrect: false }],
    }).expect(422))

    expect(refused).toMatchObject({ type: "validation_failed", status: 422, violations: [{ rule: "figure_mismatch" }] })
    expect(((await api().get(`/versions/${q.versionId}`)).body as VersionDetail).revision).toBe(added.revision)
  })

  it("question edits and removals audit inside the transaction with the client id; a no-op edit writes nothing", async () => {
    const q = await scaffold("Audit")
    const added = reply(await api().post(`/drafts/${q.versionId}/questions`).send({ revision: q.revision, groupId: q.groupId, ...rect() }).expect(201))
    const audits = () => sql().query<{ action: string; metadata: Record<string, unknown> }>(
      `SELECT action, metadata FROM admin_audit_log WHERE resource_id = $1 ORDER BY id`, [added.id])

    const edited = reply(await api().patch(`/drafts/${q.versionId}/questions/${added.id}`).send({ revision: added.revision, prompt: "Changed prompt" }).expect(200))

    expect((await audits()).rows.filter((r) => r.action === "draft_question_updated")).toEqual([
      { action: "draft_question_updated", metadata: { versionId: q.versionId, revision: edited.revision, clientId: api().clientId } },
    ])

    const noop = reply(await api().patch(`/drafts/${q.versionId}/questions/${added.id}`).send({ revision: edited.revision, prompt: "Changed prompt" }).expect(200))

    expect(noop.revision).toBe(edited.revision)
    expect((await audits()).rows.filter((r) => r.action === "draft_question_updated")).toHaveLength(1)
  })
})
