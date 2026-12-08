import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from "@nestjs/common"
import type { PgQueryable } from "@liam-workspace/node-postgres"
import { isStudentDisabled } from "@pp/db"
import { REQUEST_POOL } from "../database/tokens.js"
import type { AuthPolicy } from "./auth-policy.js"
import { roleNotGrantedError, studentDisabledError } from "./problems.js"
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
  constructor(
    @Inject(AUTH_POLICY) private readonly policy: AuthPolicy,
    @Inject(REQUEST_POOL) private readonly pool: PgQueryable,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthedRequest>()
    const claims = applyTokenChecks(request, "student", this.policy)

    if (!hasStudentRole(claims, this.policy)) {
      throw roleNotGrantedError()
    }

    // Read per request (one indexed lookup) so "pause access" bites on the
    // very next call, not when the token expires. An unknown learner (first
    // sign-in) is not paused. A fault reading it refuses the request (500);
    // it never admits.
    if (claims.sub && (await isStudentDisabled(this.pool, claims.sub))) {
      throw studentDisabledError()
    }

    return true
  }
}
