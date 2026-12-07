import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  emptyQuestionForm,
  formFromQuestion,
  type QuestionForm,
} from "../lib/question-form.js"
import { questionOf } from "../test/fixtures.js"
import { LockedQuestion } from "./LockedQuestion.js"
import { QuestionFormView } from "./QuestionFormView.js"

afterEach(cleanup)

const baseProps = () => ({
  onChange: vi.fn(),
  onSave: vi.fn(),
  onRemove: vi.fn(),
  onPreview: vi.fn(),
  busy: false,
  problems: [],
  isNew: false,
})

describe("QuestionFormView", () => {
  it("shows the prompt, the formula hint, the figure editor, points, tags and the choices", () => {
    render(
      <QuestionFormView
        {...baseProps()}
        value={{
          ...formFromQuestion(questionOf()),
          prompt: "Area of $8 \\times 5$ ?",
        }}
      />,
    )

    expect(screen.getByLabelText("Question")).toHaveValue(
      "Area of $8 \\times 5$ ?",
    )
    expect(screen.getByText(/Shows as/)).toBeInTheDocument()
    expect(screen.getByLabelText("Shape")).toHaveValue("rect")
    expect(screen.getByLabelText("Points")).toHaveValue("1")
    expect(screen.getByLabelText("Tags")).toHaveValue("area")
    expect(screen.getByLabelText("Choice 1 text")).toHaveValue("40 cm²")
    expect(
      screen.getByRole("radio", { name: "Choice 1 is correct" }),
    ).toBeChecked()
  })

  it("marking a correct answer in a single-choice question unmarks the others; multi-choice allows several", async () => {
    const onChange = vi.fn()
    const value = formFromQuestion(questionOf())

    const { rerender } = render(
      <QuestionFormView {...baseProps()} onChange={onChange} value={value} />,
    )

    await userEvent.click(
      screen.getByRole("radio", { name: "Choice 2 is correct" }),
    )
    expect(onChange).toHaveBeenLastCalledWith({
      ...value,
      choices: [
        { ...value.choices[0], isCorrect: false },
        { ...value.choices[1], isCorrect: true },
      ],
    })

    rerender(
      <QuestionFormView
        {...baseProps()}
        onChange={onChange}
        value={{ ...value, type: "multi_choice" }}
      />,
    )
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Choice 2 is correct" }),
    )
    expect(onChange).toHaveBeenLastCalledWith({
      ...value,
      type: "multi_choice",
      choices: [value.choices[0], { ...value.choices[1], isCorrect: true }],
    })
  })

  it("adds, moves and removes choices", async () => {
    const onChange = vi.fn<(next: QuestionForm) => void>()
    const value = formFromQuestion(questionOf())
    const choices = () => onChange.mock.lastCall![0].choices

    render(
      <QuestionFormView {...baseProps()} onChange={onChange} value={value} />,
    )

    await userEvent.click(screen.getByRole("button", { name: "Add choice" }))
    expect(choices()).toHaveLength(3)
    await userEvent.click(
      screen.getByRole("button", { name: "Move choice 1 down" }),
    )
    expect(choices().map((c) => c.text)).toEqual(["13 cm²", "40 cm²"])
    await userEvent.click(
      screen.getByRole("button", { name: "Remove choice 2" }),
    )
    expect(choices()).toHaveLength(1)
    expect(
      screen.getByRole("button", { name: "Move choice 1 up" }),
    ).toBeDisabled()
  })

  it("says why a figure and an answer disagree in the alert, and offers Preview", async () => {
    const props = baseProps()

    render(
      <QuestionFormView
        {...props}
        value={formFromQuestion(questionOf())}
        problems={[
          {
            field: "figure",
            message:
              "The marked answer does not match the figure. It should be 40 cm².",
          },
        ]}
      />,
    )

    expect(
      within(screen.getByRole("alert", { name: "" })).getByText(
        /It should be 40 cm²/,
      ),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Preview" }))
    expect(props.onPreview).toHaveBeenCalled()
  })

  it("lists the other problems in the problems region", () => {
    render(
      <QuestionFormView
        {...baseProps()}
        value={formFromQuestion(questionOf())}
        problems={[
          { field: "points", message: "Points must be 1 or more." },
          { field: "server", message: "Refused." },
        ]}
      />,
    )

    expect(
      within(screen.getByRole("alert", { name: "Problems" })).getByText(
        /Points must be 1 or more\. Refused\./,
      ),
    ).toBeInTheDocument()
  })

  it("a new question has no Remove button and starts empty", () => {
    render(
      <QuestionFormView {...baseProps()} isNew value={emptyQuestionForm()} />,
    )

    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull()
    expect(screen.getByLabelText("Question")).toHaveValue("")
  })
})

describe("LockedQuestion", () => {
  it("explains the lock, shows the question and its worked solution, and offers only Remove", async () => {
    const onRemove = vi.fn()
    const q = questionOf({
      locked: true,
      solutionBlocks: [
        { kind: "text", value: "Add the tops: " },
        { kind: "math", tex: "1+2=3", display: false },
      ],
    })

    render(<LockedQuestion question={q} onRemove={onRemove} />)

    expect(
      screen.getByText(
        /This generated question has a checked answer and worked solution, so its text is locked/,
      ),
    ).toBeInTheDocument()
    expect(screen.getByText("Worked solution")).toBeInTheDocument()
    expect(document.querySelector(".solution .katex")).not.toBeNull()
    expect(screen.queryByRole("textbox")).toBeNull()
    await userEvent.click(
      screen.getByRole("button", { name: "Remove question" }),
    )
    expect(onRemove).toHaveBeenCalled()
  })
})
