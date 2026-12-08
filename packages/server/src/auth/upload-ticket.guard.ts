import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from "@nestjs/common"
import type { PgPool } from "@liam-workspace/node-postgres"
import type { Clock } from "@pp/common"
import { findTicketByToken, ticketState, type UploadTicketRow } from "@pp/db/admin"
import { ProblemException } from "../attempts/problem.exception.js"
import { CLOCK, REQUEST_POOL } from "../database/tokens.js"

const TOKEN = /^Upload ([A-Za-z0-9_-]{43})$/u

interface UploadRequest {
  headers: Record<string, string | undefined>
  uploadTicket?: UploadTicketRow
}

/**
 * Authenticates `POST /api/media-uploads` by its one-time ticket token. It runs
 * as a guard, so it answers before multer reads a byte of the body. The token is
 * never logged or put in an error.
 */
@Injectable()
export class UploadTicketGuard implements CanActivate {
  constructor(
    @Inject(REQUEST_POOL) private readonly pool: PgPool,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<UploadRequest>()
    const match = TOKEN.exec(req.headers.authorization ?? "")
    const ticket = match ? await findTicketByToken(this.pool, match[1]) : null

    if (!ticket) {
      throw new ProblemException({
        type: "invalid_upload_token",
        title: "Missing or unknown upload token.",
        status: HttpStatus.UNAUTHORIZED,
      })
    }

    const state = ticketState(ticket, this.clock.now())

    if (state === "used") {
      throw new ProblemException({
        type: "upload_ticket_used",
        title: "This upload ticket was already used.",
        status: HttpStatus.CONFLICT,
      })
    }

    if (state === "expired") {
      throw new ProblemException({
        type: "upload_ticket_expired",
        title: "This upload ticket has expired.",
        status: HttpStatus.GONE,
      })
    }

    req.uploadTicket = ticket

    return true
  }
}
