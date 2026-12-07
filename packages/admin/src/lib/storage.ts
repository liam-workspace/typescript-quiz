// Uses localStorage, not sessionStorage: a discarded background tab must not sign
// an admin out mid-task. Tokens are short-lived and re-verified server side.
const PREFIX = "pp.admin.auth."
const KNOWN_KEYS = [
  "pkce_verifier",
  "refresh_token",
  "access_token",
  "id_token",
  "sub",
]
const REDIRECT_KEY = "pp.admin.post-sign-in-redirect"

export const isSessionKey = (key: string): boolean => key.startsWith(PREFIX)

export const tokenStore = {
  get(key: string): string | null {
    try {
      return globalThis.localStorage.getItem(`${PREFIX}${key}`)
    } catch {
      // Storage unavailable (private mode): treat as "not saved".
      return null
    }
  },
  set(key: string, value: string): void {
    try {
      globalThis.localStorage.setItem(`${PREFIX}${key}`, value)
    } catch {
      // The session then does not survive a reload.
    }
  },
  remove(key: string): void {
    try {
      globalThis.localStorage.removeItem(`${PREFIX}${key}`)
    } catch {
      // See get().
    }
  },
  clear(): void {
    for (const key of KNOWN_KEYS) {
      this.remove(key)
    }
  },
}

export function savePostSignInRedirect(path: string): void {
  try {
    globalThis.sessionStorage.setItem(REDIRECT_KEY, path)
  } catch {
    // The admin then lands on the overview instead of where they were.
  }
}

// Only a same-origin relative path is returned: `//host/x` is refused.
export function readAndClearPostSignInRedirect(): string | null {
  try {
    const value = globalThis.sessionStorage.getItem(REDIRECT_KEY)

    if (value === null) {
      return null
    }

    globalThis.sessionStorage.removeItem(REDIRECT_KEY)

    return value.startsWith("/") && !value.startsWith("//") ? value : null
  } catch {
    return null
  }
}
