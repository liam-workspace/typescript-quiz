import { tokenStore } from "../lib/storage.js"

const encode = (value: object): string =>
  btoa(JSON.stringify(value))
    .replace(/\+/gu, "-")
    .replace(/\//gu, "_")
    .replace(/=+$/u, "")

export const idTokenFor = (sub: string): string =>
  `${encode({ alg: "none" })}.${encode({ sub, name: sub })}.sig`

export function seedSession(sub = "admin-1", refreshToken?: string): void {
  tokenStore.set("access_token", `access-${sub}`)
  tokenStore.set("id_token", idTokenFor(sub))
  tokenStore.set("sub", sub)

  if (refreshToken) {
    tokenStore.set("refresh_token", refreshToken)
  }
}

export function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") {
    return input
  }

  return input instanceof URL ? input.href : input.url
}
