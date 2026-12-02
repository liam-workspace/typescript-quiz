# Phase 2 (c4): Quizzes, Questions and Media, the Admin App: Media, Upload Pages and the Gate

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish Phase 2: the media library with preview and upload, the browser upload page for Claude's upload tickets with its expired and used states, the navigation, the retirement of the interim question editor, and the full gate.

**Architecture:** The library, the picker and the ticket page share one `UploadDrop` and one `uploadMedia` client; the ticket page is the `/media` route with `?upload=<ticketId>`, chosen by the route component. The last task runs the whole repository's typecheck, tests and lint once.

**Tech Stack:** React 19, TanStack Router, Vitest 4 with Testing Library and user-event (fake timers for the countdown). No Docker needed for the admin tests; the final gate runs the Docker-backed db and server suites.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 2: Lifecycle, Draft editing, Concurrency, Publication checks, API, Media upload, Surfaces, Geometry figures, Data; Errors and audit; Testing). Earlier plans, executed before this one: `2026-12-02-phase-1-security-and-admin-mcp.md` (token policy, guards, `AuditActor`/`insertAdminAudit`, `GET /api/admin/me`, MCP read tools and `defineTool`), `2026-12-02-phase-1b-admin-app-split.md` (`packages/admin` shell and API client) and `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens.md` (UI kit, quizzes/results/learners screens; read its "Interfaces" section first).

**This plan is split by layer into ordered files** (task numbers are continuous, execute in this order):
  - `2026-12-02-phase-2-quizzes-questions-media-a.md`: Tasks 1-3, the shared figure renderer, interchange schema and draft contract in `@pp/common`
  - `2026-12-02-phase-2-quizzes-questions-media-a2.md`: Tasks 4-8, migration 1018 and the database core: lock and revision, version read, create, archive, delete, revise
  - `2026-12-02-phase-2-quizzes-questions-media-a3.md`: Tasks 9-11, draft editing in the database: settings, sections, groups, questions, reorder
  - `2026-12-02-phase-2-quizzes-questions-media-a4.md`: Tasks 12-15, validation and publish by revision, admin reads, media upload tickets, archived-quiz rules
  - `2026-12-02-phase-2-quizzes-questions-media-a5.md`: Tasks 16-18, the HTTP API: lifecycle, draft content, media library and upload tickets
  - `2026-12-02-phase-2-quizzes-questions-media-a6.md`: Tasks 19-21, audit completeness, OpenAPI and the learner app (geometry and figures)
  - `2026-12-02-phase-2-quizzes-questions-media-b.md`: Tasks 22-26, the MCP write tools
  - `2026-12-02-phase-2-quizzes-questions-media-c.md`: Tasks 27-30, the admin app foundations: API clients, form model, previews, figure editor
  - `2026-12-02-phase-2-quizzes-questions-media-c2.md`: Tasks 31-33, the admin app: editor shell, create/import/export, quiz page and publish
  - `2026-12-02-phase-2-quizzes-questions-media-c3.md`: Tasks 34-36, the admin app: section, group and question forms, questions list
  - `2026-12-02-phase-2-quizzes-questions-media-c4.md`: Tasks 37-39, the admin app: media, the browser upload page, nav and the final gate (this file)

**Earlier file:** `2026-12-02-phase-2-quizzes-questions-media-c3.md` (must be executed first; its "Interfaces for later plans" lists what this file consumes). **This is the last file of the series; its last task is the full gate.**

## Global Constraints

Copied from the spec (`Phase 2`, `Geometry figures`, `Errors and audit`, `Testing`), one line each. Every task's requirements include this section.

