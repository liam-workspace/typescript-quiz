import { HttpStatus } from "@nestjs/common"
import { ProblemException } from "../attempts/problem.exception.js"

export function invalidTokenError(): ProblemException {
  return new ProblemException({
    type: "invalid_token",
    title: "Missing, invalid or expired token.",
    status: HttpStatus.UNAUTHORIZED,
  })
}

export function wrongClientError(): ProblemException {
  return new ProblemException({
    type: "wrong_client",
    title: "This token was issued to a different app.",
    status: HttpStatus.FORBIDDEN,
  })
}

export function serviceTokenRefusedError(): ProblemException {
  return new ProblemException({
    type: "service_token_refused",
    title: "Service tokens are not accepted here.",
    status: HttpStatus.FORBIDDEN,
  })
}

export function roleNotGrantedError(): ProblemException {
  return new ProblemException({
    type: "role_not_granted",
    title: "This account does not hold the role required to sign in.",
    status: HttpStatus.FORBIDDEN,
  })
}

export function adminRequiredError(): ProblemException {
  return new ProblemException({
    type: "admin_required",
    title: "The token carries no admin role claim.",
    status: HttpStatus.FORBIDDEN,
  })
}

export function studentDisabledError(): ProblemException {
  return new ProblemException({
    type: "student_disabled",
    title: "This practice account is paused.",
    status: HttpStatus.FORBIDDEN,
  })
}
