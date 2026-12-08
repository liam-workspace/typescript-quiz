import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../lib/api-client.js"
import * as quizApi from "../lib/quiz-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { ExportScreen } from "./_shell.quizzes_.$testId.export.js"
import { ImportScreen } from "./_shell.quizzes.import.js"
import { NewQuizScreen } from "./_shell.quizzes.new.js"

vi.mock("../lib/quiz-api.js", () => ({
  createQuiz: vi.fn(),
  importQuiz: vi.fn(),
  exportQuiz: vi.fn(),
}))

const noop = (): void => undefined

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const problem = (p: object) =>
  Object.assign(Object.create(ApiError.prototype) as ApiError, { problem: p })

describe("new quiz", () => {
  it("needs a title, then creates the draft and opens the editor", async () => {
    const onCreated = vi.fn()

    vi.mocked(quizApi.createQuiz).mockResolvedValue({
      testId: "t1",
      versionId: "v1",
      version: 1,
      revision: 1,
      slug: "q",
    })
    renderWithRouter(<NewQuizScreen onCreated={onCreated} />)

    await userEvent.click(screen.getByRole("button", { name: "Create draft" }))
    expect(screen.getByLabelText("Title")).toHaveAccessibleDescription(
      "Enter a title.",
    )
    expect(quizApi.createQuiz).not.toHaveBeenCalled()

    await userEvent.type(screen.getByLabelText("Title"), "  Practice Test 4 ")
    await userEvent.selectOptions(
      screen.getByLabelText("Level"),
      "primary-step-2",
    )
    await userEvent.click(screen.getByRole("button", { name: "Create draft" }))

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("t1"))
    expect(quizApi.createQuiz).toHaveBeenCalledWith({
      title: "Practice Test 4",
      level: "primary-step-2",
    })
    expect(screen.getByRole("button", { name: "Create draft" })).toBeEnabled()
  })

  it("a taken title is said in the prototype's words", async () => {
    vi.mocked(quizApi.createQuiz).mockRejectedValue(
      problem({ type: "slug_taken", title: "x", status: 409 }),
    )
    renderWithRouter(<NewQuizScreen onCreated={vi.fn()} />)

    await userEvent.type(screen.getByLabelText("Title"), "Practice Test 3")
    await userEvent.click(screen.getByRole("button", { name: "Create draft" }))

    expect(
      await screen.findByText("A quiz with this title already exists."),
    ).toBeInTheDocument()
    expect(screen.getByLabelText("Title")).toHaveAttribute(
      "aria-invalid",
      "true",
    )
  })

  it("a retry clears the earlier refusal while it runs", async () => {
    let finish: (value: never) => void = () => undefined

    vi.mocked(quizApi.createQuiz)
      .mockReset()
      .mockRejectedValueOnce(
        problem({ type: "slug_taken", title: "x", status: 409 }),
      )
    renderWithRouter(<NewQuizScreen onCreated={vi.fn()} />)
    await userEvent.type(screen.getByLabelText("Title"), "Practice Test 3")
    await userEvent.click(screen.getByRole("button", { name: "Create draft" }))
    expect(
      await screen.findByText("A quiz with this title already exists."),
    ).toBeInTheDocument()

    vi.mocked(quizApi.createQuiz).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    await userEvent.click(screen.getByRole("button", { name: "Create draft" }))
    expect(
      screen.queryByText("A quiz with this title already exists."),
    ).toBeNull()
    finish({ testId: "t1" } as never)
  })

  it("any other refusal is shown in the server's words, and a busy server says to try again", async () => {
    vi.mocked(quizApi.createQuiz).mockRejectedValue(
      problem({
        type: "busy_try_again",
        title: "The server was busy with this resource. Try again.",
        status: 503,
      }),
    )
    renderWithRouter(<NewQuizScreen onCreated={vi.fn()} />)

    await userEvent.type(screen.getByLabelText("Title"), "Practice Test 3")
    await userEvent.click(screen.getByRole("button", { name: "Create draft" }))

    expect(
      await screen.findByText(
        "The server was busy with this resource. Try again.",
      ),
    ).toBeInTheDocument()
  })

  it("is one request at a time", async () => {
    let finish: (value: never) => void = () => undefined

    vi.mocked(quizApi.createQuiz)
      .mockReset()
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = resolve
          }),
      )
    renderWithRouter(<NewQuizScreen onCreated={vi.fn()} />)
    await userEvent.type(screen.getByLabelText("Title"), "Once{Enter}{Enter}")

    expect(quizApi.createQuiz).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("button", { name: "Create draft" })).toBeDisabled()
    finish({ testId: "t1" } as never)
  })
})

