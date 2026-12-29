import { describe, expect, it } from "vitest"
import { shouldServeSpaShell } from "../src/spa/spa-fallback.filter.js"
import { spaStaticHeaders } from "../src/spa/static-headers.js"

function headersFor(file: string): Record<string, string> {
  const set: Record<string, string> = {}

  spaStaticHeaders(
    {
      setHeader: (n, v) => {
        set[n] = v
      },
    },
    `/app/public/${file}`,
    "/app/public",
  )

  return set
}

describe("spaStaticHeaders", () => {
  it.each([
    "sw.js",
    "manifest.webmanifest",
    "index.html",
    "workbox-3d4e5f.js",
    "push-sw.js",
  ])(
    "serves %s with no-cache so an update is seen on the next load",
    (file) => {
      expect(headersFor(file)["Cache-Control"]).toBe("no-cache")
    },
  )

  it("lets the worker control the whole origin", () => {
    expect(headersFor("sw.js")["Service-Worker-Allowed"]).toBe("/")
  })

  it("does not widen the worker scope for the imported push handlers", () => {
    expect(headersFor("push-sw.js")["Service-Worker-Allowed"]).toBeUndefined()
  })

  it("serves hashed build assets as immutable", () => {
    expect(headersFor("assets/index-9f8e7d.js")["Cache-Control"]).toBe(
      "public, max-age=31536000, immutable",
    )
  })

  it("leaves other files (icons) on the default policy", () => {
    expect(headersFor("pwa-192x192.png")["Cache-Control"]).toBeUndefined()
  })
})

describe("OAuth discovery paths", () => {
  // The MCP gateway has no OAuth. A client probing for it must get a real 404:
  // a 200 HTML shell reads as a broken authorization server.
  it.each([
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/mcp",
    "/.well-known/oauth-authorization-server",
    "/.well-known/oauth-authorization-server/mcp",
    "/.well-known/openid-configuration",
    "/.well-known/openid-configuration/mcp",
    "/register",
    "/register/",
    "/Register",
  ])("never answers %s with the SPA shell", (path) => {
    expect(shouldServeSpaShell("GET", path)).toBe(false)
  })

  it("still serves pages whose names merely start the same way", () => {
    expect(shouldServeSpaShell("GET", "/registered")).toBe(true)
    expect(shouldServeSpaShell("GET", "/tokens")).toBe(true)
  })
})

describe("shouldServeSpaShell", () => {
  it("serves the shell for a client route", () => {
    expect(shouldServeSpaShell("GET", "/profile")).toBe(true)
  })

  it.each([
    "/api/x",
    "/media/x",
    "/sw.js",
    "/manifest.webmanifest",
    "/workbox-abc123.js",
    "/push-sw.js",
  ])(
    "does not answer %s with index.html (a worker or manifest request must 404, not parse as HTML)",
    (path) => {
      expect(shouldServeSpaShell("GET", path)).toBe(false)
    },
  )

  it("never serves the shell for a non-GET", () => {
    expect(shouldServeSpaShell("POST", "/profile")).toBe(false)
  })
})
