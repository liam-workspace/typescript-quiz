import { existsSync } from "node:fs"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PgPool } from "@liam-workspace/node-postgres"
import type { UploadTicketCreated, UploadTicketStatus } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { adminApi, type AdminApi } from "./helpers/admin-api.js"
import { jpeg, mp3, mp3Frame, png, wav, webp } from "./helpers/media-bytes.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

interface Json {
  type: string
  status: string
  id: string
  filename: string
  url: string
  items: ReadonlyArray<{ id: string }>
}

const body = (res: { body: unknown }): Json => res.body as Json

describe("media library and upload tickets over HTTP", () => {
  let app: TestApp | undefined
  let a: AdminApi | undefined
  let mediaRoot = ""

  beforeAll(async () => {
    mediaRoot = await mkdtemp(join(tmpdir(), "pp-tickets-"))
    process.env.MEDIA_ROOT = mediaRoot
    process.env.MEDIA_MAX_BYTES = "1000"
    app = await createTestApp()
    a = await adminApi(app)
  })
  afterAll(async () => {
    await app?.close()
    await rm(mediaRoot, { recursive: true, force: true })
    delete process.env.MEDIA_ROOT
    delete process.env.MEDIA_MAX_BYTES
  })

  const api = () => a!
  const http = () => app!.http.getHttpServer() as App
  const sql = () => app!.get<PgPool>(REQUEST_POOL)
  const ticket = async (mimeType = "audio/mpeg", kind = "audio") =>
    (await api().post("/media/upload-tickets").send({ kind, mimeType }).expect(201)).body as UploadTicketCreated
  const send = (token: string, bytes: Buffer, contentType = "audio/mpeg", name = "talk.mp3") =>
    request(http()).post("/api/media-uploads").set("Authorization", `Upload ${token}`).attach("file", bytes, { filename: name, contentType })
  const mediaRows = async () => (await sql().query(`SELECT 1 FROM media_asset`)).rowCount

  it("creates a ticket whose answer carries everything needed to upload, and shows it pending", async () => {
    const t = await ticket()

    expect(t.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(t.uploadUrl).toBe("https://quiz.icovn.me/api/media-uploads")
    expect(t.browserUrl).toBe(`https://quiz-admin.icovn.me/media?upload=${t.id}`)
    expect(t.curl).toContain(`-H "Authorization: Upload ${t.token}"`)
    expect(t.curl).toContain("type=audio/mpeg")

    const status = (await api().get(`/media/upload-tickets/${t.id}`).expect(200)).body as UploadTicketStatus
    expect(status).toMatchObject({ id: t.id, kind: "audio", mimeType: "audio/mpeg", status: "pending", usedAt: null, media: null })
    expect(JSON.stringify(status)).not.toContain(t.token)
  })

  it("refuses a kind that does not match the MIME type, and anyone but an admin", async () => {
    await api().post("/media/upload-tickets").send({ kind: "audio", mimeType: "image/png" }).expect(400)
    await api().post("/media/upload-tickets").send({ kind: "audio", mimeType: "text/html" }).expect(400)

    const plain = await app!.mint({ sub: "oidc|plain", email: "p@example.com", clientId: "quiz-admin-web" })
    await request(http()).post("/api/admin/media/upload-tickets").set("Authorization", `Bearer ${plain}`).send({ kind: "audio", mimeType: "audio/mpeg" }).expect(403)
  })

  it("uploads with the token alone, stores the bytes, and the ticket then reads used with the media; a second upload is 409", async () => {
    const t = await ticket()
    const bytes = mp3(`ticket-bytes-${Date.now()}`)
    const res = await send(t.token, bytes).expect(201)

    expect(body(res)).toMatchObject({ kind: "audio", mimeType: "audio/mpeg", byteSize: bytes.length, originalName: "talk.mp3", duplicate: false })
    expect(body(res).filename).toMatch(/^[0-9a-f]{64}\.mp3$/)
    expect(await readdir(mediaRoot)).toContain(body(res).filename)

    const status = (await api().get(`/media/upload-tickets/${t.id}`).expect(200)).body as UploadTicketStatus
    expect(status).toMatchObject({ status: "used", media: { id: body(res).id, filename: body(res).filename } })
    expect(body(await send(t.token, mp3("again")).expect(409)).type).toBe("upload_ticket_used")

    const audit = await sql().query(`SELECT admin_subject, metadata FROM admin_audit_log WHERE action = 'media_uploaded' AND resource_id = $1`, [body(res).id])
    expect(audit.rows).toEqual([{ admin_subject: api().sub, metadata: expect.objectContaining({ clientId: api().clientId }) as unknown }])
  })

  it("checks the token before reading the body: no token, a wrong one and an admin bearer all fail 401 and write nothing", async () => {
    const before = (await readdir(mediaRoot)).length
    const huge = Buffer.alloc(900, "x")
    const t = await ticket()

    for (const header of [undefined, "Upload", "Upload short", `Upload ${"A".repeat(43)}`, `Bearer ${api().token}`, `upload ${t.token}`]) {
      const req = request(http()).post("/api/media-uploads").attach("file", huge, { filename: "a.mp3", contentType: "audio/mpeg" })
      const res = await (header === undefined ? req : req.set("Authorization", header)).expect(401)

      expect(body(res).type).toBe("invalid_upload_token")
    }

    expect((await readdir(mediaRoot)).length).toBe(before)
    expect(body(await api().get(`/media/upload-tickets/${t.id}`)).status).toBe("pending")
  })

  it("an expired ticket is 410", async () => {
    const t = await ticket()

    await sql().query(`UPDATE media_upload_ticket SET expires_at = now() - interval '1 minute' WHERE id = $1`, [t.id])
    expect(body(await send(t.token, mp3("late")).expect(410)).type).toBe("upload_ticket_expired")
    expect(body(await api().get(`/media/upload-tickets/${t.id}`)).status).toBe("expired")
  })

  it("a wrong content type is 415 and leaves the ticket usable; an oversized file is 413", async () => {
    const t = await ticket()

    expect(body(await send(t.token, wav("wave"), "audio/wav").expect(415)).type).toBe("mime_kind_mismatch")
    expect(body(await send(t.token, Buffer.alloc(2000, "x")).expect(413)).type).toBe("file_too_large")
    expect(body(await api().get(`/media/upload-tickets/${t.id}`)).status).toBe("pending")
    await send(t.token, mp3(`ok-${Date.now()}`)).expect(201)
  })

  it("identical bytes resolve a second ticket to the existing asset: one row, one file", async () => {
    const bytes = mp3(`dup-bytes-${Date.now()}`)
    const first = await send((await ticket()).token, bytes).expect(201)
    const rows = await mediaRows()
    const files = (await readdir(mediaRoot)).length
    const second = await send((await ticket()).token, bytes).expect(201)

    expect(body(second)).toMatchObject({ id: body(first).id, duplicate: true })
    expect(await mediaRows()).toBe(rows)
    expect((await readdir(mediaRoot)).length).toBe(files)
  })

  it("two uploads racing on one ticket: one 201, one 409, one row", async () => {
    const t = await ticket()
    const rows = await mediaRows()
    const results = await Promise.all([send(t.token, mp3("race-one")), send(t.token, mp3("race-two"))])

    expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([201, 409])
    expect(await mediaRows()).toBe(rows! + 1)
  })

  it("the browser path completes the ticket with the admin bearer; another admin cannot; duplicates resolve instead of 409", async () => {
    const t = await ticket()
    const bytes = mp3(`browser-${Date.now()}`)
    const post = (token: string, ticketId: string, buf: Buffer) =>
      request(http()).post("/api/admin/media").set("Authorization", `Bearer ${token}`).field("ticketId", ticketId).attach("file", buf, { filename: "b.mp3", contentType: "audio/mpeg" })
    const other = await adminApi(app!, "oidc|someone-else", "quiz-admin-web")

    expect(body(await post(other.token, t.id, bytes).expect(403)).type).toBe("upload_ticket_not_yours")

    const done = await post(api().token, t.id, bytes).expect(201)
    expect(body(done)).toMatchObject({ duplicate: false })
    expect(body(await api().get(`/media/upload-tickets/${t.id}`)).status).toBe("used")

    const again = await post(api().token, (await ticket()).id, bytes).expect(201)
    expect(body(again)).toMatchObject({ id: body(done).id, duplicate: true })
  })

  it("lists the library, searches by the original name, and previews through a signed URL that serves the file", async () => {
    const bytes = mp3(`library-${Date.now()}`)
    const up = await send((await ticket()).token, bytes, "audio/mpeg", "Library Book.mp3").expect(201)

    const list = body(await api().get("/media").query({ search: "library book", kind: "audio" }).expect(200))
    expect(list.items).toEqual([expect.objectContaining({ id: body(up).id, originalName: "Library Book.mp3", usedBy: 0 })])
    await api().get("/media").query({ limit: "500" }).expect(400)

    const preview = body(await api().get(`/media/${body(up).id}/preview-url`).expect(200))
    expect(preview.url).toMatch(/^\/api\/media\/[0-9a-f]{64}\.mp3\?exp=\d+&sig=[0-9a-f]+$/)
    expect(existsSync(join(mediaRoot, body(up).filename))).toBe(true)
    await request(http()).get(preview.url).expect(200)
    await api().get("/media/00000000-0000-4000-8000-000000000000/preview-url").expect(404)
  })

  it("the old direct upload still works and still refuses duplicates with 409", async () => {
    const bytes = mp3(`legacy-${Date.now()}`)
    const post = () => request(http()).post("/api/admin/media").set("Authorization", `Bearer ${api().token}`).field("kind", "audio").attach("file", bytes, { filename: "old.mp3", contentType: "audio/mpeg" })

    await post().expect(201)
    expect(body(await post().expect(409)).type).toBe("duplicate_filename")
  })

  it("a redeemer queued behind a held ticket lock gives up with 503 instead of 500, and the ticket stays usable", async () => {
    const t = await ticket()
    const holder = await sql().connect()

    try {
      await holder.query("BEGIN")
      await holder.query(`SELECT 1 FROM media_upload_ticket WHERE id = $1 FOR UPDATE`, [t.id])

      const blocked = await send(t.token, mp3(`blocked-${Date.now()}`)).expect(503)

      expect(body(blocked).type).toBe("busy_try_again")
    } finally {
      await holder.query("ROLLBACK")
      holder.release()
    }

    expect(body(await api().get(`/media/upload-tickets/${t.id}`)).status).toBe("pending")
    await send(t.token, mp3(`released-${Date.now()}`)).expect(201)
  }, 20_000)

  it("refuses SVG as an upload and as a ticket type: raw author SVG is never stored or served as a file", async () => {
    await api().post("/media/upload-tickets").send({ kind: "image", mimeType: "image/svg+xml" }).expect(400)

    const t = await ticket("image/png", "image")
    const files = (await readdir(mediaRoot)).length
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>`)

    expect(body(await send(t.token, svg, "image/svg+xml", "evil.svg").expect(415)).type).toBe("mime_kind_mismatch")
    expect((await readdir(mediaRoot)).length).toBe(files)
    expect(body(await api().get(`/media/upload-tickets/${t.id}`)).status).toBe("pending")
  })

  it("the browser path answers a malformed or unknown ticket id with 404", async () => {
    const post = (ticketId: string) =>
      request(http()).post("/api/admin/media").set("Authorization", `Bearer ${api().token}`).field("ticketId", ticketId).attach("file", mp3("x"), { filename: "b.mp3", contentType: "audio/mpeg" })

    expect(body(await post("not-a-uuid").expect(404)).type).toBe("upload_ticket_not_found")
    expect(body(await post("00000000-0000-4000-8000-000000000000").expect(404)).type).toBe("upload_ticket_not_found")
  })

  it("an expired or used ticket is refused before the body is read: an oversized file still gets 410 or 409, not 413", async () => {
    const huge = Buffer.alloc(5000, "x")
    const expired = await ticket()
    const used = await ticket()

    await sql().query(`UPDATE media_upload_ticket SET expires_at = now() - interval '1 minute' WHERE id = $1`, [expired.id])
    await send(used.token, mp3(`used-first-${Date.now()}`)).expect(201)

    expect(body(await send(expired.token, huge).expect(410)).type).toBe("upload_ticket_expired")
    expect(body(await send(used.token, huge).expect(409)).type).toBe("upload_ticket_used")
  })

  const storedState = async () => ({ rows: await mediaRows(), files: (await readdir(mediaRoot)).length })

  it.each([
    ["audio/mpeg", "audio", () => mp3("content-mp3"), "mp3"],
    ["audio/mpeg", "audio", () => mp3Frame("content-frame"), "mp3"],
    ["audio/wav", "audio", () => wav("content-wav"), "wav"],
    ["image/png", "image", () => png("content-png"), "png"],
    ["image/jpeg", "image", () => jpeg("content-jpeg"), "jpg"],
    ["image/webp", "image", () => webp("content-webp"), "webp"],
  ] as const)("accepts a real %s file by its bytes (%#)", async (mime, kind, make, extension) => {
    const t = await ticket(mime, kind)
    const res = await send(t.token, make(), mime, `file.${extension}`).expect(201)

    expect(body(res).filename).toMatch(new RegExp(`^[0-9a-f]{64}\\.${extension}$`, "u"))
  })

  it("refuses bytes that are not what the type says, before anything is stored: PNG as JPEG, HTML as PNG, an empty file", async () => {
    const t = await ticket("image/jpeg", "image")
    const before = await storedState()

    for (const bytes of [png("really-png"), Buffer.from("<html><script>alert(1)</script></html>"), Buffer.alloc(0)]) {
      const wrong = await send(t.token, bytes, "image/jpeg", "a.jpg").expect(415)

      expect(body(wrong).type).toBe("mime_kind_mismatch")
    }

    const html = await send((await ticket("image/png", "image")).token, Buffer.from("<html>x</html>"), "image/png", "a.png").expect(415)

    expect(body(html).type).toBe("mime_kind_mismatch")
    expect(await storedState()).toEqual(before)
    expect(body(await api().get(`/media/upload-tickets/${t.id}`)).status).toBe("pending")
    await send(t.token, jpeg("now-honest"), "image/jpeg", "a.jpg").expect(201)
  })

  it("the browser path and the legacy path check the bytes too", async () => {
    const before = await storedState()
    const t = await ticket("image/png", "image")
    const browser = request(http()).post("/api/admin/media").set("Authorization", `Bearer ${api().token}`).field("ticketId", t.id)
      .attach("file", Buffer.from("<html>x</html>"), { filename: "a.png", contentType: "image/png" })
    const legacy = request(http()).post("/api/admin/media").set("Authorization", `Bearer ${api().token}`).field("kind", "image")
      .attach("file", png("declared-jpeg"), { filename: "a.jpg", contentType: "image/jpeg" })

    expect(body(await browser.expect(415)).type).toBe("mime_kind_mismatch")
    expect(body(await legacy.expect(415)).type).toBe("mime_kind_mismatch")
    expect(await storedState()).toEqual(before)
  })

  it("serves stored media with nosniff", async () => {
    const up = await send((await ticket()).token, mp3(`nosniff-${Date.now()}`)).expect(201)
    const preview = body(await api().get(`/media/${body(up).id}/preview-url`).expect(200))
    const served = await request(http()).get(preview.url).expect(200)

    expect(served.headers["x-content-type-options"]).toBe("nosniff")
    expect(served.headers["content-type"]).toContain("audio/mpeg")
  })
})
