import type { JwtClaims } from "@liam-workspace/node-auth-server"
import { Logger } from "@nestjs/common"
import type { AuthPolicy } from "./auth-policy.js"
import { invalidTokenError, wrongClientError } from "./problems.js"

export type RouteKind = "student" | "admin"

export type TokenRefusal = "issuer" | "expiry" | "audience" | "client"

export interface TokenFacts {
  readonly iss: string | null
  readonly aud: readonly string[]
  readonly exp: number | null
}

export interface AuthedRequest {
  headers: Record<string, string | undefined>
  claims?: JwtClaims
  /** Set only by `AdminCredentialGuard`. */
  apiToken?: { id: string }
}

const logger = new Logger("TokenChecks")
const NO_FACTS: TokenFacts = { iss: null, aud: [], exp: null }

function audiencesOf(value: unknown): string[] {
  if (typeof value === "string") {
    return [value]
  }

  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : []
}

/**
 * `@liam-workspace/node-auth-server` verifies the signature and an expired
 * `exp`, but its `JwtClaims` carries no `iss`, `aud` or `exp`. They are read
 * here from the payload segment of a token the verifier has ALREADY accepted,
 * so nothing in it is trusted before the signature is. Never throws: a header
 * that is not a bearer token, or a payload that is not a JSON object, reads
 * as "no facts", which every check below then refuses.
 */
export function readTokenFacts(authorization: string | undefined): TokenFacts {
  if (!authorization?.startsWith("Bearer ")) {
    return NO_FACTS
  }

  const [, segment] = authorization.slice(7).split(".")

  if (!segment) {
    return NO_FACTS
  }

  try {
    const payload: unknown = JSON.parse(
      Buffer.from(segment, "base64url").toString("utf8"),
    )

    if (typeof payload !== "object" || payload === null) {
      return NO_FACTS
    }

    const { iss, aud, exp } = payload as Record<string, unknown>

    return {
      iss: typeof iss === "string" ? iss : null,
      aud: audiencesOf(aud),
      exp: typeof exp === "number" && Number.isFinite(exp) ? exp : null,
    }
  } catch {
    return NO_FACTS
  }
}

export function tokenRefusals(input: {
  facts: TokenFacts
  clientId: string | null
  kind: RouteKind
  policy: AuthPolicy
  nowSeconds: number
}): TokenRefusal[] {
  const { facts, clientId, kind, policy, nowSeconds } = input
  const refusals: TokenRefusal[] = []
  const allowedClients =
    kind === "student" ? policy.studentClientIds : policy.adminClientIds

  if (facts.iss !== policy.issuer) {
    refusals.push("issuer")
  }

  if (facts.exp === null || facts.exp <= nowSeconds) {
    refusals.push("expiry")
  }

  if (!facts.aud.some((audience) => policy.audiences.includes(audience))) {
    refusals.push("audience")
  }

  if (clientId === null || !allowedClients.includes(clientId)) {
    refusals.push("client")
  }

  return refusals
}

/**
 * The roles a token holds under one app. Fails closed on any shape but an
 * array: a string would substring-match ("student-x" contains "student") and
 * a number or object would throw. Non-string members are dropped.
 */
export function rolesFor(claims: JwtClaims, appId: string): readonly string[] {
  // Typed string[] upstream, but a signed token may carry anything at runtime.
  const rolesByApp = claims.rolesByApp as unknown as
    | Partial<Record<string, unknown>>
    | null
    | undefined
  const value = rolesByApp?.[appId]

  return Array.isArray(value)
    ? value.filter((role): role is string => typeof role === "string")
    : []
}

/**
 * The one definition of "is a quiz admin": the `admin` role under
 * `rolesByApp[quiz-web]`, or the global admin role. Used by `AdminGuard` and
 * `GET /api/me`, so the two can never disagree.
 */
export function isQuizAdmin(
  claims: JwtClaims,
  policy: Pick<AuthPolicy, "accessAppId" | "adminRole">,
): boolean {
  return (
    // oxlint-disable-next-line typescript/no-unnecessary-boolean-literal-compare -- fail closed: claim is untrusted input
    claims.isAdmin === true ||
    rolesFor(claims, policy.accessAppId).includes(policy.adminRole)
  )
}

export function hasStudentRole(
  claims: JwtClaims,
  policy: Pick<AuthPolicy, "accessAppId" | "studentRole">,
): boolean {
  return rolesFor(claims, policy.accessAppId).includes(policy.studentRole)
}

/**
 * Applies the four claim checks to a request `JwksGuard` has already
 * authenticated. `enforce` throws (401 when the token itself is unfit, 403
 * `wrong_client` when only its client is); `report` logs the client id and
 * audience that WOULD have been refused and admits. The token is never logged.
 */
export function applyTokenChecks(
  request: AuthedRequest,
  kind: RouteKind,
  policy: AuthPolicy,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): JwtClaims {
  const { claims } = request

  if (!claims) {
    // JwksGuard must run first. Without claims there is nothing to check, so refuse.
    throw invalidTokenError()
  }

  const facts = readTokenFacts(request.headers.authorization)
  const refusals = tokenRefusals({
    facts,
    clientId: claims.clientId,
    kind,
    policy,
    nowSeconds,
  })

  if (refusals.length === 0) {
    return claims
  }

  if (policy.tokenChecks === "report") {
    logger.warn(
      `would refuse a ${kind} request (${refusals.join(",")}): client_id=${claims.clientId ?? "none"} aud=${facts.aud.join("|") || "none"} iss=${facts.iss ?? "none"}`,
    )

    return claims
  }

  if (refusals.some((refusal) => refusal !== "client")) {
    throw invalidTokenError()
  }

  throw wrongClientError()
}
