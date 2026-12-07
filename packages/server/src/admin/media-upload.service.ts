import { resolve } from "node:path"
import type { PgPool } from "@liam-workspace/node-postgres"
import { HttpStatus, Inject, Injectable } from "@nestjs/common"
import type { Clock } from "@pp/common"
import { completeUploadTicket, type AuditActor, type MediaKind } from "@pp/db/admin"
import { ProblemException } from "../attempts/problem.exception.js"
import { loadServerConfig } from "../config.js"
import { CLOCK, JOB_POOL } from "../database/tokens.js"
import {
  EXTENSION_BY_MIME,
  checksumOf,
  cleanOriginalName,
  storedNameFor,
  writeMediaFile,
} from "../media/media-files.js"
import type { MulterFile } from "./admin.service.js"
import { UUID_PATTERN, mapErrors, notFound } from "./draft-problems.js"

export interface TicketUploadResult {
  id: string
  kind: MediaKind
  filename: string
  originalName: string | null
  mimeType: string
  byteSize: number
  checksum: string
  duplicate: boolean
}

export interface RedeemInput {
  ticketId: string
  file: MulterFile | undefined
  actor: AuditActor
  requireSubject?: string
}

const problem = (status: number, type: string, title: string) =>
  new ProblemException({ type, title, status })

@Injectable()
export class MediaUploadService {
  constructor(
    @Inject(JOB_POOL) private readonly pool: PgPool,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * One path for the token route and the browser path. Multer has already
   * buffered the whole body and enforced the size limit by the time this runs,
   * so the ticket row lock inside `completeUploadTicket` is held only for the
   * database work and one local file write, never while a client is still
   * sending bytes.
   */
  async redeem(input: RedeemInput): Promise<TicketUploadResult> {
    const { file } = input

    if (!UUID_PATTERN.test(input.ticketId)) {
      throw notFound("upload_ticket_not_found", "No such upload ticket.")
    }

    const rules = file ? EXTENSION_BY_MIME[file.mimetype.toLowerCase()] : undefined

    if (!file || !rules) {
      throw problem(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        "mime_kind_mismatch",
        "Unsupported media type.",
      )
    }

    const config = loadServerConfig()

    if (file.buffer.length > config.mediaMaxBytes) {
      throw problem(HttpStatus.PAYLOAD_TOO_LARGE, "file_too_large", "File too large.")
    }

    const checksum = checksumOf(file.buffer)
    const filename = storedNameFor(checksum, rules.extension)
    const root = resolve(config.mediaRoot)
    const out = await mapErrors(() =>
      completeUploadTicket(this.pool, {
        ticketId: input.ticketId,
        now: this.clock.now(),
        actor: input.actor,
        ...(input.requireSubject === undefined ? {} : { requireSubject: input.requireSubject }),
        file: {
          mimeType: file.mimetype.toLowerCase(),
          byteSize: file.buffer.length,
          checksum,
          filename,
          originalName: cleanOriginalName(file.originalname),
        },
        write: () => writeMediaFile(root, filename, file.buffer),
      }),
    )

    return {
      id: out.asset.id,
      kind: out.asset.kind,
      filename: out.asset.filename,
      originalName: out.asset.originalName,
      mimeType: out.asset.mimeType,
      byteSize: out.asset.byteSize,
      checksum: out.asset.checksum,
      duplicate: out.duplicate,
    }
  }
}
