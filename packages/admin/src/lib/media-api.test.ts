import { afterEach, describe, expect, it, vi } from "vitest"
import * as client from "./api-client.js"
import { describeProblem } from "./problem.js"
import { readAndClearPostSignInRedirect } from "./storage.js"
import {
  MAX_UPLOAD_BYTES,
  UploadFailure,
  checkUpload,
  getUploadTicket,
  kindOfFile,
  listMedia,
  previewUrl,
  uploadMedia,
} from "./media-api.js"

vi.mock(import("./api-client.js"), async (importOriginal) => ({
  ...(await importOriginal()),
  apiFetch: vi.fn(),
  authedFetch: () => globalThis.fetch,
}))

const file = (name: string, type = "", size = 10) =>
  Object.defineProperty(new File(["x"], name, { type }), "size", {
    value: size,
  })

describe("what may be uploaded", () => {
  it.each([
    ["a.mp3", "audio"],
    ["A.WAV", "audio"],
    ["p.png", "image"],
    ["p.jpeg", "image"],
    ["p.JPG", "image"],
    ["p.webp", "image"],
    ["a.gif", null],
    ["a", null],
  ])("%s is %s", (name, kind) => {
    expect(kindOfFile(file(name))).toBe(kind)
  })

  it("explains each refusal in plain words", () => {
    expect(checkUpload(file("a.gif"))).toBe("a.gif is not a supported type.")
    expect(checkUpload(file("big.mp3", "", MAX_UPLOAD_BYTES + 1))).toBe(
      "big.mp3 is larger than 20 MB.",
    )
    expect(checkUpload(file("p.png"), "audio")).toBe(
      "This upload expects a recording (MP3 or WAV).",
    )
    expect(checkUpload(file("a.mp3"), "image")).toBe(
      "This upload expects a picture (PNG, JPEG or WebP).",
    )
    expect(checkUpload(file("a.mp3"), "audio")).toBeNull()
  })

  it("accepts a file of exactly the maximum size", () => {
    expect(checkUpload(file("max.mp3", "", MAX_UPLOAD_BYTES))).toBeNull()
  })
})

describe("uploadMedia", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("posts the file, the kind and the ticket id as multipart, and returns the asset", async () => {
    const send = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ id: "m1", filename: "f.mp3", duplicate: false }),
          { status: 201 },
        ),
      )

    vi.stubGlobal("fetch", send)

    const out = await uploadMedia({
      file: file("talk.mp3", "audio/mpeg"),
      kind: "audio",
      ticketId: "t1",
    })
    const [, { body }] = send.mock.calls[0] as [string, { body: FormData }]

    expect(out).toMatchObject({ id: "m1", duplicate: false })
    expect(send.mock.calls[0][0]).toBe("/api/admin/media")
    expect(body.get("kind")).toBe("audio")
    expect(body.get("ticketId")).toBe("t1")
    expect((body.get("file") as File).name).toBe("talk.mp3")
  })

  it("leaves the ticket id out when there is none", async () => {
    const send = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ id: "m1" }), { status: 201 }),
      )

    vi.stubGlobal("fetch", send)
    await uploadMedia({ file: file("talk.mp3"), kind: "audio" })

    const [, { body }] = send.mock.calls[0] as [string, { body: FormData }]

    expect(body.has("ticketId")).toBe(false)
  })

  it("throws a failure that carries the problem type", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            type: "upload_ticket_expired",
            title: "This upload ticket has expired.",
            status: 410,
          }),
          { status: 410 },
        ),
      ),
    )

    await expect(
      uploadMedia({ file: file("a.mp3"), kind: "audio" }),
    ).rejects.toMatchObject({ status: 410, type: "upload_ticket_expired" })
    await expect(
      uploadMedia({ file: file("a.mp3"), kind: "audio" }),
    ).rejects.toBeInstanceOf(UploadFailure)
  })

  it.each([
    [403, "forbidden", "This upload link belongs to another admin."],
    [404, "not_found", "That upload link was not found."],
    [409, "upload_ticket_used", "This upload link was already used."],
    [410, "upload_ticket_expired", "This upload link has expired."],
    [415, "unsupported_media_type", "That file type is not supported."],
    [503, "storage_unavailable", "Storage is unavailable. Try again later."],
  ])(
    "describes a %i the way every other call does",
    async (status, type, title) => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(
            Response.json({ type, title, status }, { status }),
          ),
      )

      const failure = await uploadMedia({
        file: file("a.mp3"),
        kind: "audio",
      }).catch((error: unknown) => error)

      expect(failure).toBeInstanceOf(UploadFailure)
      expect(describeProblem(failure)).toBe(title)
    },
  )

  it("a failure with a body that is not JSON keeps its status and the plain wording", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response("<html>Bad gateway</html>", { status: 502 }),
        ),
    )

    await expect(
      uploadMedia({ file: file("a.mp3"), kind: "audio" }),
    ).rejects.toMatchObject({
      status: 502,
      type: "error",
      message: "The upload failed.",
    })
  })

  it("a 401 sends the admin to sign-in and remembers the page, like apiFetch", async () => {
    const assign = vi.fn()

    vi.stubGlobal("location", {
      origin: "http://localhost:5174",
      pathname: "/media",
      search: "?upload=t1",
      assign,
    })
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { type: "unauthorized", title: "No", status: 401 },
            { status: 401 },
          ),
        ),
    )

    await expect(
      uploadMedia({ file: file("a.mp3"), kind: "audio" }),
    ).rejects.toMatchObject({ status: 401 })

    expect(assign).toHaveBeenCalledWith("/sign-in")
    expect(readAndClearPostSignInRedirect()).toBe("/media?upload=t1")
  })

  it("a network failure is an UploadFailure with status 0", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network")))

    await expect(
      uploadMedia({ file: file("a.mp3"), kind: "audio" }),
    ).rejects.toMatchObject({ status: 0, type: "network" })
  })
})

describe("media reads", () => {
  const fetchMock = vi.mocked(client.apiFetch)

  afterEach(() => fetchMock.mockClear())

  it("lists with only the filters that are set", async () => {
    await listMedia()
    expect(fetchMock).toHaveBeenLastCalledWith("/admin/media")
    await listMedia({ kind: "audio", search: "", cursor: null, limit: 20 })
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/admin/media?kind=audio&limit=20",
    )
    await listMedia({ search: "a b", cursor: "c1" })
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/admin/media?search=a+b&cursor=c1",
    )
  })

  it("encodes ids for previews and tickets", async () => {
    await previewUrl("a/b")
    expect(fetchMock).toHaveBeenLastCalledWith("/admin/media/a%2Fb/preview-url")
    await getUploadTicket("t?1")
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/admin/media/upload-tickets/t%3F1",
    )
  })
})