describe("import", () => {
  const doc = {
    title: "Weather",
    slug: "weather",
    durationSeconds: 60,
    sections: [
      {
        title: "V",
        type: "vocabulary",
        durationSeconds: 60,
        navigation: "free",
        allowAnswerChange: true,
        playback: null,
        instructions: [],
        groups: [
          {
            questions: [
              {
                questionKey: "q1",
                prompt: "Cold?",
                type: "single_choice",
                points: 1,
                choices: [
                  { label: "a", isCorrect: true },
                  { label: "b", isCorrect: false },
                ],
              },
            ],
          },
        ],
      },
    ],
  }

  it("refuses text that is not JSON, and a document with no title, slug or sections, before sending", async () => {
    renderWithRouter(<ImportScreen onImported={vi.fn()} />)

    await userEvent.type(screen.getByLabelText("Quiz document"), "not json")
    await userEvent.click(
      screen.getByRole("button", { name: "Import as draft" }),
    )
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This is not valid JSON.",
    )

    for (const text of [
      "{{}",
      '{{"title":"T","slug":"s","sections":[[]}',
      '{{"title":"","slug":"s","sections":[[1]}',
      '{{"title":"T","slug":"","sections":[[1]}',
      "null",
    ]) {
      await userEvent.clear(screen.getByLabelText("Quiz document"))
      await userEvent.type(screen.getByLabelText("Quiz document"), text)
      await userEvent.click(
        screen.getByRole("button", { name: "Import as draft" }),
      )
      expect(screen.getByRole("alert")).toHaveTextContent(
        "The document needs a title, a slug and at least one section.",
      )
    }

    expect(quizApi.importQuiz).not.toHaveBeenCalled()
  })

  it("imports a valid document as a draft; the server's refusal is shown", async () => {
    const onImported = vi.fn()

    vi.mocked(quizApi.importQuiz).mockResolvedValueOnce({
      testId: "t9",
      versionId: "v9",
      version: 1,
      revision: 1,
    })
    renderWithRouter(
      <ImportScreen
        onImported={onImported}
        initialText={JSON.stringify(doc)}
      />,
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Import as draft" }),
    )
    await waitFor(() => expect(onImported).toHaveBeenCalledWith("t9"))
    expect(quizApi.importQuiz).toHaveBeenCalledWith(doc)

    vi.mocked(quizApi.importQuiz).mockRejectedValueOnce(
      problem({
        type: "draft_exists",
        title: "This quiz already has a draft. Edit or delete it first.",
        status: 409,
      }),
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Import as draft" }),
    )
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This quiz already has a draft. Edit or delete it first.",
    )
  })

  it("a busy server (503) says to try again, and keeps the document", async () => {
    vi.mocked(quizApi.importQuiz).mockRejectedValueOnce(
      problem({
        type: "busy_try_again",
        title: "The server was busy with this resource. Try again.",
        status: 503,
      }),
    )
    renderWithRouter(
      <ImportScreen onImported={vi.fn()} initialText={JSON.stringify(doc)} />,
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Import as draft" }),
    )

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The server was busy with this resource. Try again.",
    )
    expect(screen.getByLabelText("Quiz document")).toHaveValue(
      JSON.stringify(doc),
    )
    expect(
      screen.getByRole("button", { name: "Import as draft" }),
    ).toBeEnabled()
  })

  it("lists each violation of a refused document as its own item, and clears them on the next try", async () => {
    vi.mocked(quizApi.importQuiz).mockRejectedValueOnce(
      problem({
        type: "validation_failed",
        title: "Refused",
        status: 422,
        violations: [
          { rule: "a", detail: "Question q1 has no correct choice." },
          { rule: "b", detail: "Section V has no questions." },
        ],
      }),
    )
    renderWithRouter(
      <ImportScreen onImported={vi.fn()} initialText={JSON.stringify(doc)} />,
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Import as draft" }),
    )

    const items = await screen.findAllByRole("listitem")

    expect(items.map((item) => item.textContent)).toEqual([
      "Question q1 has no correct choice.",
      "Section V has no questions.",
    ])

    vi.mocked(quizApi.importQuiz).mockResolvedValueOnce({
      testId: "t9",
      versionId: "v9",
      version: 1,
      revision: 1,
    })
    await userEvent.click(
      screen.getByRole("button", { name: "Import as draft" }),
    )
    await waitFor(() =>
      expect(screen.queryAllByRole("listitem")).toHaveLength(0),
    )
  })

  it("a retry clears the earlier refusal while it runs", async () => {
    let finish: (value: never) => void = () => undefined

    vi.mocked(quizApi.importQuiz)
      .mockReset()
      .mockRejectedValueOnce(
        problem({
          type: "draft_exists",
          title: "This quiz already has a draft. Edit or delete it first.",
          status: 409,
        }),
      )
    renderWithRouter(
      <ImportScreen onImported={vi.fn()} initialText={JSON.stringify(doc)} />,
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Import as draft" }),
    )
    expect(
      await screen.findByText(
        "This quiz already has a draft. Edit or delete it first.",
      ),
    ).toBeInTheDocument()

    vi.mocked(quizApi.importQuiz).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Import as draft" }),
    )
    expect(
      screen.queryByText(
        "This quiz already has a draft. Edit or delete it first.",
      ),
    ).toBeNull()
    finish({ testId: "t1" } as never)
  })

  it("refuses a file over 256 KB, and reads a smaller one into the box", async () => {
    renderWithRouter(<ImportScreen onImported={vi.fn()} />)

    const big = new File(["x"], "big.json", { type: "application/json" })

    Object.defineProperty(big, "size", { value: 262_145 })
    await userEvent.upload(screen.getByLabelText("Choose a JSON file"), big)
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The file is larger than 256 KB.",
    )
    expect(screen.getByLabelText("Quiz document")).toHaveValue("")

    const edge = new File(['{"a":1}'], "edge.json", {
      type: "application/json",
    })

    Object.defineProperty(edge, "size", { value: 262_144 })
    await userEvent.upload(screen.getByLabelText("Choose a JSON file"), edge)
    await waitFor(() =>
      expect(screen.getByLabelText("Quiz document")).toHaveValue('{"a":1}'),
    )
    expect(screen.queryByText("The file is larger than 256 KB.")).toBeNull()
  })
})

