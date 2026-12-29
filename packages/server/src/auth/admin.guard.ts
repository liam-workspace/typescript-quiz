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

/**
 * Admin routes: the token must be for an admin client (`quiz-admin-web` or
 * `quiz-admin-mcp`) and hold the quiz admin role (`isQuizAdmin`). Must run
 * after `AdminCredentialGuard`.
 *
 * A personal API token carries no claims to check. Only an admin web session
 * can create one (`AdminWebGuard`), and it acts as that owner until it expires
 * or is revoked.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(AUTH_POLICY) private readonly policy: AuthPolicy) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthedRequest>()

    if (request.apiToken) {
      return true
    }

    const claims = applyTokenChecks(request, "admin", this.policy)

    if (!isQuizAdmin(claims, this.policy)) {
      throw adminRequiredError()
    }

    return true
  }
}
