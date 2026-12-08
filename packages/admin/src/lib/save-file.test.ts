import { afterEach, describe, expect, it, vi } from "vitest"
import { saveTextFile } from "./save-file.js"

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("saveTextFile", () => {
  it("clicks a link to a Blob and revokes the URL on a later turn, so the download is not cancelled", () => {
    vi.useFakeTimers()
    const revoke = vi.fn()
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined)

    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: vi.fn(() => "blob:y"),
        revokeObjectURL: revoke,
      }),
    )
    saveTextFile("a.json", "{}", "application/json")

    expect(click).toHaveBeenCalledTimes(1)
    expect(click.mock.contexts[0]).toMatchObject({
      download: "a.json",
      href: "blob:y",
    })
    expect(revoke).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(revoke).toHaveBeenCalledWith("blob:y")
  })
})
