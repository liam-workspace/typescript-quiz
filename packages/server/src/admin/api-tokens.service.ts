import type { PgPool } from "@liam-workspace/node-postgres"
import { HttpStatus, Inject, Injectable } from "@nestjs/common"
import {
  apiTokenCreateSchema,
  type ApiTokenCreated,
  type ApiTokenList,
  type ApiTokenSummary,
  type Clock,
} from "@pp/common"
import {
  createApiToken,
  listApiTokens,
  revokeApiToken,
  type ApiTokenRow,
  type AuditActor,
} from "@pp/db/admin"
import { ProblemException } from "../attempts/problem.exception.js"
import { CLOCK, REQUEST_POOL } from "../database/tokens.js"
import { apiTokenNotFound, isUuid } from "./params.js"

function toSummary(row: ApiTokenRow): ApiTokenSummary {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
  }
}

@Injectable()
export class ApiTokensService {
  constructor(
    @Inject(REQUEST_POOL) private readonly pool: PgPool,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(actor: AuditActor): Promise<ApiTokenList> {
    return {
      items: (await listApiTokens(this.pool, actor.subject)).map(toSummary),
    }
  }

  async create(body: unknown, actor: AuditActor): Promise<ApiTokenCreated> {
    const parsed = apiTokenCreateSchema.safeParse(body)

    if (!parsed.success) {
      throw new ProblemException({
        type: "invalid_api_token",
        title: "The token request failed validation.",
        status: HttpStatus.BAD_REQUEST,
        issues: parsed.error.issues,
      })
    }

    const made = await createApiToken(this.pool, {
      ...parsed.data,
      now: this.clock.now(),
      actor,
    })

    return { ...toSummary(made), token: made.token }
  }

  async revoke(id: string, actor: AuditActor): Promise<void> {
    const done =
      isUuid(id) &&
      (await revokeApiToken(this.pool, { id, now: this.clock.now(), actor }))

    if (!done) {
      throw apiTokenNotFound()
    }
  }
}
