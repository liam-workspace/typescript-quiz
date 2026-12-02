import { existsSync } from "node:fs"
import type { ExceptionFilter, INestApplication } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { AllExceptionsFilter } from "@liam-workspace/node-nest-common"
import { createJwksVerifier } from "@liam-workspace/node-auth-server"
import { createFixedClock } from "@pp/common"
import { createRequestPool, loadDbConfig, migrateToLatest } from "@pp/db"
import express, { type Express } from "express"
import { inject } from "vitest"
import { AppModule } from "../../src/app.module.js"
import { JWKS_VERIFIER } from "../../src/auth/tokens.js"
import { CLOCK, REQUEST_POOL } from "../../src/database/tokens.js"
import { FailedWriteCaptureFilter } from "../../src/durability/failed-write-capture.filter.js"
import { createRawBodyJsonMiddleware } from "../../src/http/raw-body-json.middleware.js"
import { SpaFallbackFilter } from "../../src/spa/spa-fallback.filter.js"
import { spaStaticHeaders } from "../../src/spa/static-headers.js"
import { ZodBodyValidationPipe } from "../../src/validation/zod-body-validation.pipe.js"
import {
  createFaultInjectingPool,
  createQueryInterceptingPool,
} from "./fault-injecting-pool.js"
import { createTokenFactory, TEST_ISSUER, type MintOptions } from "./token.js"

const JWKS_URL = "https://auth.test/.well-known/jwks.json"

/**
 * Every route from Task 6 onward sits behind JwksGuard, and AppModule builds
 * a real verifier from loadServerConfig().jwksUrl. So the harness mints its
 * own RS256 keypair, serves the matching JWKS through the verifier's
 * injectable fetchFn, and hands tests `mint` to get a bearer for a subject.
 * No network, and the signature check is the real one.
 */
export interface TestApp {
  readonly http: INestApplication
  get: INestApplication["get"]
  mint(claims: MintOptions): Promise<string>
  close(): Promise<void>
}

export async function createTestApp(
  options: {
    now?: Date
    // Wraps REQUEST_POOL in `createFaultInjectingPool` (see that helper's
    // doc comment) -- used only by response-write-db-error.e2e.test.ts to
    // simulate a database error `response.repository.ts`'s
    // `rejectionReasonFor` does not recognise, without touching every other
    // query this app makes (fixture seeding included).
    poolFault?: { matches: (sql: string) => boolean; error: Error }
    beforePoolQuery?: (sql: string) => Promise<void>
    tokenChecks?: "report" | "enforce"
  } = {},
): Promise<TestApp> {
  process.env.DATABASE_URL = inject("postgresConnectionUri")
  process.env.JWKS_URL = JWKS_URL
  // ACCESS_APP_ID / ACCESS_ROLE are left unset: their defaults (`quiz-web`
  // / `student`) match `token.ts`'s `DEFAULT_ROLES_BY_APP`, so a `mint()`
  // call with no `rolesByApp` override already carries the grant sign-in
  // requires. A test exercises the refusal path by overriding `rolesByApp`
  // on `mint()`, not by touching server config.
  // `required(env, "MEDIA_SIGNING_SECRET")` has no default -- every test from
  // here on fails to boot without this set before AppModule compiles.
  process.env.MEDIA_SIGNING_SECRET = "test-media-signing-secret"
  // Read by AuthModule's AUTH_POLICY factory at compile time, so each app
  // built here gets its own mode. Tokens from token.ts carry this issuer.
  process.env.AUTH_ISSUER = TEST_ISSUER
  process.env.TOKEN_CHECKS = options.tokenChecks ?? "enforce"

  await migrateToLatest(process.env.DATABASE_URL)

  const tokens = await createTokenFactory()
  const builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(JWKS_VERIFIER)
    .useValue(
      createJwksVerifier({ jwksUrl: JWKS_URL, fetchFn: tokens.fetchFn }),
    )

  if (options.now) {
    builder.overrideProvider(CLOCK).useValue(createFixedClock(options.now))
  }

  if (options.poolFault) {
    const { matches, error } = options.poolFault

    builder.overrideProvider(REQUEST_POOL).useFactory({
      factory: () =>
        createFaultInjectingPool(
          createRequestPool(loadDbConfig()),
          matches,
          error,
        ),
    })
  }

  if (options.beforePoolQuery) {
    const beforeQuery = options.beforePoolQuery

    builder.overrideProvider(REQUEST_POOL).useFactory({
      factory: () =>
        createQueryInterceptingPool(
          createRequestPool(loadDbConfig()),
          beforeQuery,
        ),
    })
  }

  const moduleRef = await builder.compile()
  const http = moduleRef.createNestApplication({ bodyParser: false })
  // Mirror main.ts: without this, e2e tests exercise a different body
  // pipeline than production, and any assertion on rawBody/failed_write
  // capture would be fiction.
  http.use(createRawBodyJsonMiddleware(262_144))

  // Mirror main.ts: SPA_ROOT is unset in the ordinary unit-test run, so this
  // is a no-op there. spa.e2e.test.ts is the one suite that sets it (and
  // only when packages/app has actually been built alongside this checkout)
  // -- without mirroring main.ts's static-asset mount here too, that test
  // could never pass even under the right conditions, only skip.
  const spaRoot = process.env.SPA_ROOT

  if (spaRoot && existsSync(spaRoot)) {
    const server = http.getHttpAdapter().getInstance() as Express
    server.use(
      express.static(spaRoot, {
        index: false,
        setHeaders: (res, filePath) => {
          spaStaticHeaders(res, filePath, spaRoot)
        },
      }),
    )
  }

  // Mirror main.ts. Without this the suite would assert paths production
  // never serves -- the tests would agree with the code and both would
  // disagree with the contract.
  http.setGlobalPrefix("api", { exclude: ["health"] })
  // Mirror main.ts: without this, tests exercise a different validation
  // pipeline than production and would never see the pipe reject anything.
  http.useGlobalPipes(new ZodBodyValidationPipe())
  // Mirror main.ts: without this, tests exercise a different error pipeline
  // than production and any assertion on an error body would be fiction.
  // Registration order matters -- see main.ts's note on why
  // AllExceptionsFilter (unconditional @Catch()) must come first (checked
  // last after Nest's array reversal), and FailedWriteCaptureFilter /
  // SpaFallbackFilter (non-overlapping @Catch() lists) after it.
  const filters: ExceptionFilter[] = [new AllExceptionsFilter()]

  if (spaRoot && existsSync(spaRoot)) {
    filters.push(new SpaFallbackFilter(spaRoot))
  }

  filters.push(
    new FailedWriteCaptureFilter(
      moduleRef.get(REQUEST_POOL),
      moduleRef.get(CLOCK),
    ),
  )
  http.useGlobalFilters(...filters)
  await http.init()
  // Supertest otherwise calls listen(0) on the wildcard address and then
  // connects to 127.0.0.1:<port>. On macOS another process (Docker Desktop's
  // port forwarder, other local servers) can hold the same port number on a
  // narrower address, and the wildcard bind still succeeds, so the request is
  // answered by that process (stray 400/401/404 or a socket hang-up). Listening
  // on loopback ourselves makes the kernel pick a port nobody else holds there.
  await http.listen(0, "127.0.0.1")

  return {
    http,
    get: http.get.bind(http),
    mint: (claims) => tokens.mint(claims),
    close: () => http.close(),
  }
}
