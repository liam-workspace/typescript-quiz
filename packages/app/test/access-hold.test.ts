import { describe, expect, it, vi } from "vitest"
import { createAccessHoldStore, holdReasonOf } from "../src/lib/access-hold.js"

const memory = () => {
  const data = new Map<string, string>()

  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  }
}

describe("holdReasonOf", () => {
  it.each([
    [403, { type: "student_disabled" }, "student_disabled"],
    [403, { type: "role_not_granted" }, "role_not_granted"],
  ])("holds on %s %j", (status, body, reason) => {
    expect(holdReasonOf(status, body)).toBe(reason)
  })

  it.each([
    [403, { type: "not_your_attempt" }],
    [403, { type: "admin_required" }],
    [403, {}],
    [403, null],
    [403, "student_disabled"],
    [401, { type: "student_disabled" }],
    [500, { type: "student_disabled" }],
  ])("does not hold on %s %j: another refusal stays final", (status, body) => {
    expect(holdReasonOf(status, body)).toBeNull()
  })
})

describe("the access hold store", () => {
  it("holds, notifies once per change, and releases", () => {
    const store = createAccessHoldStore(memory())
    const listener = vi.fn()

    store.subscribe(listener)
    store.hold("student_disabled")
    store.hold("student_disabled")
    expect(store.get()).toBe("student_disabled")
    store.release()
    expect(store.get()).toBeNull()
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it("survives a reload through storage, and ignores a garbage stored value", () => {
    const storage = memory()

    createAccessHoldStore(storage).hold("role_not_granted")
    expect(createAccessHoldStore(storage).get()).toBe("role_not_granted")
    storage.setItem("pp.access-hold", "something-else")
    expect(createAccessHoldStore(storage).get()).toBeNull()
  })

  it("works in memory when storage is missing or throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked")
      },
      setItem: () => {
        throw new Error("blocked")
      },
      removeItem: () => {
        throw new Error("blocked")
      },
    }

    for (const storage of [null, broken]) {
      const store = createAccessHoldStore(storage)

      store.hold("student_disabled")
      expect(store.get()).toBe("student_disabled")
      store.release()
      expect(store.get()).toBeNull()
    }
  })
})

describe("the access hold is keyed by sub", () => {
  it("is seen only by the learner it was raised for, also after a reload", () => {
    const storage = memory()
    let sub: string | null = "kid-a"
    const store = createAccessHoldStore(storage, () => sub)

    store.hold("student_disabled")
    expect(store.get()).toBe("student_disabled")
    sub = "kid-b"
    expect(store.get()).toBeNull()
    expect(createAccessHoldStore(storage, () => sub).get()).toBeNull()
    sub = "kid-a"
    expect(createAccessHoldStore(storage, () => sub).get()).toBe(
      "student_disabled",
    )
  })
})
