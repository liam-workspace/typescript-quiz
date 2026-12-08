import {
  Controller,
  Module,
  Post,
  UnauthorizedException,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
} from "@nestjs/common"
import { APP_INTERCEPTOR } from "@nestjs/core"
import { Test } from "@nestjs/testing"
import { AllExceptionsFilter } from "@liam-workspace/node-nest-common"
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest"
import { createFixedClock } from "@pp/common"
import { migrateToLatest } from "@pp/db"
import type { PgPool } from "@liam-workspace/node-postgres"
import { createRawBodyJsonMiddleware } from "../src/http/raw-body-json.middleware.js"
import { BodyFaultInterceptor } from "../src/http/body-fault.interceptor.js"
import { FailedWriteCaptureFilter } from "../src/durability/failed-write-capture.filter.js"
import { REQUEST_POOL, CLOCK } from "../src/database/tokens.js"
import { DatabaseModule } from "../src/database/database.module.js"

const MAX_BYTES = 64

class RejectingGuard implements CanActivate {
  canActivate(): boolean {
    throw new UnauthorizedException()
  }
}

class AdmittingGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    // What JwksGuard does once the token verified.
    context.switchToHttp().getRequest<{ claims?: unknown }>().claims = {
      sub: "probe",
    }

    return true
  }
}

@Controller("probe")
class ProbeController {
  @Post("denied")
  @UseGuards(RejectingGuard)
  denied(): { ok: true } {
    return { ok: true }
  }

  // No guard at all, like GET /health and GET /api/media/:filename.
  @Post("public")
  publicRoute(): { ok: true } {
    return { ok: true }
  }

  @Post("admitted")
  @UseGuards(AdmittingGuard)
  admitted(): { ok: true } {
    return { ok: true }
  }
}

@Module({
  controllers: [ProbeController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: BodyFaultInterceptor }],
})
class ProbeModule {}

// A caller the guards refuse must never get a failed_write row: the capture
// is a write any anonymous client could otherwise force.
describe("failed_write capture waits for the guards", () => {
  let app: INestApplication | undefined = undefined
  let url = ""
  let pool: PgPool | undefined = undefined

  beforeAll(async () => {
    process.env.DATABASE_URL = inject("postgresConnectionUri")
    await migrateToLatest(process.env.DATABASE_URL)

    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, ProbeModule],
    })
      .overrideProvider(CLOCK)
      .useValue(createFixedClock(new Date("2026-08-27T10:00:00.000Z")))
      .compile()

    const nestApp = moduleRef.createNestApplication({ bodyParser: false })
    nestApp.use(createRawBodyJsonMiddleware(MAX_BYTES))
    nestApp.useGlobalFilters(
      new AllExceptionsFilter(),
      new FailedWriteCaptureFilter(
        moduleRef.get(REQUEST_POOL),
        moduleRef.get(CLOCK),
      ),
    )
    pool = moduleRef.get(REQUEST_POOL)
    await nestApp.listen(0, "127.0.0.1")
    url = await nestApp.getUrl()
    app = nestApp
  })

  afterAll(async () => {
    await app?.close()
  })

  async function rowCount(): Promise<number> {
    if (!pool) {
      throw new Error("pool not initialized")
    }

    const { rows } = await pool.query<{ n: string }>(
      "SELECT count(*)::text AS n FROM failed_write WHERE route LIKE '%/probe/%'",
    )

    return Number(rows[0].n)
  }

  function post(path: string, body: string): Promise<Response> {
    return fetch(`${url}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    })
  }

  const bodies: Array<[string, string, number]> = [
    ["oversized", "x".repeat(MAX_BYTES * 4), 413],
    ["unparseable", "{not json", 400],
  ]

  for (const [label, body, status] of bodies) {
    it(`a guard-refused caller sends an ${label} body: 401 and no row`, async () => {
      const before = await rowCount()
      const res = await post("/probe/denied", body)

      expect(res.status).toBe(401)
      expect(await rowCount()).toBe(before)
    })

    it(`a guard-admitted caller sends an ${label} body: ${status} and one row`, async () => {
      const before = await rowCount()
      const res = await post("/probe/admitted", body)

      expect(res.status).toBe(status)
      const problem = (await res.json()) as { capturedAs: string }
      expect(typeof problem.capturedAs).toBe("string")
      expect(await rowCount()).toBe(before + 1)
    })
  }
  for (const [label, body, status] of bodies) {
    it(`a public route gets ${status} for an ${label} body but stores no row and no capturedAs`, async () => {
      const before = await rowCount()
      const res = await post("/probe/public", body)

      expect(res.status).toBe(status)
      const problem = (await res.json()) as { capturedAs?: string }
      expect(problem.capturedAs).toBeUndefined()
      expect(await rowCount()).toBe(before)
    })
  }
})
