import type { PgPool } from "@liam-workspace/node-postgres"
import { Inject, Injectable } from "@nestjs/common"
import {
  uploadTicketRequestSchema,
  type AdminMediaPage,
  type Clock,
  type UploadTicketCreated,
  type UploadTicketStatus,
} from "@pp/common"
import {
  createUploadTicket,
  listAdminMedia,
  loadAdminMedia,
  loadUploadTicket,
  ticketState,
  type AuditActor,
} from "@pp/db/admin"
import { z } from "zod"
import { loadServerConfig } from "../config.js"
import { CLOCK, JOB_POOL, REQUEST_POOL } from "../database/tokens.js"
import { signMediaUrl } from "../media/media-signing.js"
import { pageQueryShape, parseAdminQuery, readAdminPage } from "./admin.service.js"
import { mapErrors, notFound, parseBody, requireUuid } from "./draft-problems.js"

const mediaQuerySchema = z.strictObject({
  ...pageQueryShape,
  kind: z.enum(["audio", "image"]).optional(),
  search: z.string().trim().max(200).optional(),
})
const PREVIEW_MS = 10 * 60 * 1000
const missingMedia = () => notFound("media_not_found", "No such media file exists.")
const missingTicket = () => notFound("upload_ticket_not_found", "No such upload ticket.")

@Injectable()
export class MediaLibraryService {
  constructor(
    @Inject(JOB_POOL) private readonly pool: PgPool,
    @Inject(REQUEST_POOL) private readonly readPool: PgPool,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  list(query: Record<string, unknown>): Promise<AdminMediaPage> {
    const parsed = parseAdminQuery(mediaQuerySchema, query)

    return readAdminPage(() => listAdminMedia(this.readPool, parsed))
  }

  async previewUrl(id: string): Promise<{ url: string; expiresAt: string }> {
    requireUuid(id, missingMedia())

    const media = await loadAdminMedia(this.readPool, id)

    if (!media) {
      throw missingMedia()
    }

    const expiresAt = new Date(this.clock.now().getTime() + PREVIEW_MS)
    const url = signMediaUrl(media.filename, expiresAt, loadServerConfig().mediaSigningSecret)

    return { url, expiresAt: expiresAt.toISOString() }
  }

  async createTicket(body: unknown, actor: AuditActor): Promise<UploadTicketCreated> {
    const { kind, mimeType } = parseBody(
      uploadTicketRequestSchema,
      body,
      "invalid_upload_ticket",
      "The upload ticket request failed validation.",
    )
    const made = await mapErrors(() =>
      createUploadTicket(this.pool, { kind, mimeType, now: this.clock.now(), actor }),
    )
    const config = loadServerConfig()
    const uploadUrl = `${config.publicBaseUrl}/api/media-uploads`

    return {
      id: made.id,
      token: made.token,
      expiresAt: made.expiresAt.toISOString(),
      uploadUrl,
      browserUrl: `https://${config.adminHost}/media?upload=${made.id}`,
      curl: `curl -sS -X POST ${uploadUrl} -H "Authorization: Upload ${made.token}" -F "file=@/path/to/file;type=${mimeType}"`,
    }
  }

  async ticket(id: string): Promise<UploadTicketStatus> {
    requireUuid(id, missingTicket())

    const found = await loadUploadTicket(this.readPool, id)

    if (!found) {
      throw missingTicket()
    }

    const { ticket } = found
    const media = ticket.mediaAssetId ? await loadAdminMedia(this.readPool, ticket.mediaAssetId) : null

    return {
      id: ticket.id,
      kind: ticket.kind,
      mimeType: ticket.mimeType,
      status: ticketState(ticket, this.clock.now()),
      expiresAt: ticket.expiresAt.toISOString(),
      usedAt: ticket.usedAt?.toISOString() ?? null,
      media,
    }
  }
}