- Lifecycle: **Create** a new quiz with an empty draft. **Revise** clones the published version into a draft, one draft per quiz. **Delete draft** only when a published version also exists. **Delete quiz** only if never published; it removes its draft. **Archive / unarchive**: archived is hidden from the library and takes no new attempts; past results stay visible; attempts in progress can finish. **Publish** must name the draft revision and is refused while violations exist.
- Revise copies, in one transaction: sections, instructions, stimuli, groups, questions with the same `question_key`, choices, tags and `question_math` rows (plus the new `figure` column). It must clone in the database; export then import would lose worked solutions. Deleting a draft or a never-published quiz releases math candidates (`ai_generation_candidate.test_version_id`) that point at the removed draft. Import into a quiz that already has a draft returns 409 `draft_exists`.
- Draft editing: quiz title and level; sections (instructions, playback rules); question groups (with their stimulus); questions (prompt, formula blocks, type, points, tags, choices) can each be added, changed, removed and reordered. A question update replaces its whole choice list. `question_key` is generated when omitted and never changes. Validation reuses the `@pp/common` schemas, including the SVG allowlist and the rule that a stimulus may only tighten playback limits. The draft's duration is the sum of its sections, maintained by the server. Reordering renumbers inside the transaction through a temporary offset because ordinals are unique. A question with a verified solution (`question_math`) cannot be edited (409 `math_question_locked`); it can be moved, or removed and replaced.
- Concurrency: `test_version.revision` starts at 1. Every draft change and publish sends the revision it read. The server increments it in the same transaction or returns 409 `draft_changed` with the current revision.
- Publication checks: existing violations plus `no_sections`, `empty_section`, `empty_group`, `invalid_formula` (every math block must render with the renderer used by math import). `GET .../validation` returns them without publishing.
- Geometry: section type `geometry`. `figure` on a question is `{kind:"rect",w,h}`, `{kind:"triangle",a,b}`, `{kind:"circle",r}` or `{kind:"angle",deg}` (`deg` may be `"?"`). Numbers are above zero; triangle `a + b < 180`; angle `0 < deg < 180`. Units are cm. The renderer lives in `@pp/common`, draws the figure and its screen-reader description from the numbers, with "Not drawn to scale" under it. Violations `figure_mismatch` (for the recognised prompts: area and perimeter of a rectangle, third angle of a triangle, diameter of a circle, the marked answer must equal the computed value) and `invalid_figure` (bad numbers). Saving or publishing is refused while either exists. Figures are in export and import, in the MCP question tools (`figure` argument) and in the learner and admin previews.
- Media upload: MP3, WAV, PNG, JPEG or WebP, up to 20 MB. Tickets: 32 random bytes, only the SHA-256 stored, expire after 10 minutes, work once, bound to kind and MIME type. `POST /api/media-uploads` checks the token in a guard before the body is read; the ticket is marked used in the same transaction as the media row so a failed upload can be retried; identical bytes resolve the ticket to the existing asset; the token can only add one media file.
- Audit: every admin change inserts an `admin_audit_log` row **in the same transaction**, with the admin subject and the client id (`insertAdminAudit` from `@pp/db/admin`, Phase 1). This includes the existing question patch.
- MCP tools declare `readOnlyHint` or `destructiveHint` (publish, delete, remove, archive are destructive). The MCP keeps its response size guard and 256 KB request limit, never imports `@pp/db`, and only calls `/api/admin/` paths. API errors keep the problem format and the MCP shows the problem type, title and violations (never tokens or stack traces).
- `docs/api/openapi.yaml` is updated with every API change. Every phase passes `pnpm typecheck`, `pnpm test` and `pnpm lint`.
- Style (enforced by `pnpm lint` / Prettier): TypeScript ESM, no semicolons, double quotes, trailing commas, 80 columns, `.js` suffix on relative imports. Code blocks in this plan are written compactly: before each commit run `pnpm exec prettier --write <touched files>` and `pnpm exec oxlint <touched dirs>` and fix what they report.
- Environment: do not add dependencies (`pnpm install` needs a registry token that is not available; use what `node_modules` has). `@pp/db` and `@pp/server` read `@pp/common` / `@pp/db` from `dist`: after changing `packages/common` or `packages/db` run `pnpm --filter @pp/common build` (and `pnpm --filter @pp/db build`) before running tests in a package that depends on it. Each `packages/db` and `packages/server` test file starts PostgreSQL 16 through Testcontainers (about 70 s per file, Docker must run): run only the files a task names; the full suite runs once, in the last task of the last file.
- Branch `feature/admin-management` stays checked out. Commit after each task. Never push, merge, tag or switch branches (a push to `main` deploys production).

## Review Focus

Inputs and conditions the spec implies but a happy path would miss, each pinned by a named test in the task that owns it:

1. An upload with a wrong type, an oversize file or a duplicate is refused or explained in words; a type refusal sends nothing. Task 37.
2. An upload ticket that has expired, was already used, belongs to another admin or expects the other kind of file says so plainly, and the countdown stops at 00:00. Task 38.
3. Pictures get their signed preview URL lazily and a failed preview never breaks the grid. Task 37.
4. Opening `/media?upload=<unknown id>` says the link is not there rather than showing the library or a blank. Task 38.
5. After the retirement nothing references the interim question editor or the old patch client. Task 39.

## File structure

- `packages/admin/src/lib`: create `use-media-preview.ts`, `use-countdown.ts`; modify `nav.ts`, `admin-api.ts` (retire `patchDraftQuestion`).
- `packages/admin/src/components`: create `MediaCard`, `UploadTicketView`; delete `AdminQuestionEditor` (+ test).
- `packages/admin/src/pages`: create `_shell.media.tsx`; modify `shell.test.tsx`.

---

### Task 37: Media library: browse, search, preview, upload

**Files:**
- Create: `packages/admin/src/lib/use-media-preview.ts`, `packages/admin/src/components/MediaCard.tsx`, `packages/admin/src/pages/_shell.media.tsx`
- Test: `packages/admin/src/components/MediaCard.test.tsx`, `packages/admin/src/pages/media.test.tsx`

**Interfaces:**
- Consumes: Tasks 27 and 34 (`listMedia`, `previewUrl`, `uploadMedia`, `checkUpload`, `UploadDrop`).
- Produces: route `/media` (search `{ upload?: string }` is used by Task 38); `MediaLibraryScreen`; `MediaCard({ item, playing, onPlay, onCopy })` (readable name, size and date, "Used N×" or "Not used", audio Play or image preview, copy-filename button); `useMediaPreview(): { playingId; toggle(item); imageUrls }` (asks `previewUrl`, plays one audio at a time, stops at the end).

- [ ] **Step 1: Write the failing tests**

`packages/admin/src/components/MediaCard.test.tsx`:

```tsx
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { MediaCard } from "./MediaCard.js"

afterEach(cleanup)
const audio = { id: "m1", kind: "audio" as const, filename: "abc.mp3", originalName: "library-book.mp3", mimeType: "audio/mpeg", byteSize: 212_000, checksum: "x", createdAt: "2026-11-01T10:00:00Z", usedBy: 2 }

describe("MediaCard", () => {
  it("shows the readable name, the size, how often it is used, and plays", async () => {
    const onPlay = vi.fn()

    render(<MediaCard item={audio} playing={false} imageUrl={null} onPlay={onPlay} onCopy={vi.fn()} />)

    expect(screen.getByText("library-book.mp3")).toBeInTheDocument()
    expect(screen.getByText(/207 KB/)).toBeInTheDocument()
    expect(screen.getByText("Used 2×")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Play" }))
    expect(onPlay).toHaveBeenCalledWith(audio)
  })

  it("falls back to the stored name, says Not used, and shows Playing while it plays", () => {
    render(<MediaCard item={{ ...audio, originalName: null, usedBy: 0 }} playing imageUrl={null} onPlay={vi.fn()} onCopy={vi.fn()} />)

    expect(screen.getByText("abc.mp3")).toBeInTheDocument()
    expect(screen.getByText("Not used")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Playing" })).toHaveAttribute("aria-pressed", "true")
  })

  it("shows a picture with its name as the alternative, and copies the filename a cited file needs", async () => {
    const onCopy = vi.fn()

    render(<MediaCard item={{ ...audio, kind: "image", filename: "p.png", originalName: "garden.png" }} playing={false} imageUrl="/api/media/p.png?exp=1&sig=2" onPlay={vi.fn()} onCopy={onCopy} />)

    expect(screen.getByRole("img", { name: "garden.png" })).toHaveAttribute("src", "/api/media/p.png?exp=1&sig=2")
    await userEvent.click(screen.getByRole("button", { name: "Copy file name garden.png" }))
    expect(onCopy).toHaveBeenCalledWith("p.png")
  })
})
```

