import type { JwksVerifier, JwtClaims } from "@liam-workspace/node-auth-server"
import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from "@nestjs/common"
import { invalidTokenError, serviceTokenRefusedError } from "./problems.js"
import { JWKS_VERIFIER } from "./tokens.js"

@Injectable()
export class JwksGuard implements CanActivate {
  constructor(@Inject(JWKS_VERIFIER) private readonly verifier: JwksVerifier) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>
      claims?: JwtClaims
    }>()

    let claims: JwtClaims | undefined = undefined

    try {
      claims = await this.verifier.verify(req.headers.authorization)
    } catch {
      throw invalidTokenError()
    }

    if (!claims.sub) {
      throw invalidTokenError()
    }

    // The quiz never mints or accepts service-account tokens, in either
    // TOKEN_CHECKS mode: they carry no `exp`, so a leaked one never expires.
    if (claims.isServiceAccount) {
      throw serviceTokenRefusedError()
    }

    req.claims = claims

    return true
  }
}
