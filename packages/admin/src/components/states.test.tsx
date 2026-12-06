import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { Chip } from "./Chip.js"
import { EmptyState } from "./EmptyState.js"
import { ErrorState } from "./ErrorState.js"
import { LoadMore } from "./LoadMore.js"
import { LoadingList } from "./LoadingList.js"
import { PageHead } from "./PageHead.js"
import { SearchField } from "./SearchField.js"
import { SegmentedFilter } from "./SegmentedFilter.js"

describe("PageHead", () => {
  it("has a focusable title and an optional actions slot", () => {
    const view = render(
      <PageHead
        title="Quizzes"
        sub="Published versions never change."
        actions={<button type="button">New quiz</button>}
      />,
    )
    const title = screen.getByRole("heading", { level: 1, name: "Quizzes" })

    expect(title).toHaveAttribute("tabindex", "-1")
    expect(title).toHaveAttribute("data-title")
    expect(screen.getByRole("button", { name: "New quiz" })).toBeInTheDocument()
    view.rerender(<PageHead title="Quizzes" />)
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
    expect(document.querySelector(".actions")).toBeNull()
  })
})

describe("EmptyState and LoadingList", () => {
  it("says what is missing and offers an action", () => {
    render(
      <EmptyState
        icon="book"
        title="No quizzes yet"
        text="Create one."
        action={<a href="/x">Open</a>}
      />,
    )

    expect(screen.getByText("No quizzes yet")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Open" })).toBeInTheDocument()
  })

  it("announces loading as a busy status", () => {
    render(<LoadingList noun="quizzes" />)

    expect(
      screen.getByRole("status", { name: "Loading quizzes" }),
    ).toHaveAttribute("aria-busy", "true")
  })
})

describe("ErrorState", () => {
  it("is an alert with a retry", async () => {
    const onRetry = vi.fn()

    render(<ErrorState noun="quizzes" offline={false} onRetry={onRetry} />)
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not load quizzes",
    )
    expect(screen.queryByText(/offline/u)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it("says so when the admin is offline", () => {
    render(<ErrorState noun="results" offline onRetry={vi.fn()} />)

    expect(
      screen.getByText("You're offline. Reconnect, then try again."),
    ).toBeInTheDocument()
  })
})

describe("LoadMore", () => {
  it("renders nothing when there is nothing more and no failure", () => {
    const view = render(
      <LoadMore
        noun="quizzes"
        hasMore={false}
        loading={false}
        failed={false}
        onLoadMore={vi.fn()}
      />,
    )

    expect(view.container).toBeEmptyDOMElement()
  })

  it("loads more, shows busy, and announces a failure while keeping the button", async () => {
    const onLoadMore = vi.fn()
    const view = render(
      <LoadMore
        noun="quizzes"
        hasMore
        loading={false}
        failed={false}
        onLoadMore={onLoadMore}
      />,
    )

    await userEvent.click(
      screen.getByRole("button", { name: "Load more quizzes" }),
    )
    expect(onLoadMore).toHaveBeenCalledTimes(1)

    view.rerender(
      <LoadMore
        noun="quizzes"
        hasMore
        loading
        failed={false}
        onLoadMore={onLoadMore}
      />,
    )
    expect(
      screen.getByRole("button", { name: "Loading more quizzes…" }),
    ).toBeDisabled()

    view.rerender(
      <LoadMore
        noun="quizzes"
        hasMore
        loading={false}
        failed
        onLoadMore={onLoadMore}
      />,
    )
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not load more quizzes. Try again.",
    )
    expect(
      screen.getByRole("button", { name: "Load more quizzes" }),
    ).toBeEnabled()
  })
})

describe("SearchField and SegmentedFilter", () => {
  it("searches on Enter with the trimmed text, and shows the search in force", async () => {
    const onSearch = vi.fn()

    render(
      <SearchField
        id="q"
        label="Search quizzes"
        value="frac"
        onSearch={onSearch}
      />,
    )
    const box = screen.getByRole("searchbox", { name: "Search quizzes" })

    expect(box).toHaveValue("frac")
    await userEvent.clear(box)
    await userEvent.type(box, "  area {Enter}")
    expect(onSearch).toHaveBeenCalledWith("area")
  })

  it("marks the chosen option and reports a change", async () => {
    const onChange = vi.fn()

    render(
      <SegmentedFilter
        label="Filter"
        value="all"
        onChange={onChange}
        options={[
          { value: "all", label: "All" },
          { value: "draft", label: "Drafts" },
        ]}
      />,
    )

    expect(screen.getByRole("button", { name: "All" })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    expect(screen.getByRole("button", { name: "Drafts" })).toHaveAttribute(
      "aria-pressed",
      "false",
    )
    await userEvent.click(screen.getByRole("button", { name: "Drafts" }))
    expect(onChange).toHaveBeenCalledWith("draft")
  })
})

describe("Chip", () => {
  it("adds the tone class", () => {
    render(<Chip tone="good">Published</Chip>)

    expect(screen.getByText("Published")).toHaveClass("chip", "good")
  })
})