`packages/admin/src/pages/media.test.tsx`:

```tsx
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import * as mediaApi from "../lib/media-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { MediaLibraryScreen } from "./_shell.media.js"

vi.mock("../lib/media-api.js", async (original) => ({ ...(await original<typeof mediaApi>()), listMedia: vi.fn(), previewUrl: vi.fn(), uploadMedia: vi.fn() }))

afterEach(cleanup)
const item = (over: object = {}) => ({ id: "m1", kind: "audio", filename: "abc.mp3", originalName: "farm-trip.mp3", mimeType: "audio/mpeg", byteSize: 268_000, checksum: "x", createdAt: "2026-11-01T10:00:00Z", usedBy: 1, ...over })

describe("the media library", () => {
  it("lists files, filters by kind and searches names", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({ items: [item()], nextCursor: null } as never)
    renderWithRouter(<MediaLibraryScreen />, "/media")

    expect(await screen.findByText("farm-trip.mp3")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Pictures" }))
    await waitFor(() => expect(mediaApi.listMedia).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "image" })))
    await userEvent.type(screen.getByLabelText("Search file names"), "farm")
    await waitFor(() => expect(mediaApi.listMedia).toHaveBeenLastCalledWith(expect.objectContaining({ search: "farm" })))
  })

  it("says so when there is nothing, and offers the upload", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({ items: [], nextCursor: null } as never)
    renderWithRouter(<MediaLibraryScreen />, "/media")

    expect(await screen.findByText("No files here")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Upload" })).toBeInTheDocument()
  })

  it("uploads a file, refreshes the list and says so; a refusal is shown, not sent", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({ items: [], nextCursor: null } as never)
    vi.mocked(mediaApi.uploadMedia).mockResolvedValue({ ...item({ id: "m2" }), duplicate: false } as never)
    renderWithRouter(<MediaLibraryScreen />, "/media")

    await userEvent.click(await screen.findByRole("button", { name: "Upload" }))
    await userEvent.upload(screen.getByLabelText("Choose a file to upload"), new File(["x"], "bad.gif"))
    expect(await screen.findByRole("alert")).toHaveTextContent("bad.gif is not a supported type.")
    expect(mediaApi.uploadMedia).not.toHaveBeenCalled()

    await userEvent.upload(screen.getByLabelText("Choose a file to upload"), new File(["x"], "farm.mp3", { type: "audio/mpeg" }))
    await waitFor(() => expect(mediaApi.uploadMedia).toHaveBeenCalledWith(expect.objectContaining({ kind: "audio" })))
    await waitFor(() => expect(mediaApi.listMedia.mock.calls.length).toBeGreaterThan(1))
  })

  it("a duplicate refusal and a network failure are said plainly", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({ items: [], nextCursor: null } as never)
    vi.mocked(mediaApi.uploadMedia).mockRejectedValueOnce(new mediaApi.UploadFailure(409, "duplicate_filename", "A media file with these exact bytes already exists."))
    renderWithRouter(<MediaLibraryScreen />, "/media")

    await userEvent.click(await screen.findByRole("button", { name: "Upload" }))
    await userEvent.upload(screen.getByLabelText("Choose a file to upload"), new File(["x"], "farm.mp3", { type: "audio/mpeg" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("This file is already in the library.")

    vi.mocked(mediaApi.uploadMedia).mockRejectedValueOnce(new mediaApi.UploadFailure(0, "network", "The upload failed. Check your connection and choose the file again."))
    await userEvent.upload(screen.getByLabelText("Choose a file to upload"), new File(["y"], "farm2.mp3", { type: "audio/mpeg" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("The upload failed. Check your connection and choose the file again.")
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/admin && npx vitest run src/components/MediaCard.test.tsx src/pages/media.test.tsx`
Expected: FAIL (missing modules).

- [ ] **Step 3: Implement.**

`components/MediaCard.tsx`:

```tsx
import type { AdminMediaItem } from "@pp/common"
import { formatDay } from "../lib/format.js"
import { Icon } from "./Icon.js"

export interface MediaCardProps {
  readonly item: AdminMediaItem
  readonly playing: boolean
  readonly imageUrl: string | null
  readonly onPlay: (item: AdminMediaItem) => void
  readonly onCopy: (filename: string) => void
}

export function MediaCard({ item, playing, imageUrl, onPlay, onCopy }: MediaCardProps) {
  const name = item.originalName ?? item.filename

  return (
    <article className="card stack">
      <div className="thumb">
        {item.kind === "audio" ? (
          <button className="btn sec" type="button" aria-pressed={playing} onClick={() => onPlay(item)}>
            <Icon name={playing ? "pause" : "play"} size="sm" />{playing ? "Playing" : "Play"}
          </button>
        ) : imageUrl ? (
          <img className="pic" src={imageUrl} alt={name} />
        ) : (
          <span className="pic"><Icon name="image" size="lg" /></span>
        )}
      </div>
      <div>
        <strong className="break">{name}</strong>
        <p className="meta">{Math.max(1, Math.round(item.byteSize / 1024))} KB · {formatDay(item.createdAt)}</p>
      </div>
      <div className="row">
        <span className={`chip ${item.usedBy > 0 ? "teal" : ""}`}>{item.usedBy > 0 ? `Used ${item.usedBy}×` : "Not used"}</span>
        <span className="grow" />
        <button className="iconbtn" type="button" aria-label={`Copy file name ${name}`} onClick={() => onCopy(item.filename)}><Icon name="copy" size="sm" /></button>
      </div>
    </article>
  )
}
```

