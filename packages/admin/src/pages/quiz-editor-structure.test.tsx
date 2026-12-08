import { cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import * as mediaApi from "../lib/media-api.js"
import * as quizApi from "../lib/quiz-api.js"
import { IDS, versionDetail } from "../test/fixtures.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { DraftEditorScreen } from "./_shell.quizzes_.$testId.edit.js"

vi.mock("../lib/quiz-api.js", () => ({
  getVersion: vi.fn(),
  patchDraft: vi.fn(),
  reorderDraft: vi.fn(),
  validateDraft: vi.fn().mockResolvedValue({ violations: [] }),
  updateSection: vi.fn(),
  removeSection: vi.fn(),
  addSection: vi.fn(),
  addGroup: vi.fn(),
  updateGroup: vi.fn(),
  removeGroup: vi.fn(),
}))
vi.mock("../lib/media-api.js", async (original) => ({
  ...(await original<typeof mediaApi>()),
  listMedia: vi.fn(),
  uploadMedia: vi.fn(),
}))

afterEach(cleanup)
beforeEach(() => vi.clearAllMocks())
const test = {
  id: IDS.test,
  title: "Shapes",
  draftVersionId: IDS.version,
} as never
const screenFor = (node: { kind: "s" | "g"; id: string }, onNode = vi.fn()) =>
  renderWithRouter(
    <DraftEditorScreen
      test={test}
      initial={versionDetail()}
      node={node}
      onNode={onNode}
    />,
    "/quizzes",
  )

describe("section editing", () => {
  it("saves only the fields that changed, at the current revision", async () => {
    vi.mocked(quizApi.updateSection).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4 }),
    )
    screenFor({ kind: "s", id: IDS.section })

    await userEvent.clear(screen.getByLabelText("Time limit (minutes)"))
    await userEvent.type(screen.getByLabelText("Time limit (minutes)"), "12")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() =>
      expect(quizApi.updateSection).toHaveBeenCalledWith(
        IDS.version,
        IDS.section,
        { revision: 3, durationSeconds: 720 },
      ),
    )
  })

  it("does not call the server for an invalid form or an unchanged one", async () => {
    screenFor({ kind: "s", id: IDS.section })

    await userEvent.clear(screen.getByLabelText("Section title"))
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter a section title.",
    )
    expect(quizApi.updateSection).not.toHaveBeenCalled()
  })

  it("removing asks first, then removes the section and clears the selection", async () => {
    vi.mocked(quizApi.removeSection).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4, sections: [] }),
    )
    const onNode = vi.fn()

    screenFor({ kind: "s", id: IDS.section }, onNode)
    await userEvent.click(
      screen.getByRole("button", { name: "Remove section" }),
    )
    expect(quizApi.removeSection).not.toHaveBeenCalled()
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "The section and everything in it will be removed from the draft. Published versions are not affected.",
    )
    await userEvent.click(screen.getByRole("button", { name: "Remove" }))

    await waitFor(() =>
      expect(quizApi.removeSection).toHaveBeenCalledWith(
        IDS.version,
        IDS.section,
        3,
      ),
    )
    await waitFor(() => expect(onNode).toHaveBeenCalledWith(null))
  })
})

describe("group editing and adding", () => {
  it("a recording needs a file: choose from the library, then save the stimulus", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({
      items: [
        {
          id: "m1",
          kind: "audio",
          filename: "abc.mp3",
          originalName: "farm-trip.mp3",
          mimeType: "audio/mpeg",
          byteSize: 1,
          checksum: "x",
          createdAt: "2026-11-01T00:00:00Z",
          usedBy: 0,
        },
      ],
      nextCursor: null,
    })
    vi.mocked(quizApi.updateGroup).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4 }),
    )
    screenFor({ kind: "g", id: IDS.group })

    await userEvent.selectOptions(
      screen.getByLabelText("Material shown with these questions"),
      "audio",
    )
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a recording.")

    await userEvent.click(screen.getByRole("button", { name: "Choose" }))
    await userEvent.click(
      await screen.findByRole("button", { name: /farm-trip\.mp3/ }),
    )
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() =>
      expect(quizApi.updateGroup).toHaveBeenCalledWith(IDS.version, IDS.group, {
        revision: 3,
        stimulus: { type: "audio", mediaFilename: "abc.mp3" },
      }),
    )
  })

  it("uploading from the picker chooses the new file", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({
      items: [],
      nextCursor: null,
    })
    vi.mocked(mediaApi.uploadMedia).mockResolvedValue({
      id: "m2",
      kind: "audio",
      filename: "new.mp3",
      originalName: "new.mp3",
      mimeType: "audio/mpeg",
      byteSize: 1,
      checksum: "y",
      createdAt: "x",
      usedBy: 0,
      duplicate: false,
    })
    screenFor({ kind: "g", id: IDS.group })

    await userEvent.selectOptions(
      screen.getByLabelText("Material shown with these questions"),
      "audio",
    )
    await userEvent.click(screen.getByRole("button", { name: "Choose" }))
    await userEvent.upload(
      await screen.findByLabelText("Choose a file to upload"),
      new File(["x"], "new.mp3", { type: "audio/mpeg" }),
    )

    await waitFor(() =>
      expect(mediaApi.uploadMedia).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "audio" }),
      ),
    )
    expect(await screen.findByText("new.mp3")).toBeInTheDocument()
  })

  it("add section and add group create with sensible defaults and select the new item", async () => {
    vi.mocked(quizApi.addSection).mockResolvedValue({
      id: "s-new",
      revision: 4,
    })
    vi.mocked(quizApi.addGroup).mockResolvedValue({ id: "g-new", revision: 5 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4 }),
    )
    const onNode = vi.fn()

    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={null}
        onNode={onNode}
      />,
      "/quizzes",
    )
    await userEvent.click(screen.getByRole("button", { name: "Add section" }))

    await waitFor(() =>
      expect(quizApi.addSection).toHaveBeenCalledWith(IDS.version, {
        revision: 3,
        title: "New section",
        type: "vocabulary",
        durationSeconds: 300,
        navigation: "free",
        allowAnswerChange: true,
      }),
    )
    await waitFor(() =>
      expect(onNode).toHaveBeenCalledWith({ kind: "s", id: "s-new" }),
    )

    await userEvent.click(
      screen.getByRole("button", { name: "Add question group" }),
    )
    await waitFor(() =>
      expect(quizApi.addGroup).toHaveBeenCalledWith(IDS.version, {
        revision: 4,
        sectionId: IDS.section,
      }),
    )
    await waitFor(() =>
      expect(onNode).toHaveBeenCalledWith({ kind: "g", id: "g-new" }),
    )
  })
})
