import type { PgPool } from "@liam-workspace/node-postgres"
import type { VersionDetail } from "@pp/common"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { adminApi, type AdminApi } from "./helpers/admin-api.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

interface Reply {
  id: string
  type: string
  revision: number
  versionId: string
  groupId: string
}

const reply = (res: { body: unknown }): Reply => res.body as Reply

const section = { title: "Pictures", type: "geometry", durationSeconds: 600, navigation: "free", allowAnswerChange: true }
const SAFE_SVG = `<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="currentColor"/></svg>`
const HOSTILE: ReadonlyArray<readonly [string, string]> = [
  ["a script element", `<svg><script>alert(1)</script></svg>`],
  ["an onload handler", `<svg onload="alert(1)"><circle cx="5" cy="5" r="4"/></svg>`],
  ["a javascript: link", `<svg><a href="javascript:alert(1)"><circle cx="5" cy="5" r="4"/></a></svg>`],
  ["a foreignObject", `<svg><foreignObject width="10" height="10"><div>hi</div></foreignObject></svg>`],
  ["a tag hidden in text that looks like an attribute", `<svg viewBox="0 0 1 1"><text>x="</text><svg onload=alert(1)>"</text></svg>`],
  ["a handler hidden after a single quote in text", `<svg viewBox="0 0 9 9"><text>fill='</text><rect width="9" height="9" onmouseover=alert(1) />'</text></svg>`],
]

describe("hostile inline SVG is refused at the route and nothing is stored", () => {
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

  let counter = 0

  async function scaffold(title: string) {
    const made = reply(await api().post("/tests").send({ title: `${title} ${counter += 1}` }).expect(201))
    const s = reply(await api().post(`/drafts/${made.versionId}/sections`).send({ revision: 1, ...section }).expect(201))
    const g = reply(await api().post(`/drafts/${made.versionId}/groups`).send({ revision: 2, sectionId: s.id }).expect(201))
    const added = reply(await api().post(`/drafts/${made.versionId}/questions`).send({
      revision: g.revision, groupId: g.id, prompt: "Pick one", type: "single_choice", points: 1,
      choices: [{ label: "a", isCorrect: true }, { label: "b", isCorrect: false }],
    }).expect(201))
    const version = (await api().get(`/versions/${made.versionId}`).expect(200)).body as VersionDetail

    return { versionId: made.versionId, groupId: g.id, questionId: added.id, revision: added.revision, choices: version.sections[0].groups[0].questions[0].choices }
  }

  const count = async (text: string, params: readonly unknown[] = []): Promise<unknown> =>
    (await sql().query<{ n: unknown }>(text, [...params])).rows[0].n
  const hostileRows = () =>
    count(
      `SELECT (SELECT count(*) FROM choice WHERE image_svg ~* 'script|onload|onmouseover|javascript:|foreignobject')
            + (SELECT count(*) FROM stimulus WHERE image_svg ~* 'script|onload|onmouseover|javascript:|foreignobject') AS n`,
    )
  const safeRows = () => count(`SELECT count(*)::int AS n FROM choice WHERE image_svg = $1`, [SAFE_SVG])

  it.each(HOSTILE)("a question patch with %s in a choice is 400 and the draft is unchanged", async (_name, svg) => {
    const q = await scaffold("Patch svg")
    const choices = q.choices.map((c, i) => ({ id: c.id, label: c.label, isCorrect: i === 0, ...(i === 0 ? { imageSvg: svg } : {}) }))
    const res = await api().patch(`/drafts/${q.versionId}/questions/${q.questionId}`).send({ revision: q.revision, choices }).expect(400)

    expect(reply(res).type).toBe("invalid_draft_question_patch")
    expect(await hostileRows()).toBe("0")
    expect(reply(await api().get(`/drafts/${q.versionId}/validation`).expect(200)).revision).toBe(q.revision)
  })

  it.each(HOSTILE)("adding a question with %s in a choice is 400", async (_name, svg) => {
    const q = await scaffold("Add svg")
    const res = await api().post(`/drafts/${q.versionId}/questions`).send({
      revision: q.revision, groupId: q.groupId, prompt: "x", type: "single_choice", points: 1,
      choices: [{ label: "a", isCorrect: true, imageSvg: svg }, { label: "b", isCorrect: false }],
    }).expect(400)

    expect(reply(res).type).toBe("invalid_draft_question")
    expect(await hostileRows()).toBe("0")
  })

  it.each(HOSTILE)("a group stimulus with %s is 400", async (_name, svg) => {
    const q = await scaffold("Stimulus svg")
    const res = await api().patch(`/drafts/${q.versionId}/groups/${q.groupId}`).send({ revision: q.revision, stimulus: { type: "image", imageSvg: svg } }).expect(400)

    expect(reply(res).type).toMatch(/^invalid_/u)
    expect(await hostileRows()).toBe("0")
  })

  it("a question-level imageSvg is not an editable field at all", async () => {
    const q = await scaffold("Question svg")

    await api().patch(`/drafts/${q.versionId}/questions/${q.questionId}`).send({ revision: q.revision, imageSvg: SAFE_SVG }).expect(400)
    expect(await hostileRows()).toBe("0")
  })

  it("a safe SVG in a choice is accepted, so the refusals above are the allowlist and not a blanket rejection", async () => {
    const q = await scaffold("Safe svg")
    const choices = q.choices.map((c, i) => ({ id: c.id, label: c.label, isCorrect: i === 0, ...(i === 0 ? { imageSvg: SAFE_SVG } : {}) }))

    await api().patch(`/drafts/${q.versionId}/questions/${q.questionId}`).send({ revision: q.revision, choices }).expect(200)
    expect(await safeRows()).toBe(1)
  })
})