`lib/use-media-preview.ts`:

```ts
import type { AdminMediaItem } from "@pp/common"
import { useEffect, useRef, useState } from "react"
import { previewUrl } from "./media-api.js"

/** One recording plays at a time; pictures get a signed URL when the card first shows them. */
export function useMediaPreview(items: readonly AdminMediaItem[]) {
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({})
  const audio = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    for (const item of items) {
      if (item.kind === "image" && !imageUrls[item.id]) {
        void previewUrl(item.id).then((out) => setImageUrls((current) => ({ ...current, [item.id]: out.url })), () => undefined)
      }
    }
    // Only items not yet resolved are fetched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items])

  useEffect(() => () => audio.current?.pause(), [])

  async function toggle(item: AdminMediaItem): Promise<void> {
    audio.current?.pause()

    if (playingId === item.id) {
      setPlayingId(null)

      return
    }

    try {
      const { url } = await previewUrl(item.id)
      const next = new Audio(url)

      next.addEventListener("ended", () => setPlayingId(null))
      audio.current = next
      setPlayingId(item.id)
      await next.play()
    } catch {
      setPlayingId(null)
    }
  }

  return { playingId, imageUrls, toggle }
}
```

`pages/_shell.media.tsx` (the `/media` route; Task 38 adds the ticket page to its component):

```tsx
import type { AdminMediaItem } from "@pp/common"
import { createFileRoute } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { Icon } from "../components/Icon.js"
import { MediaCard } from "../components/MediaCard.js"
import { Sheet } from "../components/Sheet.js"
import { UploadDrop } from "../components/UploadDrop.js"
import { checkUpload, kindOfFile, listMedia, UploadFailure, uploadMedia } from "../lib/media-api.js"
import { showToast } from "../lib/toast.js"
import { useMediaPreview } from "../lib/use-media-preview.js"

export const Route = createFileRoute("/_shell/media")({
  validateSearch: (search: Record<string, unknown>): { upload?: string } => (typeof search.upload === "string" && search.upload !== "" ? { upload: search.upload } : {}),
  component: MediaRoute,
})

function MediaRoute() {
  return <MediaLibraryScreen />
}

const KIND_FILTERS = [["all", "All"], ["audio", "Recordings"], ["image", "Pictures"]] as const

export function MediaLibraryScreen() {
  const [kind, setKind] = useState<"all" | "audio" | "image">("all")
  const [search, setSearch] = useState("")
  const [items, setItems] = useState<AdminMediaItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const preview = useMediaPreview(items)

  useEffect(() => {
    void listMedia({ limit: 100, ...(kind === "all" ? {} : { kind }), ...(search.trim() ? { search: search.trim() } : {}) }).then(
      (page) => { setItems(page.items); setLoaded(true) },
      () => setLoaded(true),
    )
  }, [kind, search, refresh])

  async function upload(file: File): Promise<void> {
    const refusal = checkUpload(file)

    if (refusal) {
      setError(refusal)

      return
    }

    setBusy(true)
    setError(null)

    try {
      const made = await uploadMedia({ file, kind: kindOfFile(file)! })

      setUploading(false)
      setRefresh((n) => n + 1)
      showToast(`${made.originalName ?? made.filename} uploaded.`)
    } catch (caught) {
      setError(caught instanceof UploadFailure && caught.type === "duplicate_filename" ? "This file is already in the library." : caught instanceof Error ? caught.message : "The upload failed.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="wrap stack lg">
      <div className="pagehead">
        <div className="grow"><h1 className="title" tabIndex={-1} data-title>Media</h1><p className="sub">MP3, WAV, PNG, JPEG or WebP, up to 20 MB each.</p></div>
        <div className="actions"><button className="btn" type="button" onClick={() => { setError(null); setUploading(true) }}><Icon name="upload" size="sm" />Upload</button></div>
      </div>
      <div className="filters">
        <div className="search"><label className="sr" htmlFor="msearch">Search file names</label><input className="input" type="search" id="msearch" placeholder="Search file names" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
        <div className="seg" role="group" aria-label="Filter">{KIND_FILTERS.map(([value, label]) => <button type="button" key={value} aria-pressed={kind === value} onClick={() => setKind(value)}>{label}</button>)}</div>
      </div>
      {loaded && items.length === 0 ? (
        <div className="card empty"><span className="ticon"><Icon name="image" size="lg" /></span><p className="h2">No files here</p><p className="sub">Upload a recording or a picture.</p></div>
      ) : (
        <div className="mediagrid">{items.map((item) => <MediaCard key={item.id} item={item} playing={preview.playingId === item.id} imageUrl={preview.imageUrls[item.id] ?? null} onPlay={(i) => void preview.toggle(i)} onCopy={(name) => void navigator.clipboard.writeText(name).then(() => showToast("Copied"))} />)}</div>
      )}
      <Sheet open={uploading} onOpenChange={setUploading} title="Upload media"><UploadDrop busy={busy} error={error} onFile={(file) => void upload(file)} /></Sheet>
    </div>
  )
}
```

Regenerate the route tree with `pnpm --filter @pp/admin exec vite build`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/admin && npx vitest run src && pnpm --filter @pp/admin typecheck && pnpm exec frontend-lint packages/admin/src`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): media library with search, preview and upload"
```

---

### Task 38: The browser upload page: `/media?upload=<ticketId>` and its expired and used states

