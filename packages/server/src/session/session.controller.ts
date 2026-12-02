import type { JwtClaims } from "@liam-workspace/node-auth-server"
import {
  Controller,
  Get,
  HttpStatus,
  Inject,
  Post,
  Res,
  UseFilters,
  UseGuards,
} from "@nestjs/common"
import type { AuthPolicy } from "../auth/auth-policy.js"
import { CurrentStudent } from "../auth/current-student.decorator.js"
import { JwksGuard } from "../auth/jwks.guard.js"
import { StudentGuard } from "../auth/student.guard.js"
import { isQuizAdmin } from "../auth/token-policy.js"
import { AUTH_POLICY } from "../auth/tokens.js"
import { ProblemException } from "../attempts/problem.exception.js"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import {
  SessionService,
  toStudentView,
  type StudentView,
} from "./session.service.js"

/**
 * Structural rather than express's Response: @types/express is not a
 * dependency of this package, and `status` is all this controller needs.
 */
interface StatusSettable {
  status(code: number): unknown
}

@Controller()
@UseGuards(JwksGuard, StudentGuard)
@UseFilters(ProblemExceptionFilter)
export class SessionController {
  constructor(
    private readonly sessions: SessionService,
    @Inject(AUTH_POLICY) private readonly policy: AuthPolicy,
  ) {}

  /**
   * 201 when this call provisioned the row, 200 when it already existed --
   * the contract distinguishes them so a callback can detect a first
   * sign-in. Both bodies are SessionResult.
   */
  @Post("session")
  async createSession(
    @CurrentStudent() claims: JwtClaims,
    @Res({ passthrough: true }) res: StatusSettable,
  ): Promise<StudentView & { created: boolean }> {
    const { student, created } = await this.sessions.provision(
      claims,
      subjectOf(claims),
    )

    res.status(created ? 201 : 200)

    return { ...toStudentView(student, isQuizAdmin(claims, this.policy)), created }
  }

  @Get("me")
  async me(@CurrentStudent() claims: JwtClaims): Promise<StudentView> {
    const student = await this.sessions.find(subjectOf(claims))

    if (!student) {
      throw new ProblemException({
        type: "student_not_provisioned",
        title: "No student profile exists for this token.",
        status: HttpStatus.NOT_FOUND,
      })
    }

    return toStudentView(student, isQuizAdmin(claims, this.policy))
  }
}

/** JwksGuard rejects a null sub, so this is a belt-and-braces narrowing. */
function subjectOf(claims: JwtClaims): string {
  if (!claims.sub) {
    throw new ProblemException({
      type: "invalid_token",
      title: "Missing, invalid or expired token.",
      status: HttpStatus.UNAUTHORIZED,
    })
  }

  return claims.sub
}
