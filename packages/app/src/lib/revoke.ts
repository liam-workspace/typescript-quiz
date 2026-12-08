const REVOKE_TIMEOUT_MS = 5000

export interface RevokeOptions {
  readonly issuer: string
  readonly clientId: string
  readonly token: string
  readonly fetchFn: typeof fetch
  readonly timeoutMs?: number
}

async function revocationEndpoint(
  issuer: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<string | null> {
  const base = issuer.replace(/\/+$/u, "")
  const response = await fetchFn(`${base}/.well-known/openid-configuration`, {
    signal,
    redirect: "error",
    keepalive: true,
  })

  if (!response.ok) {
    return null
  }

  const discovery = (await response.json()) as { revocation_endpoint?: unknown }
  const endpoint = discovery.revocation_endpoint

  // The token is only ever sent to the issuer's own origin.
  if (
    typeof endpoint !== "string" ||
    new URL(endpoint).origin !== new URL(base).origin
  ) {
    return null
  }

  return endpoint
}

/**
 * Best effort: the local sign-out has already happened, so every failure,
 * including a timeout, is swallowed. The token is never logged.
 */
export async function revokeRefreshToken(
  options: RevokeOptions,
): Promise<void> {
  const controller = new AbortController()
  const timer = globalThis.setTimeout(() => {
    controller.abort()
  }, options.timeoutMs ?? REVOKE_TIMEOUT_MS)

  try {
    const endpoint = await revocationEndpoint(
      options.issuer,
      options.fetchFn,
      controller.signal,
    )

    if (!endpoint) {
      return
    }

    await options.fetchFn(endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        token: options.token,
        token_type_hint: "refresh_token",
        client_id: options.clientId,
      }),
      keepalive: true,
      redirect: "error",
      signal: controller.signal,
    })
  } catch {
    // Offline, aborted or refused: the session is already gone locally.
  } finally {
    globalThis.clearTimeout(timer)
  }
}