**Files:**
- Create: `packages/admin/src/lib/use-countdown.ts`, `packages/admin/src/components/UploadTicketView.tsx`
- Modify: `packages/admin/src/pages/_shell.media.tsx`
- Test: `packages/admin/src/lib/use-countdown.test.ts`, `packages/admin/src/components/UploadTicketView.test.tsx`, `packages/admin/src/pages/media-ticket.test.tsx`

**Interfaces:**
- Consumes: `getUploadTicket`, `uploadMedia`, `checkUpload`, `UploadDrop`; `UploadTicketStatus` from `@pp/common`.
- Produces: `useCountdown(expiresAt: string | null): { seconds: number; label: string }` (`mm:ss`, never below 0, ticks each second); `UploadTicketView({ ticket, secondsLeft, busy, error, done, onFile })` (stateless) showing the prototype's "Upload for Claude" card, and the three non-upload states; the `/media?upload=<id>` screen `UploadTicketScreen({ ticketId })` chosen by `MediaRoute` when the `upload` search param is present.
  - States: **pending** (card: "Asked by Claude, signed in as you", "File type" Recording (MP3 or WAV) or Picture, "Expires in mm:ss · works once", drop zone); **uploading**; **done** ("Uploaded", the file name, "See it in media"); **expired** ("This upload link has expired", "Links last 10 minutes. Ask Claude for a new one."); **used** ("This upload link was already used", "Each link accepts one file. Ask Claude for a new one.", and the file it produced when there is one); a kind mismatch ("This upload expects a recording (MP3 or WAV).") before anything is sent; an unknown ticket ("That upload link isn't here").

- [ ] **Step 1: Write the failing tests**

`packages/admin/src/lib/use-countdown.test.ts`:

```ts
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useCountdown } from "./use-countdown.js"

describe("useCountdown", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-02T10:00:00Z"))
  })
  afterEach(() => vi.useRealTimers())

  it("counts down in mm:ss and stops at zero", () => {
    const { result } = renderHook(() => useCountdown("2026-12-02T10:10:00Z"))

    expect(result.current).toEqual({ seconds: 600, label: "10:00" })
    act(() => vi.advanceTimersByTime(61_000))
    expect(result.current).toEqual({ seconds: 539, label: "08:59" })
    act(() => vi.advanceTimersByTime(700_000))
    expect(result.current).toEqual({ seconds: 0, label: "00:00" })
  })

  it("is zero without an expiry", () => {
    expect(renderHook(() => useCountdown(null)).result.current.seconds).toBe(0)
  })
})
```

`packages/admin/src/components/UploadTicketView.test.tsx`:

```tsx
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { UploadTicketView } from "./UploadTicketView.js"

afterEach(cleanup)
const ticket = (over: object = {}) => ({ id: "t1", kind: "audio", mimeType: "audio/mpeg", status: "pending", expiresAt: "2026-12-02T10:10:00Z", usedAt: null, media: null, ...over }) as never
const props = { secondsLeft: 540, busy: false, error: null, done: null, onFile: vi.fn() }

describe("UploadTicketView", () => {
  it("pending: says who asked, what to send, how long is left, and takes a file", async () => {
    const onFile = vi.fn()

    render(<UploadTicketView ticket={ticket()} {...props} onFile={onFile} />)

    expect(screen.getByRole("heading", { name: "Upload for Claude" })).toBeInTheDocument()
    expect(screen.getByText("Claude, signed in as you")).toBeInTheDocument()
    expect(screen.getByText("Recording (MP3 or WAV)")).toBeInTheDocument()
    expect(screen.getByText(/09:00/)).toBeInTheDocument()
    expect(screen.getByText(/works once/)).toBeInTheDocument()
    await userEvent.upload(screen.getByLabelText("Choose a file to upload"), new File(["x"], "a.mp3", { type: "audio/mpeg" }))
    expect(onFile).toHaveBeenCalled()
  })

  it("an image ticket asks for a picture", () => {
    render(<UploadTicketView ticket={ticket({ kind: "image", mimeType: "image/png" })} {...props} />)

    expect(screen.getByText("Picture (PNG, JPEG or WebP)")).toBeInTheDocument()
  })

  it("expired: says so and how to get a new link, with no drop zone", () => {
    render(<UploadTicketView ticket={ticket({ status: "expired" })} {...props} secondsLeft={0} />)

    expect(screen.getByText("This upload link has expired")).toBeInTheDocument()
    expect(screen.getByText("Links last 10 minutes. Ask Claude for a new one.")).toBeInTheDocument()
    expect(screen.queryByLabelText("Choose a file to upload")).toBeNull()
  })

  it("running out of time while the page is open also reads as expired", () => {
    render(<UploadTicketView ticket={ticket()} {...props} secondsLeft={0} />)

    expect(screen.getByText("This upload link has expired")).toBeInTheDocument()
  })

  it("used: says so, and names the file it produced", () => {
    render(<UploadTicketView ticket={ticket({ status: "used", usedAt: "2026-12-02T10:01:00Z", media: { id: "m", filename: "abc.mp3", originalName: "farm.mp3" } })} {...props} />)

    expect(screen.getByText("This upload link was already used")).toBeInTheDocument()
    expect(screen.getByText("Each link accepts one file. Ask Claude for a new one.")).toBeInTheDocument()
    expect(screen.getByText("farm.mp3")).toBeInTheDocument()
  })

  it("done: tells the admin to go back to the chat", () => {
    render(<UploadTicketView ticket={ticket()} {...props} done="farm.mp3" />)

    expect(screen.getByText("Uploaded")).toBeInTheDocument()
    expect(screen.getByText(/Claude can now use/)).toHaveTextContent("farm.mp3")
    expect(screen.getByRole("link", { name: "See it in media" })).toBeInTheDocument()
  })
})
```

`packages/admin/src/pages/media-ticket.test.tsx`:

