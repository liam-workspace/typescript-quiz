import { describe, expect, it } from "vitest"
import { ApiError } from "./api-client.js"
import { orNotFound, settle } from "./load.js"

const problem = (status: number) =>
  new ApiError({ type: "x", title: "x", status }, status)

describe("load helpers", () => {
  it("settles a failure into ok: false", async () => {
    await expect(settle(Promise.resolve(3))).resolves.toEqual({
      ok: true,
      value: 3,
    })
    await expect(settle(Promise.reject(new Error("no")))).resolves.toEqual({
      ok: false,
    })
  })

  it("turns only a 404 into null", async () => {
    await expect(orNotFound(Promise.reject(problem(404)))).resolves.toBeNull()
    await expect(
      orNotFound(Promise.reject(problem(500))),
    ).rejects.toBeInstanceOf(ApiError)
    await expect(
      orNotFound(Promise.reject(new TypeError("offline"))),
    ).rejects.toThrow("offline")
    await expect(orNotFound(Promise.resolve("here"))).resolves.toBe("here")
  })
})
