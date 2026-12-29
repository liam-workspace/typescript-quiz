import type { IncomingHttpHeaders } from "node:http"
import type { RequestHandler, Response } from "express"
import type { GatewayConfig } from "../config.js"

export type TokenResult = { token: string } | { error: "missing" | "conflict" }

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"])

export function rpcErrorBody(code: number, message: string) {
  return { jsonrpc: "2.0" as const, id: null, error: { code, message } }
}

/** The 401 that tells an MCP client its token is missing or bad. */
export function sendChallenge(res: Response): void {
  res
    .status(401)
    .setHeader("WWW-Authenticate", 'Bearer realm="quiz-mcp"')
    .json(rpcErrorBody(-32001, "Authentication required"))
}

function headerString(
  value: string | string[] | undefined,
): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

/** `Authorization: Bearer <token>` and/or `X-Api-Key`. Both present must agree. */
export function extractToken(headers: IncomingHttpHeaders): TokenResult {
  const auth = headerString(headers.authorization)
  const bearer =
    auth === undefined
      ? undefined
      : /^bearer\s+(.*)$/iu.exec(auth.trim())?.[1]?.trim()
  const fromBearer = bearer === "" ? undefined : bearer
  const key = headerString(headers["x-api-key"])?.trim()
  const fromKey = key === "" ? undefined : key

  if (fromBearer !== undefined && fromKey !== undefined) {
    return fromBearer === fromKey
      ? { token: fromBearer }
      : { error: "conflict" }
  }

  const token = fromBearer ?? fromKey

  return token === undefined ? { error: "missing" } : { token }
}

function hostnameOf(host: string): string {
  if (host.startsWith("[")) {
    const end = host.indexOf("]")

    return end === -1 ? host : host.slice(0, end + 1)
  }

  const colon = host.indexOf(":")

  return colon === -1 ? host : host.slice(0, colon)
}

/**
 * DNS-rebinding guard. Host must be the public origin's host (loopback hosts
 * too when the public origin is loopback); an Origin header, when present,
 * must be in `allowedOrigins`. `X-Forwarded-*` headers are never consulted.
 */
export function hostOriginGuard(config: GatewayConfig): RequestHandler {
  const publicUrl = new URL(config.publicOrigin)
  const expectedHost = publicUrl.host.toLowerCase()
  const allowLoopback = LOOPBACK_HOSTNAMES.has(publicUrl.hostname)
  const allowedOrigins = new Set(config.allowedOrigins)

  return (req, res, next) => {
    const host = headerString(req.headers.host)?.toLowerCase()
    const hostOk =
      host !== undefined &&
      (host === expectedHost ||
        (allowLoopback && LOOPBACK_HOSTNAMES.has(hostnameOf(host))))

    if (!hostOk) {
      res.status(400).json(rpcErrorBody(-32600, "Invalid Host header"))

      return
    }

    const origin = headerString(req.headers.origin)

    if (origin !== undefined && !allowedOrigins.has(origin)) {
      res.status(403).json(rpcErrorBody(-32600, "Origin not allowed"))

      return
    }

    next()
  }
}
