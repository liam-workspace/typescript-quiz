import { describe, expect, it } from "vitest"
import { NAV_ITEMS, topBarFor } from "./nav.js"

describe("the admin navigation", () => {
  it("has Questions and Media in the More sheet, not on the phone tab bar", () => {
    const questions = NAV_ITEMS.find((item) => item.to === "/questions")
    const media = NAV_ITEMS.find((item) => item.to === "/media")

    expect(questions).toMatchObject({
      label: "Questions",
      icon: "list",
      phone: false,
    })
    expect(media).toMatchObject({ label: "Media", icon: "image", phone: false })
  })

  it("titles the top bar for both and gives the question view a way back", () => {
    expect(topBarFor("/questions")).toEqual({ title: "Questions", back: null })
    expect(topBarFor("/questions/v1/q1")).toEqual({
      title: "Questions",
      back: "/questions",
    })
    expect(topBarFor("/media")).toEqual({ title: "Media", back: null })
  })
})

describe("the API tokens screen", () => {
  it("is in the More sheet and titles the top bar", () => {
    expect(NAV_ITEMS.find((item) => item.to === "/tokens")).toMatchObject({
      label: "API tokens",
      icon: "lock",
      phone: false,
    })
    expect(topBarFor("/tokens")).toEqual({ title: "API tokens", back: null })
  })
})
