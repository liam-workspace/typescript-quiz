import { tokenStore } from "../lib/tokenStore.js"

const b64url = (value: object): string =>
  btoa(JSON.stringify(value))
    .replace(/\+/gu, "-")
    .replace(/\//gu, "_")
    .replace(/[=]+$/u, "")

/** Test-only: an unsigned JWT-shaped token whose payload names `sub`. */
export function tokenFor(sub: string): string {
  return `h.${b64url({ sub })}.s`
}

/**
 * Test-only: stores a complete session the way a real sign-in would have
 * (access, id and refresh token plus the account's sub).
 */
export function seedSession(
  sub: string,
  tokens: { access?: string; refresh?: string } = {},
): void {
  tokenStore.set("access_token", tokens.access ?? tokenFor(sub))
  tokenStore.set("id_token", tokenFor(sub))
  tokenStore.set("refresh_token", tokens.refresh ?? `refresh-of-${sub}`)
  tokenStore.set("sub", sub)
}