```tsx
import { cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import * as mediaApi from "../lib/media-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { UploadTicketScreen } from "./_shell.media.js"

vi.mock("../lib/media-api.js", async (original) => ({ ...(await original<typeof mediaApi>()), getUploadTicket: vi.fn(), uploadMedia: vi.fn() }))

afterEach(cleanup)
const pending = (over: object = {}) => ({ id: "t1", kind: "audio", mimeType: "audio/mpeg", status: "pending", expiresAt: new Date(Date.now() + 600_000).toISOString(), usedAt: null, media: null, ...over }) as never

describe("the browser upload page", () => {
  it("sends the file with the ticket id and then says it is done", async () => {
    vi.mocked(mediaApi.getUploadTicket).mockResolvedValue(pending())
    vi.mocked(mediaApi.uploadMedia).mockResolvedValue({ id: "m1", kind: "audio", filename: "abc.mp3", originalName: "farm.mp3", duplicate: false } as never)
    renderWithRouter(<UploadTicketScreen ticketId="t1" />, "/media")

    await userEvent.upload(await screen.findByLabelText("Choose a file to upload"), new File(["x"], "farm.mp3", { type: "audio/mpeg" }))

    await waitFor(() => expect(mediaApi.uploadMedia).toHaveBeenCalledWith({ file: expect.any(File), kind: "audio", ticketId: "t1" }))
    expect(await screen.findByText("Uploaded")).toBeInTheDocument()
  })

  it("refuses a picture for a recording ticket before sending", async () => {
    vi.mocked(mediaApi.getUploadTicket).mockResolvedValue(pending())
    renderWithRouter(<UploadTicketScreen ticketId="t1" />, "/media")

    await userEvent.upload(await screen.findByLabelText("Choose a file to upload"), new File(["x"], "p.png", { type: "image/png" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("This upload expects a recording (MP3 or WAV).")
    expect(mediaApi.uploadMedia).not.toHaveBeenCalled()
  })

  it("a ticket that expires between opening the page and sending says expired", async () => {
    vi.mocked(mediaApi.getUploadTicket).mockResolvedValue(pending())
    vi.mocked(mediaApi.uploadMedia).mockRejectedValue(new mediaApi.UploadFailure(410, "upload_ticket_expired", "This upload ticket has expired."))
    renderWithRouter(<UploadTicketScreen ticketId="t1" />, "/media")

    await userEvent.upload(await screen.findByLabelText("Choose a file to upload"), new File(["x"], "farm.mp3", { type: "audio/mpeg" }))

    expect(await screen.findByText("This upload link has expired")).toBeInTheDocument()
  })

  it("a ticket another admin made, and an unknown one, are said plainly", async () => {
    vi.mocked(mediaApi.getUploadTicket).mockResolvedValueOnce(pending())
    vi.mocked(mediaApi.uploadMedia).mockRejectedValueOnce(new mediaApi.UploadFailure(403, "upload_ticket_not_yours", "This upload ticket belongs to another admin."))
    renderWithRouter(<UploadTicketScreen ticketId="t1" />, "/media")
    await userEvent.upload(await screen.findByLabelText("Choose a file to upload"), new File(["x"], "farm.mp3", { type: "audio/mpeg" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("This upload link was made by another admin. Sign in as the admin who asked Claude.")

    cleanup()
    vi.mocked(mediaApi.getUploadTicket).mockRejectedValueOnce(new Error("404"))
    renderWithRouter(<UploadTicketScreen ticketId="gone" />, "/media")
    expect(await screen.findByText("That upload link isn't here")).toBeInTheDocument()
  })

  it("an already used ticket shows the used state without a drop zone", async () => {
    vi.mocked(mediaApi.getUploadTicket).mockResolvedValue(pending({ status: "used", usedAt: "2026-12-02T10:01:00Z", media: { id: "m", filename: "abc.mp3", originalName: "farm.mp3" } }))
    renderWithRouter(<UploadTicketScreen ticketId="t1" />, "/media")

    expect(await screen.findByText("This upload link was already used")).toBeInTheDocument()
    expect(screen.queryByLabelText("Choose a file to upload")).toBeNull()
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/admin && npx vitest run src/lib/use-countdown.test.ts src/components/UploadTicketView.test.tsx src/pages/media-ticket.test.tsx`
Expected: FAIL (missing modules).

- [ ] **Step 3: Implement.**

`lib/use-countdown.ts`:

```ts
import { useEffect, useState } from "react"

const left = (expiresAt: string | null): number => (expiresAt === null ? 0 : Math.max(0, Math.round((Date.parse(expiresAt) - Date.now()) / 1000)))
const clock = (s: number): string => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`

export function useCountdown(expiresAt: string | null): { seconds: number; label: string } {
  const [seconds, setSeconds] = useState(() => left(expiresAt))

  useEffect(() => {
    setSeconds(left(expiresAt))

    const timer = setInterval(() => setSeconds(left(expiresAt)), 1000)

    return () => clearInterval(timer)
  }, [expiresAt])

  return { seconds, label: clock(seconds) }
}
```

`components/UploadTicketView.tsx`:

```tsx
import type { UploadTicketStatus } from "@pp/common"
import { Link } from "@tanstack/react-router"
import { Icon } from "./Icon.js"
import { UploadDrop } from "./UploadDrop.js"

export interface UploadTicketViewProps {
  readonly ticket: UploadTicketStatus
  readonly secondsLeft: number
  readonly busy: boolean
  readonly error: string | null
  /** The file name once this page has uploaded it. */
  readonly done: string | null
  readonly onFile: (file: File) => void
}

const STATE = (icon: "clock" | "check", title: string, text: React.ReactNode) => (
  <div className="card empty">
    <span className="ticon"><Icon name={icon} size="lg" /></span>
    <p className="h2">{title}</p>
    <p className="sub">{text}</p>
    <Link className="btn" to="/media">{icon === "check" ? "See it in media" : "Go to media"}</Link>
  </div>
)

