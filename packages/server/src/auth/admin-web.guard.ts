import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from "@nestjs/common"
import type { AuthPolicy } from "./auth-policy.js"
import { adminRequiredError } from "./problems.js"
import {
  applyTokenChecks,
  isQuizAdmin,
  type AuthedRequest,
} from "./token-policy.js"
import { AUTH_POLICY } from "./tokens.js"

const ADMIN_WEB_CLIENT_ID = "quiz-admin-web"

/**
 * Managing API tokens mints a long-lived credential, so it takes a signed-in
 * admin web session and nothing else: only `quiz-admin-web`, and the claim
 * checks are enforced even while `TOKEN_CHECKS=report`. Runs after
 * `JwksGuard`, which refuses API tokens.
 */
@Injectable()
export class AdminWebGuard implements CanActivate {
  constructor(@Inject(AUTH_POLICY) private readonly policy: AuthPolicy) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthedRequest>()
    const claims = applyTokenChecks(request, "admin", {
      ...this.policy,
      tokenChecks: "enforce",
      adminClientIds: [ADMIN_WEB_CLIENT_ID],
    })

    if (!isQuizAdmin(claims, this.policy)) {
      throw adminRequiredError()
    }

    return true
  }
}
