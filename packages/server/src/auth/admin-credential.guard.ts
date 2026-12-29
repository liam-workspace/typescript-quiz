import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from "@nestjs/common"
import type { PgPool } from "@liam-workspace/node-postgres"
import type { JwksVerifier, JwtClaims } from "@liam-workspace/node-auth-server"
import type { Clock } from "@pp/common"
import { API_TOKEN_PREFIX, authenticateApiToken } from "@pp/db/admin"
import { CLOCK, REQUEST_POOL } from "../database/tokens.js"
import { JwksGuard } from "./jwks.guard.js"
import { invalidTokenError } from "./problems.js"
import { JWKS_VERIFIER } from "./tokens.js"

/** The `clientId` an API token request carries, so the audit log can tell. */
export const API_TOKEN_CLIENT_ID = "quiz-api-token"

interface CredentialRequest {
  headers: Record<string, string | undefined>
  claims?: JwtClaims
  /** Set only here, once a personal API token has been accepted. */
  apiToken?: { id: string }
}

/** The claims a request made with an API token runs under: its owner, nothing else. */
function ownerClaims(subject: string): JwtClaims {
  return {
    sub: subject,
    email: null,
    clientId: API_TOKEN_CLIENT_ID,
    isAdmin: false,
    isServiceAccount: false,
    rolesByApp: {},
  } as unknown as JwtClaims
}

/**
 * Authenticates `/api/admin/*`: a personal API token (`X-Api-Key`, or a bearer
 * with the token prefix), otherwise the JWT path of `JwksGuard`. `X-Api-Key`
 * only ever means an API token; the MCP gateway forwards with it, so no JWT
 * gets in through the gateway. Student routes do not use this guard.
 */
@Injectable()
export class AdminCredentialGuard implements CanActivate {
  private readonly jwks: JwksGuard

  constructor(
    @Inject(JWKS_VERIFIER) verifier: JwksVerifier,
    @Inject(REQUEST_POOL) private readonly pool: PgPool,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {
    this.jwks = new JwksGuard(verifier)
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<CredentialRequest>()
    const apiKey = request.headers["x-api-key"]
    const bearer = /^Bearer (.*)$/u.exec(
      request.headers.authorization ?? "",
    )?.[1]

    if (apiKey === undefined && !bearer?.startsWith(API_TOKEN_PREFIX)) {
      return this.jwks.canActivate(context)
    }

    if (
      apiKey !== undefined &&
      request.headers.authorization !== undefined &&
      bearer !== apiKey
    ) {
      throw invalidTokenError()
    }

    // A fault reading the token refuses the request (500); it never admits.
    const found = await authenticateApiToken(
      this.pool,
      apiKey ?? bearer ?? "",
      this.clock.now(),
    )

    if (!found) {
      throw invalidTokenError()
    }

    request.apiToken = { id: found.id }
    request.claims = ownerClaims(found.ownerSub)

    return true
  }
}