export function UploadTicketView({ ticket, secondsLeft, busy, error, done, onFile }: UploadTicketViewProps) {
  const label = ticket.kind === "audio" ? "Recording (MP3 or WAV)" : "Picture (PNG, JPEG or WebP)"
  const minutes = `${String(Math.floor(secondsLeft / 60)).padStart(2, "0")}:${String(secondsLeft % 60).padStart(2, "0")}`
  const expired = ticket.status === "expired" || (ticket.status === "pending" && secondsLeft === 0 && done === null)
  let body: React.ReactNode

  if (done !== null) {
    body = STATE("check", "Uploaded", <>Claude can now use <strong className="break">{done}</strong>. Return to your chat.</>)
  } else if (ticket.status === "used") {
    body = STATE("clock", "This upload link was already used", <>Each link accepts one file. Ask Claude for a new one.{ticket.media ? <><br /><strong className="break">{ticket.media.originalName ?? ticket.media.filename}</strong></> : null}</>)
  } else if (expired) {
    body = STATE("clock", "This upload link has expired", "Links last 10 minutes. Ask Claude for a new one.")
  } else {
    body = (
      <>
        <div className="card">
          <dl className="kv">
            <dt>Asked by</dt><dd>Claude, signed in as you</dd>
            <dt>File type</dt><dd>{label}</dd>
            <dt>Expires in</dt><dd><span className="mono">{minutes}</span> · works once</dd>
          </dl>
        </div>
        <UploadDrop busy={busy} error={error} onFile={onFile} />
      </>
    )
  }

  return (
    <div className="wrap narrow stack lg">
      <div className="pagehead"><div className="grow"><h1 className="title" tabIndex={-1} data-title>Upload for Claude</h1><p className="sub">Claude asked for a file. Choose it here.</p></div></div>
      {body}
    </div>
  )
}
```

`pages/_shell.media.tsx`: add the ticket screen and route to it:

```tsx
import type { UploadTicketStatus } from "@pp/common"
import { UploadTicketView } from "../components/UploadTicketView.js"
import { getUploadTicket } from "../lib/media-api.js"
import { useCountdown } from "../lib/use-countdown.js"

function MediaRoute() {
  const { upload } = Route.useSearch()

  return upload ? <UploadTicketScreen ticketId={upload} /> : <MediaLibraryScreen />
}

export function UploadTicketScreen({ ticketId }: { readonly ticketId: string }) {
  const [ticket, setTicket] = useState<UploadTicketStatus | null | "gone">(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const clock = useCountdown(ticket && ticket !== "gone" ? ticket.expiresAt : null)

  useEffect(() => {
    void getUploadTicket(ticketId).then(setTicket, () => setTicket("gone"))
  }, [ticketId])

  if (ticket === "gone") {
    return <div className="wrap narrow"><div className="card empty"><p className="h2">That upload link isn't here</p></div></div>
  }

  if (ticket === null) {
    return <p className="meta" role="status">Loading…</p>
  }

  async function send(file: File): Promise<void> {
    const current = ticket as UploadTicketStatus
    const refusal = checkUpload(file, current.kind)

    if (refusal) {
      setError(refusal)

      return
    }

    setBusy(true)
    setError(null)

    try {
      const made = await uploadMedia({ file, kind: current.kind, ticketId })

      setDone(made.originalName ?? made.filename)
    } catch (caught) {
      const type = caught instanceof UploadFailure ? caught.type : ""

      if (type === "upload_ticket_expired") {
        setTicket({ ...current, status: "expired" })
      } else if (type === "upload_ticket_used") {
        setTicket({ ...current, status: "used" })
      } else if (type === "upload_ticket_not_yours") {
        setError("This upload link was made by another admin. Sign in as the admin who asked Claude.")
      } else {
        setError(caught instanceof Error ? caught.message : "The upload failed.")
      }
    } finally {
      setBusy(false)
    }
  }

  return <UploadTicketView ticket={ticket} secondsLeft={clock.seconds} busy={busy} error={error} done={done} onFile={(file) => void send(file)} />
}
```

(merge the new imports into the file's existing ones; `MediaRoute` replaces Task 37's version.)

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/admin && npx vitest run src && pnpm --filter @pp/admin typecheck && pnpm exec frontend-lint packages/admin/src`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): the browser upload page for Claude's upload tickets, with its expired and used states"
```

---

### Task 39: Retire the interim question editor, add Questions and Media to the nav, full gate

**Files:**
- Delete: `packages/admin/src/components/AdminQuestionEditor.tsx` and its test (copied in by Part 2), the `patchDraftQuestion` function and its test cases in `packages/admin/src/lib/admin-api.ts` / `admin-api.test.ts`
- Modify: `packages/admin/src/lib/nav.ts`, `packages/admin/src/components/shell.test.tsx`, `packages/admin/src/pages/_shell.tsx` only if it lists nav items itself
- Test: `packages/admin/src/lib/nav.test.ts` (create), the whole repository

**Interfaces:**
- Consumes: everything above.
- Produces: `NAV_ITEMS` gains `{ to: "/questions", label: "Questions", icon: "list", phone: false }` and `{ to: "/media", label: "Media", icon: "image", phone: false }` (they sit in the More sheet, as in the prototype); `topBarFor` titles `questions` and `media`; no reference to `AdminQuestionEditor` or the admin app's `patchDraftQuestion` remains (the draft editor replaced them).

- [ ] **Step 1: Write the failing test** `packages/admin/src/lib/nav.test.ts`

```ts
import { describe, expect, it } from "vitest"
import { NAV_ITEMS, topBarFor } from "./nav.js"

