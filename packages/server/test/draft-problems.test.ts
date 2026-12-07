import { MediaAssetVanishedError } from "@pp/db/admin"
import { describe, expect, it } from "vitest"
import { toProblem } from "../src/admin/draft-problems.js"

const status = (error: unknown) => toProblem(error)?.getStatus()

describe("toProblem for waits that ran out", () => {
  it("maps a statement timeout (57014) and a lock wait timeout (55P03) to 503, never an unmapped error", () => {
    expect(status(Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" }))).toBe(503)
    expect(status(Object.assign(new Error("canceling statement due to lock timeout"), { code: "55P03" }))).toBe(503)
  })

  it("maps pg's pool-acquire timeout, which has no SQLSTATE, to 503", () => {
    expect(status(new Error("timeout exceeded when trying to connect"))).toBe(503)
    expect(toProblem(new Error("some other failure"))).toBeNull()
  })

  it("maps a media asset that vanished mid-record to a retryable 503", () => {
    expect(status(new MediaAssetVanishedError("a.mp3"))).toBe(503)
  })

  it("leaves other database errors alone", () => {
    expect(toProblem(Object.assign(new Error("boom"), { code: "23505" }))).toBeNull()
  })
})
