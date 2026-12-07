import { describe, expect, it, vi } from "vitest"
import { loadCallback } from "./callback.js"

describe("loadCallback", () => {
  it("lets held work go after a successful sign-in, and not after a failed one", async () => {
    const afterSignIn = vi.fn()
    const deps = {
      completeSignIn: vi.fn().mockResolvedValue({}),
      readAndClearPostSignInRedirect: () => "/history",
      afterSignIn,
    }

    expect(await loadCallback("code-1", deps)).toBe("/history")
    expect(afterSignIn).toHaveBeenCalledOnce()

    afterSignIn.mockClear()
    await expect(
      loadCallback("code-2", {
        ...deps,
        completeSignIn: vi.fn().mockRejectedValue(new Error("403")),
      }),
    ).rejects.toThrow("403")
    expect(afterSignIn).not.toHaveBeenCalled()
  })
})