describe("the admin navigation", () => {
  it("has Questions and Media in the More sheet, not on the phone tab bar", () => {
    const questions = NAV_ITEMS.find((item) => item.to === "/questions")
    const media = NAV_ITEMS.find((item) => item.to === "/media")

    expect(questions).toMatchObject({ label: "Questions", icon: "list", phone: false })
    expect(media).toMatchObject({ label: "Media", icon: "image", phone: false })
  })

  it("titles the top bar for both and gives the question view a way back", () => {
    expect(topBarFor("/questions")).toEqual({ title: "Questions", back: null })
    expect(topBarFor("/questions/v1/q1")).toEqual({ title: "Questions", back: "/questions" })
    expect(topBarFor("/media")).toEqual({ title: "Media", back: null })
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/admin && npx vitest run src/lib/nav.test.ts`
Expected: FAIL (`questions` is undefined).

- [ ] **Step 3: Implement.**

`lib/nav.ts`: append the two items to `NAV_ITEMS` (before "Math" so the More sheet reads Questions, Media, Math) and extend `TITLES` with `["questions", "Questions"]` and `["media", "Media"]`. Then retire the interim editor:

```bash
grep -rn "AdminQuestionEditor\|patchDraftQuestion" packages/admin/src
git rm packages/admin/src/components/AdminQuestionEditor.tsx packages/admin/src/components/AdminQuestionEditor.test.tsx
```

Delete the `patchDraftQuestion` export from `packages/admin/src/lib/admin-api.ts` and its cases from `admin-api.test.ts` (`DraftQuestionPatch` is now a different shape and the draft editor sends its own bodies); remove any import of either from remaining files (the quiz page no longer mounts the editor since Task 33). In `shell.test.tsx`, update the More-sheet case to expect Questions and Media entries. Run `grep -rn "AdminQuestionEditor\|patchDraftQuestion" packages/admin/src` again: it must print nothing.

- [ ] **Step 4: Run the full gate** (the one place the whole suite runs; the db and server suites take several minutes each because of Testcontainers)

```bash
pnpm install --frozen-lockfile   # only if node_modules is missing; needs the registry token
pnpm typecheck
pnpm test
pnpm lint
pnpm format
```

Expected: all green. Failure triage in this order: (1) a `packages/db` test that pinned an exact object now carrying new fields (`toMatchObject`); (2) a `packages/server` test still posting to publish without `{ revision }`; (3) `route.gen.ts` out of date (`pnpm --filter @pp/admin exec vite build`, then `git diff` must show only route-tree lines); (4) Prettier (`pnpm format:fix`); (5) `pnpm lint:api` (a YAML description containing `: `).

- [ ] **Step 5: Commit**

```bash
git add -A packages docs
git commit -m "feat(admin): Questions and Media in the nav; retire the interim question editor; phase 2 gate"
```

---

## Rollout (owner-run, not part of execution)

A merge to `main` deploys production, so Phase 2 is released as one unit after Phases 1 and 1b. Deploy-plane steps in `ai-devops` need the owner's approval; nothing here is automated by this plan.

1. **Database.** Migration 1018 runs at API start (additive, but `exports.down` is false: an enum value cannot be removed). Back up `ai_quiz` first (`pg_dump`); the migration rewrites `publication_violation` and relaxes the duration check (drafts only).
2. **Settings** in the quiz Helm values: `PUBLIC_BASE_URL=https://quiz.icovn.me` (the host used in the `curl` command a ticket returns); `ADMIN_HOST=quiz-admin.icovn.me` (already set in Phase 1b); `MEDIA_ROOT` unchanged. `MEDIA_MAX_BYTES` stays 20 MB. The upload route `POST /api/media-uploads` must be reachable on `quiz.icovn.me` (it is under `/api`, which the existing Kong and tunnel routes already pass).
3. **Release** this branch to `main`. Smoke-check, signed in as an admin: create a quiz, add a geometry section and a figure question, Check draft (ready), publish, revise, delete the draft; then in Claude Code, `create_media_upload` and run the returned `curl`, `get_media_upload` shows the file; confirm in the audit log that each row carries the admin subject and `clientId`.
4. **Learners.** A learner on `quiz.icovn.me` sees a geometry section's figure and caption in the run and review screens; archiving a quiz hides it from their library at the next list load, and an attempt already in progress finishes.
5. **MCP guide.** Republish the MCP guide with the new tools (names in `packages/mcp/README.md`); existing connectors pick up the longer `tools/list` on reconnect.

## Interfaces for later plans (3 to 5)

- Admin app: `lib/quiz-api.ts`, `lib/media-api.ts`, `lib/problem.ts`; the editor's `useDraftEditor.apply` pattern for any further draft change; `NodeEditor` is where a later plan adds node kinds; `UploadDrop` for any upload; `QuizActions` menu and `useQuizActions` for quiz-level actions; routes `/quizzes/new`, `/quizzes/import`, `/quizzes/$testId/{edit,check,export}`, `/questions`, `/questions/$versionId/$questionId`, `/media` (with `?upload=`).
- Phase 3 adds its "Who sees it" tab and assignment sheet to the quiz page `/quizzes/$testId`: add a third entry to the `tab` search values and a component beside `VersionsList`. Phase 4's generation screens link into `/quizzes/new` and the import flow.

## Self-review

- Spec coverage here: quiz create, import and export; quiz page with versions and publish with a violations panel (and the revision it names); revise, archive, unarchive, delete draft and delete quiz; the draft editor with outline, section, group and question forms, figure editor with live preview and text alternative, formula preview, learner preview, a `ConflictBanner` on `draft_changed`, an unsaved-changes prompt when leaving the editor, locked math question view; questions search list and published question view; media library with upload and preview; the `/media?upload=<ticketId>` browser upload page and its expired and used states.
- Deviations: new quiz is a page (`/quizzes/new`) rather than a sheet, and export a page rather than a sheet (both keep the prototype's wording); an unsaved question is the pseudo-node `nq:<groupId>` so no placeholder question is written to the draft; the question list endpoint gained the fields the list needs (Task 36).
- Placeholders: none. Where Part 2's component names or props may differ the tasks say to adapt the call sites against Part 2's Interfaces and keep the tested behaviour.