describe("export", () => {
  const shapes = {
    title: "Shapes",
    slug: "shapes",
    durationSeconds: 60,
    sections: [],
  }

  it("shows the document and what is not in it", async () => {
    vi.mocked(quizApi.exportQuiz).mockResolvedValue(shapes as never)
    render(<ExportScreen testId="t1" version={undefined} />)

    expect(await screen.findByText(/"title": "Shapes"/)).toBeInTheDocument()
    expect(
      screen.getByText(
        "Worked solutions of generated math questions are not included.",
      ),
    ).toBeInTheDocument()
    expect(quizApi.exportQuiz).toHaveBeenLastCalledWith("t1", undefined)
  })

  it("asks for the version it was given", async () => {
    vi.mocked(quizApi.exportQuiz).mockResolvedValue(shapes as never)
    render(<ExportScreen testId="t1" version={3} />)

    await screen.findByText(/"title": "Shapes"/)
    expect(quizApi.exportQuiz).toHaveBeenLastCalledWith("t1", 3)
  })

  it("copies the JSON, and says when it could not", async () => {
    vi.mocked(quizApi.exportQuiz).mockResolvedValue(shapes as never)
    const user = userEvent.setup()

    render(<ExportScreen testId="t1" version={undefined} />)
    await screen.findByText(/"title": "Shapes"/)
    const write = vi.spyOn(navigator.clipboard, "writeText")

    await user.click(screen.getByRole("button", { name: "Copy JSON" }))
    expect(write).toHaveBeenCalledWith(JSON.stringify(shapes, null, 2))

    write.mockRejectedValueOnce(new Error("denied"))
    await user.click(screen.getByRole("button", { name: "Copy JSON" }))
    const { toastStore } = await import("../lib/toast.js")

    await waitFor(() =>
      expect(toastStore.getSnapshot()?.message).toBe(
        "Could not copy. Use Download instead.",
      ),
    )
  })

  it("downloads a file named after the quiz from a Blob, with no token in a URL", async () => {
    vi.mocked(quizApi.exportQuiz).mockResolvedValue(shapes as never)
    const create = vi.fn(() => "blob:x")
    const revoke = vi.fn()
    let revokedAtClick = -1
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {
        revokedAtClick = revoke.mock.calls.length
      })

    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }),
    )
    render(<ExportScreen testId="t1" version={undefined} />)
    await screen.findByText(/"title": "Shapes"/)
    await userEvent.click(screen.getByRole("button", { name: "Download" }))

    const [[blob]] = create.mock.calls as unknown as [[Blob]]

    expect(await blob.text()).toBe(JSON.stringify(shapes, null, 2))
    expect(blob.type).toBe("application/json")
    expect(click).toHaveBeenCalledTimes(1)
    expect(click.mock.contexts[0]).toMatchObject({
      download: "shapes.json",
      href: "blob:x",
    })
    expect(revokedAtClick).toBe(0)
    await waitFor(() => expect(revoke).toHaveBeenCalledWith("blob:x"))
    click.mockRestore()
  })

  it.each([
    ["Fractions 1/2: ../Test", "fractions12test"],
    ["???", "quiz"],
    ["", "quiz"],
  ])("a slug of %j is saved as %s.json", async (slug, stem) => {
    vi.mocked(quizApi.exportQuiz).mockResolvedValue({
      ...shapes,
      slug,
    } as never)
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined)

    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: vi.fn(() => "blob:x"),
        revokeObjectURL: vi.fn(),
      }),
    )
    render(<ExportScreen testId="t1" version={undefined} />)
    await screen.findByText(/"title": "Shapes"/)
    await userEvent.click(screen.getByRole("button", { name: "Download" }))

    expect(click.mock.contexts[0]).toMatchObject({ download: `${stem}.json` })
    click.mockRestore()
  })

  it("the buttons wait until there is a document", () => {
    vi.mocked(quizApi.exportQuiz).mockReturnValue(new Promise<never>(noop))
    render(<ExportScreen testId="t1" version={undefined} />)

    expect(screen.getByRole("button", { name: "Copy JSON" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Download" })).toBeDisabled()
  })

  it("says so when the quiz could not be exported", async () => {
    vi.mocked(quizApi.exportQuiz).mockRejectedValue(
      problem({
        type: "test_not_found",
        title: "No such test exists.",
        status: 404,
      }),
    )
    render(<ExportScreen testId="t1" version={undefined} />)

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No such test exists.",
    )
    expect(screen.queryByRole("button", { name: "Copy JSON" })).toBeNull()
  })
})
