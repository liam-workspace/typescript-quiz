import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from "@nestjs/common"
import type { AuthPolicy } from "./auth-policy.js"
import { roleNotGrantedError } from "./problems.js"
import {
  applyTokenChecks,
  hasStudentRole,
  type AuthedRequest,
} from "./token-policy.js"
import { AUTH_POLICY } from "./tokens.js"

/**
 * Learner routes: the token must be for the learner app and hold `student`
 * under `rolesByApp[quiz-web]` on EVERY request, not only at `POST /session`.
 * Must run after `JwksGuard` (it needs `request.claims`).
 */
@Injectable()
export class StudentGuard implements CanActivate {
  constructor(@Inject(AUTH_POLICY) private readonly policy: AuthPolicy) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthedRequest>()
    const claims = applyTokenChecks(request, "student", this.policy)

    if (!hasStudentRole(claims, this.policy)) {
      throw roleNotGrantedError()
    }

    return true
  }
}
