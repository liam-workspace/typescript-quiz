# Phase 1: Security and the Admin MCP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the quiz API refuse tokens that are not for it or not held by an admin, register the two admin sign-in clients, and turn the MCP gateway from a student reader into a read-only admin gateway.

**Architecture:** The API verifies the signature (existing `@liam-workspace/node-auth-server` verifier), then a small pure policy (`auth/token-policy.ts`) checks `iss`, `exp`, `client_id` and `aud` from the verified payload, in `report` or `enforce` mode. Two guards (`StudentGuard`, `AdminGuard`) follow `JwksGuard`; every route must carry exactly one decision, pinned by an inventory test. The MCP gateway stays a stateless sidecar that only calls `/api/admin/*`. Admin writes in this phase (publish, import, media upload) append an audit row in the same transaction.

**Tech Stack:** NestJS 11, TypeScript 6 (ESM, no semicolons, double quotes, trailing commas, Prettier), Vitest 4 with Testcontainers PostgreSQL 16, `jose` for test tokens, `@modelcontextprotocol/sdk` 1.32.0, Zod 4, node-pg-migrate 8 in the auth repo.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (sections Phase 1, Errors and audit, Testing, Rollout). Related: `docs/superpowers/specs/2026-11-14-mcp-oauth-gateway-design.md` (replaced), `docs/superpowers/specs/2026-11-16-admin-module-design.md` (frozen published versions still apply).

## Two repositories, one plan

| Tasks | Repository | Branch |
| --- | --- | --- |
| 1-2 | `/Users/liam/projects/typescript-auth` | `feature/quiz-admin-clients` (Task 1 creates it from `main`) |
| 3-20 | `/Users/liam/projects/typescript-quiz` | `feature/admin-management` (already checked out; do not switch) |

**Never push, never merge, never tag, in either repo.** A push to `main` deploys production in both.

## Environment notes (verified 2026-12-02 on Linux, read-only)

- All tests for `@pp/server` and `@pp/db` start PostgreSQL 16 through Testcontainers (`test/helpers/global-setup.ts`), so they need a running Docker daemon. They do not use `initdb`. Exact commands: `pnpm --filter @pp/db test`, `pnpm --filter @pp/server test`, one file: `pnpm --filter @pp/server exec vitest run test/<file>`.
- **Vitest could not run in the Linux sandbox this plan was written in**: `pnpm --filter @pp/db exec vitest run test/student-repository.test.ts` failed with `Cannot find module '@rolldown/binding-wasm32-wasi'` because `node_modules` was installed on macOS. On the owner's Mac the commands above work. Every "Expected" line in this plan is therefore reasoned from the code, not observed.
- What did run here: `pnpm lint:api` (redocly) passes on the unmodified spec. `tsc` via `pnpm --filter @pp/server exec tsc --noEmit` is expected to work once `pnpm build` has produced `dist` of `@pp/common` and `@pp/db` (not run).
- The auth repo's real-PostgreSQL tests use `initdb`/`pg_ctl`; on macOS put `/opt/homebrew/bin` on `PATH` (`spawn initdb ENOENT` means missing binaries, not a bug). They are not available in the Linux sandbox (no `initdb`).
- `@liam-workspace/*` is on GitHub Packages: `NODE_AUTH_TOKEN` must be set for `pnpm install`. Never print or commit the token.

## Global Constraints

Copied from the spec, one line each:

- Token checks after the signature check, from the verified payload: `iss` equals `AUTH_ISSUER` exactly; `exp` present and in the future; `client_id` is `quiz-web` on student routes and `quiz-admin-web` or `quiz-admin-mcp` on admin routes; `aud` is `AUTH_ISSUER` or `https://quiz.icovn.me/mcp`; service tokens rejected.
- Client IDs and audiences come from configuration. `TOKEN_CHECKS=report|enforce` controls the four claim checks only; `report` logs client ID and audience, never the token.
- Student routes require `student` in `rolesByApp["quiz-web"]` on every request. Admin routes require `admin` in `rolesByApp["quiz-web"]` or the global admin role. One function, `isQuizAdmin(claims)`, is used by the guard and by `GET /api/me`. The admin app and MCP need `admin` only.
- Auth migration 0026 inserts, idempotently: client `quiz-admin-web` (public, `authorization_code` + `refresh_token`, `sign_in_requirement = 'open'`, redirect URIs `https://quiz-admin.icovn.me/auth/callback` and `http://localhost:5174/auth/callback`); client `quiz-admin-mcp` (same flags, redirect URIs `https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback`, `http://localhost:8976/callback`); role `admin` on `quiz-web` only where that row exists. Granting the role to a person stays a console action.
- `upsertStudentBySubject` sets `display_name` only when creating the row. Publish, import and media upload write audit rows in the same transaction, with the admin subject and the client ID. Protected-resource metadata adds `scopes_supported`: `openid email profile roles offline_access`.
- MCP: same URL `https://quiz.icovn.me/mcp`; `initialize` and `tools/list` probe `GET /api/admin/me` (401 returns the OAuth challenge, 403 returns "This account is not a quiz admin."). Phase 1 tools, all read-only: `get_admin_overview`, `list_quizzes`, `get_quiz`, `export_quiz`, `search_questions`, `list_learners`, `list_attempts`, `get_attempt`, `get_result_rollups`. List limits match the API's limits and a test pins that. The five student tools are removed.
- The MCP gateway never imports `@pp/db`; its API client only accepts paths under `/api/admin/`. It keeps its response size guard and 256 KB request limit, returns the problem type, title and violations to Claude, and never returns tokens or stack traces. Tools declare `readOnlyHint`.
- `docs/api/openapi.yaml` is updated with every change. Every phase passes `pnpm typecheck`, `pnpm test` and `pnpm lint`.
- Tests use locally signed RS256 tokens. Never use production with a personal account.

### Configuration names chosen by this plan

| Env var (server) | Config field (`ServerConfig.auth`) | Default |
| --- | --- | --- |
| `AUTH_ISSUER` | `issuer` | none, required |
| `TOKEN_CHECKS` | `tokenChecks` | `enforce` (`report` or `enforce`; blank counts as unset) |
| `STUDENT_CLIENT_IDS` | `studentClientIds` | `quiz-web` |
| `ADMIN_CLIENT_IDS` | `adminClientIds` | `quiz-admin-web,quiz-admin-mcp` |
| `TOKEN_AUDIENCES` | `audiences` | `<AUTH_ISSUER>,https://quiz.icovn.me/mcp` |
| `ACCESS_APP_ID` (existing) | `accessAppId` | `quiz-web` |
| `ACCESS_ROLE` (existing) | `studentRole` | `student` |
| `ADMIN_ROLE` | `adminRole` | `admin` |

Comma lists are trimmed; blank entries and a blank variable fall back to the default (compose passes empty strings for unset variables).

## Review Focus

The inputs most likely to bite, with the task whose tests pin each:

1. A token whose `aud` is an array containing a valid audience, or whose payload has no `roles` claim at all, must be handled (admitted / 403), never a 500. Task 4 (`readTokenFacts`, `rolesFor`) and Task 8.
2. A malformed `Authorization` header (`Bearer` alone, a two-segment token, garbage in the payload segment) must be 401, never a 500. Task 8.
3. A failure while writing the audit row of a publish must roll the publish back (same transaction), leaving the draft a draft. Task 12.
4. A tool argument that tries to change the path (`../`, `?`, a non-UUID id, a URL-encoded dot segment) must never reach the API. Tasks 15 and 16.
5. An API error body that is huge, not JSON, or carries extra fields (a token) must be summarised to type, title and violations only. Task 15.

---

## File structure

Server (`packages/server`):

- Create `src/auth/auth-policy.ts` (config shape + loader), `src/auth/token-policy.ts` (pure checks + `applyTokenChecks` + `isQuizAdmin`), `src/auth/problems.ts` (the five auth problems), `src/auth/student.guard.ts`, `src/auth/public-route.decorator.ts`.
- Modify `src/auth/tokens.ts`, `auth.module.ts`, `jwks.guard.ts`, `admin.guard.ts`, `src/config.ts`, the eight student controllers, `media.controller.ts`, `health.controller.ts`, `session.controller.ts`, `admin/admin.controller.ts`, `admin/admin.service.ts`.
- Tests: `test/auth-policy.test.ts`, `test/token-policy.test.ts`, `test/token-checks.e2e.test.ts`, `test/route-inventory.e2e.test.ts`, `test/admin-me.e2e.test.ts`, `test/admin-audit.e2e.test.ts`; modify `test/helpers/token.ts`, `test/helpers/app.ts`, `test/auth.e2e.test.ts`, `test/session.e2e.test.ts`, `test/reminders-config.test.ts`, `test/admin-media.e2e.test.ts`.

DB (`packages/db`): create `src/repositories/admin-audit.repository.ts`; modify `student.repository.ts`, `publish.repository.ts`, `test-import.repository.ts`, `media.repository.ts`, `src/admin.ts`; tests `test/admin-audit-writes.test.ts`, modify `test/student-repository.test.ts`.

MCP (`packages/mcp`): create `src/protocol/admin-tools.ts` (+ `.test.ts`), `src/api/client.test.ts`; modify `src/api/client.ts`, `src/protocol/mcp-server.ts` (+ test), `create-app.ts` (+ test), `metadata.ts`, `edge.test.ts`, `package.json`.

Docs: `docs/api/openapi.yaml`, `README.md`, `docs/superpowers/specs/2026-11-14-mcp-oauth-gateway-design.md` (superseded note), `compose.yml`.

Auth repo: `apps/auth-service/migrations/0026_quiz-admin-clients.ts`, `apps/auth-service/src/__tests__/migrations/0026-quiz-admin-clients.test.ts`, `apps/auth-service/src/__tests__/infrastructure/migration-0026-quiz-admin-clients.integration.test.ts`.

---

### Task 1: Auth repo, migration 0026 (static test first)

**Repository:** `/Users/liam/projects/typescript-auth`. Read its `CLAUDE.md` first (Prettier: no semicolons, single quotes, width 100; comments carry the reasoning; migrations run at service start so every statement must be idempotent; use `pgm.db.query` only, never mix with queued `pgm.*`).

**Files:**
- Create: `apps/auth-service/migrations/0026_quiz-admin-clients.ts`
- Test: `apps/auth-service/src/__tests__/migrations/0026-quiz-admin-clients.test.ts`

**Interfaces:**
- Consumes: tables `app_registration` (`client_id` PK, `redirect_uris text[]`, `grant_types text[]`, `is_public`, `skip_consent`, `sign_in_requirement` since 0024) and `role` (`id` PK, `app_id` FK, `name`, unique `(app_id, name)`).
- Produces: clients `quiz-admin-web`, `quiz-admin-mcp`; role row `role-quiz-web-admin` (`app_id='quiz-web'`, `name='admin'`) only when the `quiz-web` client exists. No grants to people.

- [ ] **Step 1: Create the branch**

```bash
cd /Users/liam/projects/typescript-auth
git status --short   # must be empty
git checkout -b feature/quiz-admin-clients
```

- [ ] **Step 2: Write the failing static test**

```ts
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const SRC = readFileSync(join(__dirname, '../../../migrations/0026_quiz-admin-clients.ts'), 'utf8')

describe('0026 — quiz admin clients', () => {
  it('registers quiz-admin-web with exactly its two redirect URIs', () => {
    expect(SRC).toContain("'quiz-admin-web'")
    expect(SRC).toContain('https://quiz-admin.icovn.me/auth/callback')
    expect(SRC).toContain('http://localhost:5174/auth/callback')
  })
  it('registers quiz-admin-mcp with the claude.ai, claude.com and loopback callbacks', () => {
    expect(SRC).toContain("'quiz-admin-mcp'")
    expect(SRC).toContain('https://claude.ai/api/mcp/auth_callback')
    expect(SRC).toContain('https://claude.com/api/mcp/auth_callback')
    expect(SRC).toContain('http://localhost:8976/callback')
  })
  it('is public, open, code + refresh, and idempotent per client', () => {
    expect(SRC).toMatch(/ARRAY\['authorization_code','refresh_token'\]/)
    expect(SRC).toMatch(/true, true, 'open'\)/)
    expect(SRC).toMatch(/ON CONFLICT \(client_id\) DO NOTHING/)
  })
  it('adds role admin on quiz-web only where that client row exists', () => {
    expect(SRC).toMatch(/WHERE EXISTS \(SELECT 1 FROM app_registration WHERE client_id = 'quiz-web'\)/)
    expect(SRC).toMatch(/INSERT INTO role/)
    expect(SRC).not.toMatch(/INSERT INTO app_registration[^`]*'quiz-web'/)
    expect(SRC).not.toMatch(/INSERT INTO user_app_role/)
  })
  it('down removes only what up created and never the quiz-web client', () => {
    const down = SRC.slice(SRC.indexOf('export async function down'))
    expect(down).toMatch(/DELETE FROM app_registration WHERE client_id = ANY/)
    expect(down).not.toMatch(/DELETE FROM app_registration WHERE client_id = 'quiz-web'/)
    expect(down).toMatch(/NOT EXISTS \(SELECT 1 FROM user_app_role/)
  })
})
```

- [ ] **Step 3: Run it to verify it fails**

Run: `cd /Users/liam/projects/typescript-auth && npx vitest run apps/auth-service/src/__tests__/migrations/0026-quiz-admin-clients.test.ts`
Expected: FAIL with `ENOENT: no such file or directory ... 0026_quiz-admin-clients.ts`.

- [ ] **Step 4: Write the migration**

```ts
import type { MigrationBuilder } from 'node-pg-migrate'

/**
 * Sign-in clients for the quiz admin app and the quiz admin MCP connector (quiz spec
 * 2026-12-01, "Sign-in service"). The learner client `quiz-web` is NOT touched here: it
 * is registered live and its row is not in these migrations.
 *
 * Both clients are PUBLIC (PKCE only, no secret) and `sign_in_requirement = 'open'`. That is
 * deliberate: the quiz API enforces the role on every request, so the issuer must not also
 * gate sign-in, or a person who is a quiz admin but holds no role on THIS client could not
 * sign in at all. Roles live on the `quiz-web` row for every client (the token's
 * `roles` map is keyed by the app that owns the role, not by the signing client).
 * `skip_consent` is true like every other first-party client; the redirect URIs below are the
 * whole trust boundary, and they match exactly (scheme, host, port, path).
 *
 * `refresh_token` must be in `grant_types` or neither app can refresh and a person is
 * signed out every 8 hours.
 *
 * Runs at SERVICE STARTUP, so every statement is idempotent and goes through
 * `pgm.db.query` (never `pgm.sql`, which queues and would interleave with these immediate
 * statements). A retry after a crash converges.
 *
 * The role `admin` on `quiz-web` is created only where that client exists (a fresh dev
 * database has none), with a fixed id so a retry cannot create a second row. Granting the
 * role to a person stays a console action; this migration grants nothing.
 */
const CLIENTS: ReadonlyArray<{ clientId: string; appName: string; redirectUris: string[] }> = [
  {
    clientId: 'quiz-admin-web',
    appName: 'Quiz Admin (web)',
    redirectUris: [
      'https://quiz-admin.icovn.me/auth/callback',
      'http://localhost:5174/auth/callback',
    ],
  },
  {
    clientId: 'quiz-admin-mcp',
    appName: 'Quiz Admin (MCP)',
    redirectUris: [
      'https://claude.ai/api/mcp/auth_callback',
      'https://claude.com/api/mcp/auth_callback',
      'http://localhost:8976/callback',
    ],
  },
]

export async function up(pgm: MigrationBuilder): Promise<void> {
  for (const client of CLIENTS) {
    await pgm.db.query(
      `INSERT INTO app_registration
         (client_id, client_secret, app_name, redirect_uris, grant_types, is_public, skip_consent, sign_in_requirement)
       VALUES ($1, NULL, $2, $3::text[], ARRAY['authorization_code','refresh_token']::text[], true, true, 'open')
       ON CONFLICT (client_id) DO NOTHING`,
      [client.clientId, client.appName, client.redirectUris],
    )
  }

  await pgm.db.query(
    `INSERT INTO role (id, app_id, name, description)
     SELECT 'role-quiz-web-admin', 'quiz-web', 'admin', 'Quiz administrator'
      WHERE EXISTS (SELECT 1 FROM app_registration WHERE client_id = 'quiz-web')
     ON CONFLICT DO NOTHING`,
  )
}

/**
 * Removes the two clients and the role row this migration created, but keeps the role if
 * anyone has been granted it (the console owns that decision). Never touches `quiz-web`.
 */
export async function down(pgm: MigrationBuilder): Promise<void> {
  await pgm.db.query(
    `DELETE FROM role
      WHERE id = 'role-quiz-web-admin'
        AND NOT EXISTS (SELECT 1 FROM user_app_role WHERE role_id = role.id)`,
  )
  await pgm.db.query(`DELETE FROM app_registration WHERE client_id = ANY($1::text[])`, [
    CLIENTS.map((client) => client.clientId),
  ])
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `cd /Users/liam/projects/typescript-auth && npx vitest run apps/auth-service/src/__tests__/migrations/0026-quiz-admin-clients.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 6: Commit (local, on `feature/quiz-admin-clients`)**

```bash
cd /Users/liam/projects/typescript-auth
git add apps/auth-service/migrations/0026_quiz-admin-clients.ts apps/auth-service/src/__tests__/migrations/0026-quiz-admin-clients.test.ts
git commit -m "feat(auth): register quiz-admin-web and quiz-admin-mcp clients (0026)"
```

---

### Task 2: Auth repo, migration 0026 against a real PostgreSQL

**Repository:** `/Users/liam/projects/typescript-auth`, branch `feature/quiz-admin-clients`.

**Files:**
- Test: `apps/auth-service/src/__tests__/infrastructure/migration-0026-quiz-admin-clients.integration.test.ts`

**Interfaces:**
- Consumes: `startTempPostgresOrFail(label)`, `stopTempPostgres(tp)` from `../helpers/temp-postgres.js`; `runMigrations(databaseUrl, dir)` and `waitForDatabase` from `@liam-workspace/node-postgres`; `up` from `../../../migrations/0026_quiz-admin-clients.js`.
- Produces: proof that the SQL is valid, idempotent, and creates the role only when `quiz-web` exists.

Follows `migration-preprovisioned.integration.test.ts`: node-pg-migrate refuses out-of-order runs and has no "up to N", so copy files filtered with `f < TARGET` (not `!== TARGET`, which would also copy later migrations) into a temp directory for the "before" pass, and `f <= TARGET` for the "through" pass.

- [ ] **Step 1: Write the failing test**

```ts
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Pool } from 'pg'
import { runMigrations } from '@liam-workspace/node-postgres'
import type { MigrationBuilder } from 'node-pg-migrate'
import { up as migrateUp } from '../../../migrations/0026_quiz-admin-clients.js'
import {
  startTempPostgresOrFail,
  stopTempPostgres,
  type TempPostgres,
} from '../helpers/temp-postgres.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const migrationsDir = path.resolve(__dirname, '../../../migrations')
const TARGET = '0026_quiz-admin-clients.ts'

async function runSubset(databaseUrl: string, keep: (file: string) => boolean): Promise<void> {
  const entries = await readdir(migrationsDir)
  const subset = await mkdtemp(path.join(tmpdir(), 'auth-mig-0026-'))
  try {
    await Promise.all(
      entries
        .filter(keep)
        .map((file) => copyFile(path.join(migrationsDir, file), path.join(subset, file))),
    )
    await runMigrations(databaseUrl, subset)
  } finally {
    await rm(subset, { recursive: true, force: true })
  }
}

const before = (databaseUrl: string) => runSubset(databaseUrl, (file) => file < TARGET)
const through = (databaseUrl: string) => runSubset(databaseUrl, (file) => file <= TARGET)

describe('0026 quiz admin clients — real Postgres', () => {
  describe('where the quiz-web client exists', () => {
    let pg: TempPostgres | undefined
    let pool: Pool | undefined

    beforeAll(async () => {
      pg = await startTempPostgresOrFail('q26a')
      await before(pg.databaseUrl)
      pool = new Pool({ connectionString: pg.databaseUrl })
      await pool.query(
        `INSERT INTO app_registration (client_id, app_name, redirect_uris, is_public, skip_consent)
         VALUES ('quiz-web', 'Quiz', ARRAY['https://quiz.icovn.me/auth/callback'], true, true)`,
      )
      await through(pg.databaseUrl)
    }, 120000)

    afterAll(async () => {
      await pool?.end()
      await stopTempPostgres(pg)
    }, 120000)

    it('creates both clients public, open, with code + refresh and the exact redirect URIs', async () => {
      const { rows } = await pool!.query(
        `SELECT client_id, redirect_uris, grant_types, is_public, sign_in_requirement
           FROM app_registration WHERE client_id LIKE 'quiz-admin-%' ORDER BY client_id`,
      )
      expect(rows.map((row) => row.client_id)).toEqual(['quiz-admin-mcp', 'quiz-admin-web'])
      for (const row of rows) {
        expect(row.is_public).toBe(true)
        expect(row.sign_in_requirement).toBe('open')
        expect([...row.grant_types].sort()).toEqual(['authorization_code', 'refresh_token'])
      }
      expect(rows[1].redirect_uris).toEqual([
        'https://quiz-admin.icovn.me/auth/callback',
        'http://localhost:5174/auth/callback',
      ])
      expect(rows[0].redirect_uris).toEqual([
        'https://claude.ai/api/mcp/auth_callback',
        'https://claude.com/api/mcp/auth_callback',
        'http://localhost:8976/callback',
      ])
    })

    it('creates role admin on quiz-web and grants it to nobody', async () => {
      const roles = await pool!.query(`SELECT name FROM role WHERE app_id = 'quiz-web'`)
      expect(roles.rows).toEqual([{ name: 'admin' }])
      const grants = await pool!.query(`SELECT 1 FROM user_app_role WHERE role_id = 'role-quiz-web-admin'`)
      expect(grants.rows).toHaveLength(0)
    })

    it('is idempotent: a second up() changes nothing and does not throw', async () => {
      const db = { query: (sql: string, params?: unknown[]) => pool!.query(sql, params) }
      await migrateUp({ db } as unknown as MigrationBuilder)
      const clients = await pool!.query(`SELECT count(*)::int AS n FROM app_registration WHERE client_id LIKE 'quiz-admin-%'`)
      const roles = await pool!.query(`SELECT count(*)::int AS n FROM role WHERE app_id = 'quiz-web'`)
      expect(clients.rows[0].n).toBe(2)
      expect(roles.rows[0].n).toBe(1)
    })

    it('never edits an existing client row (ON CONFLICT DO NOTHING)', async () => {
      await pool!.query(`UPDATE app_registration SET app_name = 'Renamed' WHERE client_id = 'quiz-admin-web'`)
      const db = { query: (sql: string, params?: unknown[]) => pool!.query(sql, params) }
      await migrateUp({ db } as unknown as MigrationBuilder)
      const { rows } = await pool!.query(`SELECT app_name FROM app_registration WHERE client_id = 'quiz-admin-web'`)
      expect(rows[0].app_name).toBe('Renamed')
    })
  })

  describe('where the quiz-web client does not exist', () => {
    let pg: TempPostgres | undefined
    let pool: Pool | undefined

    beforeAll(async () => {
      pg = await startTempPostgresOrFail('q26b')
      await before(pg.databaseUrl)
      await through(pg.databaseUrl)
      pool = new Pool({ connectionString: pg.databaseUrl })
    }, 120000)

    afterAll(async () => {
      await pool?.end()
      await stopTempPostgres(pg)
    }, 120000)

    it('still creates both clients but creates no role (no foreign-key error)', async () => {
      const clients = await pool!.query(`SELECT count(*)::int AS n FROM app_registration WHERE client_id LIKE 'quiz-admin-%'`)
      const roles = await pool!.query(`SELECT count(*)::int AS n FROM role WHERE app_id = 'quiz-web'`)
      expect(clients.rows[0].n).toBe(2)
      expect(roles.rows[0].n).toBe(0)
    })
  })
})
```

- [ ] **Step 2: Run it to verify it passes against the Task 1 migration**

Run (macOS, with `/opt/homebrew/bin` on `PATH`): `cd /Users/liam/projects/typescript-auth && PATH="/opt/homebrew/bin:$PATH" npx vitest run apps/auth-service/src/__tests__/infrastructure/migration-0026-quiz-admin-clients.integration.test.ts`
Expected: PASS (5 tests). If it fails with `UNVERIFIED: unable to start a local Postgres instance`, the PostgreSQL server binaries are missing; that is the environment, not the migration. To see the test fail for the right reason first, temporarily change one expected redirect URI and confirm the failure names that array, then revert.

- [ ] **Step 3: Commit**

```bash
cd /Users/liam/projects/typescript-auth
git add apps/auth-service/src/__tests__/infrastructure/migration-0026-quiz-admin-clients.integration.test.ts
git commit -m "test(auth): prove migration 0026 against a real Postgres"
```

---

### Task 3: Server auth policy configuration

**Repository:** `/Users/liam/projects/typescript-quiz`.

**Files:**
- Create: `packages/server/src/auth/auth-policy.ts`
- Modify: `packages/server/src/config.ts` (the `ServerConfig` interface and `loadServerConfig`), `packages/server/src/auth/tokens.ts`, `compose.yml`
- Test: `packages/server/test/auth-policy.test.ts`; modify `packages/server/test/reminders-config.test.ts` (its `BASE`)

**Interfaces:**
- Produces:
  - `type TokenCheckMode = "report" | "enforce"`
  - `interface AuthPolicy { readonly issuer: string; readonly tokenChecks: TokenCheckMode; readonly studentClientIds: readonly string[]; readonly adminClientIds: readonly string[]; readonly audiences: readonly string[]; readonly accessAppId: string; readonly studentRole: string; readonly adminRole: string }`
  - `const MCP_AUDIENCE = "https://quiz.icovn.me/mcp"`
  - `loadAuthPolicy(env: Environment): AuthPolicy` (`Environment` from `@liam-workspace/node-config`)
  - `ServerConfig.auth: AuthPolicy`; `ServerConfig.accessAppId`/`accessRole` stay and equal `auth.accessAppId`/`auth.studentRole`
  - `AUTH_POLICY = "AUTH_POLICY"` injection token in `src/auth/tokens.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest"
import { loadAuthPolicy, MCP_AUDIENCE } from "../src/auth/auth-policy.js"
import { loadServerConfig } from "../src/config.js"

const ENV = { AUTH_ISSUER: "https://auth.test" }

describe("loadAuthPolicy", () => {
  it("defaults to enforce, the three quiz clients and the issuer plus MCP audiences", () => {
    expect(loadAuthPolicy(ENV)).toEqual({
      issuer: "https://auth.test",
      tokenChecks: "enforce",
      studentClientIds: ["quiz-web"],
      adminClientIds: ["quiz-admin-web", "quiz-admin-mcp"],
      audiences: ["https://auth.test", MCP_AUDIENCE],
      accessAppId: "quiz-web",
      studentRole: "student",
      adminRole: "admin",
    })
  })

  it("requires AUTH_ISSUER", () => {
    expect(() => loadAuthPolicy({})).toThrow("AUTH_ISSUER is required")
    expect(() => loadAuthPolicy({ AUTH_ISSUER: "  " })).toThrow(
      "AUTH_ISSUER is required",
    )
  })

  it("accepts report and refuses any other TOKEN_CHECKS", () => {
    expect(loadAuthPolicy({ ...ENV, TOKEN_CHECKS: "report" }).tokenChecks).toBe(
      "report",
    )
    expect(() => loadAuthPolicy({ ...ENV, TOKEN_CHECKS: "off" })).toThrow(
      'TOKEN_CHECKS must be "report" or "enforce"',
    )
  })

  it("trims lists, drops blanks, and treats compose's empty strings as unset", () => {
    const policy = loadAuthPolicy({
      ...ENV,
      STUDENT_CLIENT_IDS: " quiz-web , quiz-local ,, ",
      ADMIN_CLIENT_IDS: "",
      TOKEN_AUDIENCES: "https://a.test,https://b.test",
      ACCESS_APP_ID: "",
      TOKEN_CHECKS: "",
    })
    expect(policy.studentClientIds).toEqual(["quiz-web", "quiz-local"])
    expect(policy.adminClientIds).toEqual(["quiz-admin-web", "quiz-admin-mcp"])
    expect(policy.audiences).toEqual(["https://a.test", "https://b.test"])
    expect(policy.accessAppId).toBe("quiz-web")
    expect(policy.tokenChecks).toBe("enforce")
  })
})

describe("loadServerConfig auth wiring", () => {
  it("exposes the policy and keeps accessAppId/accessRole in step with it", () => {
    const config = loadServerConfig({
      DATABASE_URL: "postgresql://pp:pw@localhost:5432/pp",
      JWKS_URL: "https://auth.test/jwks",
      MEDIA_SIGNING_SECRET: "secret",
      AUTH_ISSUER: "https://auth.test",
      ACCESS_APP_ID: "quiz-x",
      ACCESS_ROLE: "pupil",
    })
    expect(config.auth.issuer).toBe("https://auth.test")
    expect(config.accessAppId).toBe("quiz-x")
    expect(config.accessRole).toBe("pupil")
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter @pp/server exec vitest run test/auth-policy.test.ts`
Expected: FAIL with `Failed to resolve import "../src/auth/auth-policy.js"`.

- [ ] **Step 3: Implement**

`packages/server/src/auth/auth-policy.ts`:

```ts
import type { Environment } from "@liam-workspace/node-config"

export type TokenCheckMode = "report" | "enforce"

/** Where the quiz MCP gateway is served; its tokens carry this as `aud`. */
export const MCP_AUDIENCE = "https://quiz.icovn.me/mcp"

export interface AuthPolicy {
  /** `iss` must equal this exactly. */
  readonly issuer: string
  /** `report` logs a refusal the four claim checks would make; `enforce` refuses. */
  readonly tokenChecks: TokenCheckMode
  readonly studentClientIds: readonly string[]
  readonly adminClientIds: readonly string[]
  /** A token's `aud` must contain at least one of these. */
  readonly audiences: readonly string[]
  /** The app whose `rolesByApp` entry holds the student and admin roles. */
  readonly accessAppId: string
  readonly studentRole: string
  readonly adminRole: string
}

function text(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? ""

  return trimmed.length > 0 ? trimmed : fallback
}

/**
 * Compose hands the container EMPTY strings for unset variables, so a blank
 * list counts as unset instead of becoming "no client is allowed".
 */
function list(
  value: string | undefined,
  fallback: readonly string[],
): readonly string[] {
  const items = (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)

  return items.length > 0 ? items : fallback
}

export function loadAuthPolicy(env: Environment): AuthPolicy {
  const issuer = env.AUTH_ISSUER?.trim() ?? ""

  if (issuer.length === 0) {
    throw new Error("AUTH_ISSUER is required")
  }

  const mode = text(env.TOKEN_CHECKS, "enforce")

  if (mode !== "report" && mode !== "enforce") {
    throw new Error('TOKEN_CHECKS must be "report" or "enforce"')
  }

  return Object.freeze({
    issuer,
    tokenChecks: mode,
    studentClientIds: list(env.STUDENT_CLIENT_IDS, ["quiz-web"]),
    adminClientIds: list(env.ADMIN_CLIENT_IDS, [
      "quiz-admin-web",
      "quiz-admin-mcp",
    ]),
    audiences: list(env.TOKEN_AUDIENCES, [issuer, MCP_AUDIENCE]),
    // Non-secret: which client_id's grant in the issuer's `rolesByApp` claim
    // controls access. Defaults to this app's own client id at auth.icovn.me.
    accessAppId: text(env.ACCESS_APP_ID, "quiz-web"),
    // Non-secret: the role a user must hold under `accessAppId` to use the
    // learner app. Defaults to the role already granted there today.
    studentRole: text(env.ACCESS_ROLE, "student"),
    adminRole: text(env.ADMIN_ROLE, "admin"),
  })
}
```

`packages/server/src/auth/tokens.ts`:

```ts
export const JWKS_VERIFIER = "JWKS_VERIFIER"
export const AUTH_POLICY = "AUTH_POLICY"
```

`packages/server/src/config.ts`: add `import { loadAuthPolicy, type AuthPolicy } from "./auth/auth-policy.js"`; in `ServerConfig` add `auth: AuthPolicy` after `accessRole`; in `loadServerConfig` add `const auth = loadAuthPolicy(env)` before `return`, and replace the four lines (two comments and `accessAppId: env.ACCESS_APP_ID ?? "quiz-web",` / `accessRole: env.ACCESS_ROLE ?? "student",`) with:

```ts
    accessAppId: auth.accessAppId,
    accessRole: auth.studentRole,
    auth,
```

`packages/server/test/reminders-config.test.ts`: add `AUTH_ISSUER: "https://auth.test",` to `BASE`.

`compose.yml` (under `environment:`, next to `ACCESS_APP_ID`):

```yaml
      # Token fitness (spec 2026-12-01). AUTH_ISSUER must equal the `iss` the
      # issuer stamps on tokens exactly. TOKEN_CHECKS=report logs what would be
      # refused (client id and audience, never the token); enforce refuses.
      AUTH_ISSUER: ${AUTH_ISSUER:-https://auth.icovn.me}
      TOKEN_CHECKS: ${TOKEN_CHECKS:-enforce}
      STUDENT_CLIENT_IDS: ${STUDENT_CLIENT_IDS:-quiz-web}
      ADMIN_CLIENT_IDS: ${ADMIN_CLIENT_IDS:-quiz-admin-web,quiz-admin-mcp}
      TOKEN_AUDIENCES: ${TOKEN_AUDIENCES:-}
      ADMIN_ROLE: ${ADMIN_ROLE:-admin}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/server exec vitest run test/auth-policy.test.ts test/reminders-config.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/auth/auth-policy.ts packages/server/src/auth/tokens.ts packages/server/src/config.ts packages/server/test/auth-policy.test.ts packages/server/test/reminders-config.test.ts compose.yml
git commit -m "feat(server): token-check and role configuration (AUTH_ISSUER, TOKEN_CHECKS, client ids)"
```

---

### Task 4: Pure token policy and `isQuizAdmin`

**Files:**
- Create: `packages/server/src/auth/token-policy.ts`, `packages/server/src/auth/problems.ts`
- Test: `packages/server/test/token-policy.test.ts`

**Interfaces:**
- Consumes: `AuthPolicy` (Task 3); `JwtClaims` from `@liam-workspace/node-auth-server` (`sub, email, rolesByApp, clientId, isAdmin, isServiceAccount`); `ProblemException` from `../attempts/problem.exception.js`.
- Produces (all exported from `src/auth/token-policy.ts`):
  - `type RouteKind = "student" | "admin"`
  - `type TokenRefusal = "issuer" | "expiry" | "audience" | "client"`
  - `interface TokenFacts { readonly iss: string | null; readonly aud: readonly string[]; readonly exp: number | null }`
  - `interface AuthedRequest { headers: Record<string, string | undefined>; claims?: JwtClaims }`
  - `readTokenFacts(authorization: string | undefined): TokenFacts` (reads the payload segment of a token whose signature is ALREADY verified; never throws)
  - `tokenRefusals(input: { facts: TokenFacts; clientId: string | null; kind: RouteKind; policy: AuthPolicy; nowSeconds: number }): TokenRefusal[]`
  - `isQuizAdmin(claims: JwtClaims, policy: Pick<AuthPolicy, "accessAppId" | "adminRole">): boolean`
  - `hasStudentRole(claims: JwtClaims, policy: Pick<AuthPolicy, "accessAppId" | "studentRole">): boolean`
  - `applyTokenChecks(request: AuthedRequest, kind: RouteKind, policy: AuthPolicy, nowSeconds?: number): JwtClaims` (throws `ProblemException`; in `report` mode logs and returns)
- `src/auth/problems.ts` exports `invalidTokenError()` (401 `invalid_token`), `wrongClientError()` (403 `wrong_client`), `serviceTokenRefusedError()` (403 `service_token_refused`), `roleNotGrantedError()` (403 `role_not_granted`), `adminRequiredError()` (403 `admin_required`), each returning a `ProblemException`.

- [ ] **Step 1: Write the failing test**

```ts
import "reflect-metadata"
import { Logger } from "@nestjs/common"
import type { JwtClaims } from "@liam-workspace/node-auth-server"
import { afterEach, describe, expect, it, vi } from "vitest"
import { loadAuthPolicy } from "../src/auth/auth-policy.js"
import {
  applyTokenChecks,
  hasStudentRole,
  isQuizAdmin,
  readTokenFacts,
  tokenRefusals,
} from "../src/auth/token-policy.js"

const policy = loadAuthPolicy({ AUTH_ISSUER: "https://auth.test" })
const NOW = 1_000_000

function token(payload: unknown): string {
  const part = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url")

  return `Bearer ${part({ alg: "RS256", kid: "k" })}.${part(payload)}.sig`
}

function claims(overrides: Partial<JwtClaims> = {}): JwtClaims {
  return {
    sub: "s",
    email: "a@b.c",
    roles: [],
    rolesByApp: {},
    scopes: [],
    clientId: "quiz-web",
    tenant: null,
    isAdmin: false,
    isServiceAccount: false,
    ...overrides,
  }
}

describe("readTokenFacts", () => {
  it("reads iss, exp and a string aud", () => {
    expect(
      readTokenFacts(token({ iss: "i", aud: "a", exp: 5 })),
    ).toEqual({ iss: "i", aud: ["a"], exp: 5 })
  })

  it("reads an array aud and drops non-strings", () => {
    expect(readTokenFacts(token({ aud: ["a", 7, "b"] })).aud).toEqual([
      "a",
      "b",
    ])
  })

  it.each([
    undefined,
    "",
    "Bearer",
    "Bearer a.b",
    "Bearer a.!!!.c",
    `Bearer a.${Buffer.from("[1]").toString("base64url")}.c`,
    `Bearer a.${Buffer.from("not json").toString("base64url")}.c`,
  ])("never throws and reads nothing from %j", (header) => {
    expect(readTokenFacts(header)).toEqual({ iss: null, aud: [], exp: null })
  })
})

describe("tokenRefusals", () => {
  const good = { iss: "https://auth.test", aud: ["https://auth.test"], exp: NOW + 60 }
  const run = (
    facts: Partial<typeof good> & { aud?: string[] },
    clientId: string | null,
    kind: "student" | "admin",
  ) =>
    tokenRefusals({
      facts: { ...good, ...facts },
      clientId,
      kind,
      policy,
      nowSeconds: NOW,
    })

  it("accepts a student token on a student route and an admin token on an admin route", () => {
    expect(run({}, "quiz-web", "student")).toEqual([])
    expect(run({}, "quiz-admin-web", "admin")).toEqual([])
    expect(run({}, "quiz-admin-mcp", "admin")).toEqual([])
  })

  it("accepts the MCP audience", () => {
    expect(
      run({ aud: ["https://quiz.icovn.me/mcp"] }, "quiz-admin-mcp", "admin"),
    ).toEqual([])
  })

  it("refuses a wrong issuer, a missing or past exp, a foreign audience", () => {
    expect(run({ iss: "https://evil.test" }, "quiz-web", "student")).toEqual([
      "issuer",
    ])
    expect(run({ exp: null as never }, "quiz-web", "student")).toEqual([
      "expiry",
    ])
    expect(run({ exp: NOW }, "quiz-web", "student")).toEqual(["expiry"])
    expect(run({ aud: [] }, "quiz-web", "student")).toEqual(["audience"])
    expect(run({ aud: ["https://other.test"] }, "quiz-web", "student")).toEqual(
      ["audience"],
    )
  })

  it("refuses an MCP or admin-web client on a student route and quiz-web on an admin route", () => {
    expect(run({}, "quiz-admin-mcp", "student")).toEqual(["client"])
    expect(run({}, "quiz-admin-web", "student")).toEqual(["client"])
    expect(run({}, "quiz-web", "admin")).toEqual(["client"])
    expect(run({}, null, "admin")).toEqual(["client"])
  })

  it("reports every failing check", () => {
    expect(run({ iss: "x", aud: [] }, "other", "student")).toEqual([
      "issuer",
      "audience",
      "client",
    ])
  })
})

describe("roles", () => {
  it("isQuizAdmin: quiz-web admin role or the global admin, nothing else", () => {
    expect(isQuizAdmin(claims({ rolesByApp: { "quiz-web": ["admin"] } }), policy)).toBe(true)
    expect(isQuizAdmin(claims({ isAdmin: true }), policy)).toBe(true)
    expect(isQuizAdmin(claims({ rolesByApp: { "quiz-web": ["student"] } }), policy)).toBe(false)
    expect(isQuizAdmin(claims({ rolesByApp: { other: ["admin"] } }), policy)).toBe(false)
  })

  it("fails closed when rolesByApp is missing at runtime", () => {
    const broken = { ...claims(), rolesByApp: undefined } as unknown as JwtClaims
    expect(isQuizAdmin(broken, policy)).toBe(false)
    expect(hasStudentRole(broken, policy)).toBe(false)
  })

  it("hasStudentRole needs student under quiz-web, not under another app", () => {
    expect(hasStudentRole(claims({ rolesByApp: { "quiz-web": ["student"] } }), policy)).toBe(true)
    expect(hasStudentRole(claims({ rolesByApp: { other: ["student"] } }), policy)).toBe(false)
    expect(hasStudentRole(claims({ rolesByApp: { "quiz-web": ["admin"] } }), policy)).toBe(false)
  })
})

describe("applyTokenChecks", () => {
  afterEach(() => vi.restoreAllMocks())
  const bearer = token({ iss: "https://evil.test", aud: ["x"], exp: NOW + 60 })
  const request = (clientId: string | null) => ({
    headers: { authorization: bearer },
    claims: claims({ clientId }),
  })

  it("enforce: a bad issuer is a 401 and a wrong client alone is a 403", () => {
    expect(() => applyTokenChecks(request("quiz-web"), "student", policy, NOW)).toThrowError(
      expect.objectContaining({ status: 401 }),
    )
    const clientOnly = {
      headers: { authorization: token({ iss: "https://auth.test", aud: "https://auth.test", exp: NOW + 60 }) },
      claims: claims({ clientId: "quiz-admin-mcp" }),
    }
    expect(() => applyTokenChecks(clientOnly, "student", policy, NOW)).toThrowError(
      expect.objectContaining({ status: 403 }),
    )
  })

  it("fails closed when no claims were attached (JwksGuard did not run)", () => {
    expect(() =>
      applyTokenChecks({ headers: { authorization: bearer } }, "student", policy, NOW),
    ).toThrowError(expect.objectContaining({ status: 401 }))
  })

  it("report: admits, and logs client id and audience but never the token", () => {
    const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined)
    const reportPolicy = { ...policy, tokenChecks: "report" as const }

    expect(applyTokenChecks(request("quiz-admin-mcp"), "student", reportPolicy, NOW)).toBeDefined()

    const line = String(warn.mock.calls[0]?.[0])
    expect(line).toContain("client_id=quiz-admin-mcp")
    expect(line).toContain("aud=x")
    expect(line).not.toContain(bearer.slice(7))
    expect(line).not.toContain("Bearer")
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/server exec vitest run test/token-policy.test.ts`
Expected: FAIL with `Failed to resolve import "../src/auth/token-policy.js"`.

- [ ] **Step 3: Implement**

`packages/server/src/auth/problems.ts`:

```ts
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
```

`packages/server/src/auth/token-policy.ts`:

```ts
import type { JwtClaims } from "@liam-workspace/node-auth-server"
import { Logger } from "@nestjs/common"
import type { AuthPolicy } from "./auth-policy.js"
import { invalidTokenError, wrongClientError } from "./problems.js"

export type RouteKind = "student" | "admin"
export type TokenRefusal = "issuer" | "expiry" | "audience" | "client"

export interface TokenFacts {
  readonly iss: string | null
  readonly aud: readonly string[]
  readonly exp: number | null
}

export interface AuthedRequest {
  headers: Record<string, string | undefined>
  claims?: JwtClaims
}

const logger = new Logger("TokenChecks")
const NO_FACTS: TokenFacts = { iss: null, aud: [], exp: null }

function audiencesOf(value: unknown): string[] {
  if (typeof value === "string") {
    return [value]
  }

  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : []
}

/**
 * `@liam-workspace/node-auth-server` verifies the signature and an expired
 * `exp`, but its `JwtClaims` carries no `iss`, `aud` or `exp`. They are read
 * here from the payload segment of a token the verifier has ALREADY accepted,
 * so nothing in it is trusted before the signature is. Never throws: a header
 * that is not a bearer token, or a payload that is not a JSON object, reads
 * as "no facts", which every check below then refuses.
 */
export function readTokenFacts(authorization: string | undefined): TokenFacts {
  if (!authorization?.startsWith("Bearer ")) {
    return NO_FACTS
  }

  const segment = authorization.slice(7).split(".")[1]

  if (!segment) {
    return NO_FACTS
  }

  try {
    const payload: unknown = JSON.parse(
      Buffer.from(segment, "base64url").toString("utf8"),
    )

    if (typeof payload !== "object" || payload === null) {
      return NO_FACTS
    }

    const { iss, aud, exp } = payload as Record<string, unknown>

    return {
      iss: typeof iss === "string" ? iss : null,
      aud: audiencesOf(aud),
      exp: typeof exp === "number" && Number.isFinite(exp) ? exp : null,
    }
  } catch {
    return NO_FACTS
  }
}

export function tokenRefusals(input: {
  facts: TokenFacts
  clientId: string | null
  kind: RouteKind
  policy: AuthPolicy
  nowSeconds: number
}): TokenRefusal[] {
  const { facts, clientId, kind, policy, nowSeconds } = input
  const refusals: TokenRefusal[] = []
  const allowedClients =
    kind === "student" ? policy.studentClientIds : policy.adminClientIds

  if (facts.iss !== policy.issuer) {
    refusals.push("issuer")
  }

  if (facts.exp === null || facts.exp <= nowSeconds) {
    refusals.push("expiry")
  }

  if (!facts.aud.some((audience) => policy.audiences.includes(audience))) {
    refusals.push("audience")
  }

  if (clientId === null || !allowedClients.includes(clientId)) {
    refusals.push("client")
  }

  return refusals
}

function rolesFor(claims: JwtClaims, appId: string): readonly string[] {
  // Typed non-optional upstream, but a token may omit `roles` at runtime and
  // that must fail closed (403), not throw.
  const rolesByApp = claims.rolesByApp as
    | Partial<Record<string, string[]>>
    | undefined

  return rolesByApp?.[appId] ?? []
}

/**
 * The one definition of "is a quiz admin": the `admin` role under
 * `rolesByApp[quiz-web]`, or the global admin role. Used by `AdminGuard` and
 * `GET /api/me`, so the two can never disagree.
 */
export function isQuizAdmin(
  claims: JwtClaims,
  policy: Pick<AuthPolicy, "accessAppId" | "adminRole">,
): boolean {
  return (
    claims.isAdmin === true ||
    rolesFor(claims, policy.accessAppId).includes(policy.adminRole)
  )
}

export function hasStudentRole(
  claims: JwtClaims,
  policy: Pick<AuthPolicy, "accessAppId" | "studentRole">,
): boolean {
  return rolesFor(claims, policy.accessAppId).includes(policy.studentRole)
}

/**
 * Applies the four claim checks to a request `JwksGuard` has already
 * authenticated. `enforce` throws (401 when the token itself is unfit, 403
 * `wrong_client` when only its client is); `report` logs the client id and
 * audience that WOULD have been refused and admits. The token is never logged.
 */
export function applyTokenChecks(
  request: AuthedRequest,
  kind: RouteKind,
  policy: AuthPolicy,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): JwtClaims {
  const { claims } = request

  if (!claims) {
    // JwksGuard must run first. Without claims there is nothing to check, so refuse.
    throw invalidTokenError()
  }

  const facts = readTokenFacts(request.headers.authorization)
  const refusals = tokenRefusals({
    facts,
    clientId: claims.clientId,
    kind,
    policy,
    nowSeconds,
  })

  if (refusals.length === 0) {
    return claims
  }

  if (policy.tokenChecks === "report") {
    logger.warn(
      `would refuse a ${kind} request (${refusals.join(",")}): client_id=${claims.clientId ?? "none"} aud=${facts.aud.join("|") || "none"} iss=${facts.iss ?? "none"}`,
    )

    return claims
  }

  if (refusals.some((refusal) => refusal !== "client")) {
    throw invalidTokenError()
  }

  throw wrongClientError()
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/server exec vitest run test/token-policy.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/auth/token-policy.ts packages/server/src/auth/problems.ts packages/server/test/token-policy.test.ts
git commit -m "feat(server): pure token-fitness checks and isQuizAdmin"
```

---

### Task 5: Token factory and test app speak the new claims

**Files:**
- Modify: `packages/server/test/helpers/token.ts`, `packages/server/test/helpers/app.ts`
- Test: existing suites must stay green (this task only adds claims and env)

**Interfaces:**
- Produces from `test/helpers/token.ts`: `const TEST_ISSUER = "https://auth.test"`; `interface MintOptions { sub: string; email: string; isAdmin?: boolean; rolesByApp?: Record<string, string[]>; clientId?: string | null; issuer?: string; audience?: string | string[] | null; expiresAt?: string | number | null; serviceAccount?: boolean }`; `TokenFactory.mint(options: MintOptions): Promise<string>`. Defaults: `clientId` is `"quiz-admin-web"` when `isAdmin` is true, else `"quiz-web"`; `issuer` and `audience` are `TEST_ISSUER`; `expiresAt` is `"5m"`; `null` omits `client_id` / `aud` / `exp`.
- `createTestApp(options)` gains `tokenChecks?: "report" | "enforce"` (default `"enforce"`) and sets `process.env.AUTH_ISSUER` and `process.env.TOKEN_CHECKS` before compiling; `TestApp.mint(claims: MintOptions)`.

- [ ] **Step 1: Replace `test/helpers/token.ts`**

```ts
import { exportJWK, generateKeyPair, SignJWT } from "jose"

/** The `iss` and default `aud` every harness token carries; `app.ts` sets AUTH_ISSUER to it. */
export const TEST_ISSUER = "https://auth.test"

/**
 * Mirrors config.ts's defaults (`accessAppId: "quiz-web"`, `studentRole:
 * "student"`) so a `mint()` call with no `rolesByApp` override already carries
 * the grant every learner route requires.
 */
const DEFAULT_ROLES_BY_APP: Record<string, string[]> = {
  "quiz-web": ["student"],
}

export interface MintOptions {
  sub: string
  email: string
  /** The global admin claim (`payload.isAdmin`). */
  isAdmin?: boolean
  /**
   * Issuer `roles` claim as the app receives it: a map keyed by client_id
   * (parsed into `claims.rolesByApp`). Override with `{}` to exercise the
   * "no role" path.
   */
  rolesByApp?: Record<string, string[]>
  /**
   * The signing client (`client_id`). Defaults to `quiz-admin-web` for an
   * `isAdmin` token (the common use is calling /api/admin/*) and `quiz-web`
   * otherwise. A test that sends an admin token to a STUDENT route passes
   * `clientId: "quiz-web"`. `null` omits the claim.
   */
  clientId?: string | null
  issuer?: string
  /** `null` omits `aud`. */
  audience?: string | string[] | null
  /** A jose time spec ("5m"), epoch seconds, or `null` to omit `exp`. */
  expiresAt?: string | number | null
  /** Adds `type: "service_account"`. */
  serviceAccount?: boolean
}

export interface TokenFactory {
  readonly fetchFn: typeof fetch
  mint(options: MintOptions): Promise<string>
}

export async function createTokenFactory(): Promise<TokenFactory> {
  const { publicKey, privateKey } = await generateKeyPair("RS256", {
    extractable: true,
  })
  const jwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "RS256" }

  const fetchFn = (() =>
    Promise.resolve(
      new Response(JSON.stringify({ keys: [jwk] }), {
        headers: { "content-type": "application/json" },
      }),
    )) as unknown as typeof fetch

  return {
    fetchFn,
    mint({
      sub,
      email,
      isAdmin = false,
      rolesByApp = DEFAULT_ROLES_BY_APP,
      clientId = isAdmin ? "quiz-admin-web" : "quiz-web",
      issuer = TEST_ISSUER,
      audience = TEST_ISSUER,
      expiresAt = "5m",
      serviceAccount = false,
    }) {
      // `roles` carries the app-scoped map (-> `claims.rolesByApp`), so
      // `isAdmin` is signalled through the separate top-level `isAdmin`
      // claim node-auth-server's parser also honours.
      const jwt = new SignJWT({
        email,
        roles: rolesByApp,
        isAdmin,
        ...(clientId === null ? {} : { client_id: clientId }),
        ...(serviceAccount ? { type: "service_account" } : {}),
      })
        .setProtectedHeader({ alg: "RS256", kid: "test-key" })
        .setSubject(sub)
        .setIssuedAt()
        .setIssuer(issuer)

      if (audience !== null) {
        jwt.setAudience(audience)
      }

      if (expiresAt !== null) {
        jwt.setExpirationTime(expiresAt)
      }

      return jwt.sign(privateKey)
    },
  }
}
```

- [ ] **Step 2: Edit `test/helpers/app.ts`**

1. Change the import to `import { createTokenFactory, TEST_ISSUER, type MintOptions } from "./token.js"`.
2. Replace the whole `mint(claims: {...}): Promise<string>` member of `TestApp` with `mint(claims: MintOptions): Promise<string>`.
3. Add `tokenChecks?: "report" | "enforce"` to the `options` type of `createTestApp`.
4. After the `process.env.MEDIA_SIGNING_SECRET = "test-media-signing-secret"` line add:

```ts
  // Read by AuthModule's AUTH_POLICY factory at compile time, so each app
  // built here gets its own mode. Tokens from token.ts carry this issuer.
  process.env.AUTH_ISSUER = TEST_ISSUER
  process.env.TOKEN_CHECKS = options.tokenChecks ?? "enforce"
```

- [ ] **Step 3: Verify nothing regressed**

Run: `pnpm --filter @pp/server exec tsc --noEmit` then `pnpm --filter @pp/server exec vitest run test/session.e2e.test.ts`
Expected: typecheck clean; the session suite still passes (the guard still ignores the new claims; they are inert until Task 6).

- [ ] **Step 4: Commit**

```bash
git add packages/server/test/helpers/token.ts packages/server/test/helpers/app.ts
git commit -m "test(server): token factory carries iss, aud, exp, client_id and service-account variants"
```

---

### Task 6: Guards: `StudentGuard`, new `AdminGuard`, service-token refusal

**Files:**
- Create: `packages/server/src/auth/student.guard.ts`, `packages/server/src/auth/public-route.decorator.ts`
- Modify: `packages/server/src/auth/auth.module.ts`, `jwks.guard.ts`, `admin.guard.ts`
- Test: `packages/server/test/auth.e2e.test.ts`

**Interfaces:**
- Consumes: `AUTH_POLICY`, `AuthPolicy`, `applyTokenChecks`, `hasStudentRole`, `isQuizAdmin`, `AuthedRequest`, problems (Tasks 3-4).
- Produces: `@Injectable() class StudentGuard` and `AdminGuard` (both `CanActivate`, both must run AFTER `JwksGuard`); `PUBLIC_ROUTE = "quiz:public-route"` and `PublicRoute(reason: string): ClassDecorator & MethodDecorator`; `AuthModule` exports `JWKS_VERIFIER` and `AUTH_POLICY`; `JwksGuard` refuses `isServiceAccount` tokens with 403 `service_token_refused` in every mode.

- [ ] **Step 1: Write the failing tests** (edit `test/auth.e2e.test.ts`)

Add imports `import { StudentGuard } from "../src/auth/student.guard.js"` and `import { TEST_ISSUER } from "./helpers/token.js"` (extend the existing token import). Add two probe controllers after `AdminProbeController`:

```ts
@Controller("student-probe")
@UseGuards(JwksGuard, StudentGuard)
class StudentProbeController {
  @Get()
  get() {
    return { ok: true }
  }
}

/** A guard used WITHOUT JwksGuard in front of it: must fail closed. */
@Controller("headless-probe")
@UseGuards(StudentGuard)
class HeadlessProbeController {
  @Get()
  get() {
    return { ok: true }
  }
}
```

In `beforeAll`, before `Test.createTestingModule`, add `process.env.AUTH_ISSUER = TEST_ISSUER` and `process.env.TOKEN_CHECKS = "enforce"`; set `controllers: [AuthProbeController, AdminProbeController, StudentProbeController, HeadlessProbeController]` and `providers: [JwksGuard, AdminGuard, StudentGuard]`. Append these tests inside the `describe`:

```ts
  async function status(path: string, token?: string): Promise<number> {
    const call = request(app!.getHttpServer() as App).get(path)

    return (token ? call.set("Authorization", `Bearer ${token}`) : call).then(
      (res) => res.status,
    )
  }

  it("StudentGuard admits a quiz-web student token", async () => {
    const token = await tokens!.mint({ sub: "s1", email: "s@example.com" })
    expect(await status("/api/student-probe", token)).toBe(200)
  })

  it("StudentGuard refuses a token without the student role on EVERY request", async () => {
    const token = await tokens!.mint({ sub: "s1", email: "s@example.com", rolesByApp: {} })
    expect(await status("/api/student-probe", token)).toBe(403)
  })

  it("StudentGuard refuses an MCP-client token (wrong client) with 403", async () => {
    const token = await tokens!.mint({
      sub: "s1",
      email: "s@example.com",
      clientId: "quiz-admin-mcp",
    })
    expect(await status("/api/student-probe", token)).toBe(403)
  })

  it("JwksGuard refuses a service-account token, even though its signature is valid", async () => {
    const token = await tokens!.mint({
      sub: "svc",
      email: "svc@example.com",
      serviceAccount: true,
      expiresAt: null,
    })
    expect(await status("/api/auth-probe", token)).toBe(403)
  })

  it("a role guard with no JwksGuard before it fails closed with 401", async () => {
    const token = await tokens!.mint({ sub: "s1", email: "s@example.com" })
    expect(await status("/api/headless-probe", token)).toBe(401)
  })

  it("AdminGuard refuses a quiz-web client even when the admin claim is present", async () => {
    const token = await tokens!.mint({
      sub: "a1",
      email: "a@example.com",
      isAdmin: true,
      clientId: "quiz-web",
    })
    expect(await status("/api/admin-probe", token)).toBe(403)
  })

  it("AdminGuard admits the admin role under rolesByApp[quiz-web] from an admin client", async () => {
    const token = await tokens!.mint({
      sub: "a1",
      email: "a@example.com",
      rolesByApp: { "quiz-web": ["admin"] },
      clientId: "quiz-admin-mcp",
    })
    expect(await status("/api/admin-probe", token)).toBe(200)
  })
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/server exec vitest run test/auth.e2e.test.ts`
Expected: FAIL with `Failed to resolve import "../src/auth/student.guard.js"`.

- [ ] **Step 3: Implement**

`src/auth/student.guard.ts`:

```ts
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
```

`src/auth/admin.guard.ts` (replace the file):

```ts
import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from "@nestjs/common"
import type { AuthPolicy } from "./auth-policy.js"
import { adminRequiredError } from "./problems.js"
import {
  applyTokenChecks,
  isQuizAdmin,
  type AuthedRequest,
} from "./token-policy.js"
import { AUTH_POLICY } from "./tokens.js"

/**
 * Admin routes: the token must be for an admin client (`quiz-admin-web` or
 * `quiz-admin-mcp`) and hold the quiz admin role (`isQuizAdmin`). Must run
 * after `JwksGuard`.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(AUTH_POLICY) private readonly policy: AuthPolicy) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthedRequest>()
    const claims = applyTokenChecks(request, "admin", this.policy)

    if (!isQuizAdmin(claims, this.policy)) {
      throw adminRequiredError()
    }

    return true
  }
}
```

`src/auth/jwks.guard.ts`: delete the local `invalidTokenError` function and its doc comment, add `import { invalidTokenError, serviceTokenRefusedError } from "./problems.js"`, drop the now-unused `HttpStatus` and `ProblemException` imports, and after the `if (!claims.sub)` block add:

```ts
    // The quiz never mints or accepts service-account tokens, in either
    // TOKEN_CHECKS mode: they carry no `exp`, so a leaked one never expires.
    if (claims.isServiceAccount) {
      throw serviceTokenRefusedError()
    }
```

`src/auth/public-route.decorator.ts`:

```ts
import { SetMetadata } from "@nestjs/common"

export const PUBLIC_ROUTE = "quiz:public-route"

/**
 * Declares that a controller or handler is deliberately served without a
 * bearer-token guard, and why. The route inventory test treats this as a
 * guard decision; a route with neither this nor Student/AdminGuard fails it.
 */
export const PublicRoute = (reason: string) => SetMetadata(PUBLIC_ROUTE, reason)
```

`src/auth/auth.module.ts`:

```ts
import { Global, Module } from "@nestjs/common"
import { createJwksVerifier } from "@liam-workspace/node-auth-server"
import { nodeEnvironment } from "@liam-workspace/node-config"
import { loadServerConfig } from "../config.js"
import { loadAuthPolicy } from "./auth-policy.js"
import { AUTH_POLICY, JWKS_VERIFIER } from "./tokens.js"

@Global()
@Module({
  providers: [
    {
      provide: JWKS_VERIFIER,
      useFactory: () =>
        createJwksVerifier({ jwksUrl: loadServerConfig().jwksUrl }),
    },
    {
      // Only the auth variables, so a module test that imports AuthModule
      // does not also need DATABASE_URL and the media secret.
      provide: AUTH_POLICY,
      useFactory: () => loadAuthPolicy(nodeEnvironment()),
    },
  ],
  exports: [JWKS_VERIFIER, AUTH_POLICY],
})
export class AuthModule {}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/server exec vitest run test/auth.e2e.test.ts test/token-policy.test.ts`
Expected: PASS. (The pre-existing probe tests keep passing: their admin token defaults to `quiz-admin-web`.)

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/auth packages/server/test/auth.e2e.test.ts
git commit -m "feat(server): StudentGuard, client-aware AdminGuard, service-token refusal"
```

---

### Task 7: Put the guards on every route; keep the existing suites green

**Files:**
- Modify (add `import { StudentGuard } from "../auth/student.guard.js"` and change `@UseGuards(JwksGuard)` to `@UseGuards(JwksGuard, StudentGuard)`): `src/catalog/catalog.controller.ts`, `src/attempts/attempts.controller.ts`, `src/attempts/results.controller.ts`, `src/attempts/offline-sync.controller.ts`, `src/responses/single-response.controller.ts`, `src/responses/response-snapshot.controller.ts`, `src/reminders/reminders.controller.ts`, `src/session/session.controller.ts`
- Modify: `src/media/media.controller.ts` (add `@PublicRoute("signed media URL; the cap is enforced by the sig and exp query parameters")` above `@Controller("media")`), `src/health/health.controller.ts` (add `@PublicRoute("container health check")`)
- Modify tests: `test/session.e2e.test.ts` (and any suite the full run shows failing, see Step 3)

**Interfaces:**
- Consumes: `StudentGuard`, `PublicRoute` (Task 6).
- Produces: every learner route runs `JwksGuard, StudentGuard`; admin controllers already run `JwksGuard, AdminGuard`.

- [ ] **Step 1: Make the guard edits above, then confirm nothing is left on the bare guard**

Run: `grep -rn "UseGuards(JwksGuard)" packages/server/src`
Expected: no output.

- [ ] **Step 2: Fix the one test that sends an admin token to a student route**

In `test/session.e2e.test.ts`, test "reports isAdmin from the token, not the database", change the token minted for `/api/me` so it is signed by the learner client:

```ts
    const admin = await a.mint({
      sub,
      email: EMAIL,
      isAdmin: true,
      clientId: "quiz-web",
    })
```

- [ ] **Step 3: Run the whole server suite and fix the rest by one rule**

Run: `pnpm --filter @pp/server test`
Expected: PASS after the rule below. Rule: a test that fails with 403 `wrong_client` was sending an `isAdmin: true` token (default client `quiz-admin-web`) to a **student** route; give that `mint` call `clientId: "quiz-web"`, or mint a second plain token for the student call. A test that sends a student token to an admin route and expects 403 still passes (now `wrong_client`). Do not weaken a guard to make a test pass.

- [ ] **Step 4: Commit**

```bash
git add packages/server/src packages/server/test
git commit -m "feat(server): StudentGuard on every learner route; public routes declared"
```

---

### Task 8: Token-check and role matrix end to end

**Files:**
- Test: `packages/server/test/token-checks.e2e.test.ts`

**Interfaces:**
- Consumes: `createTestApp({ tokenChecks })`, `MintOptions` (Task 5), guards (Tasks 6-7). Uses `POST /api/session` (201 means admitted; unique `sub` per call) as the learner probe and `GET /api/admin/overview` as the admin probe.

- [ ] **Step 1: Write the tests**

```ts
import { Logger } from "@nestjs/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { createTestApp, type TestApp } from "./helpers/app.js"
import type { MintOptions } from "./helpers/token.js"

const EMAIL = "tom@example.com"
let counter = 0
const sub = () => `token-checks-${(counter += 1)}`

type Overrides = Partial<MintOptions>

/** Boots one app in `mode` and returns probes that assert the status themselves. */
function harness(mode: "enforce" | "report") {
  let app: TestApp | undefined = undefined

  beforeAll(async () => {
    app = await createTestApp({ tokenChecks: mode })
  })
  afterAll(async () => {
    await app?.close()
  })
  afterEach(() => vi.restoreAllMocks())

  const http = () => app!.http.getHttpServer() as App

  return {
    app: () => app!,
    http,
    /** POST /api/session with a minted token, or a raw Authorization header. */
    async student(status: number, overrides: Overrides = {}, rawHeader?: string) {
      const token = await app!.mint({ sub: sub(), email: EMAIL, ...overrides })

      return request(http())
        .post("/api/session")
        .set("Authorization", rawHeader ?? `Bearer ${token}`)
        .expect(status)
    },
    /** GET /api/admin/overview; an isAdmin token by default (client quiz-admin-web). */
    async admin(status: number, overrides: Overrides = {}) {
      const token = await app!.mint({ sub: sub(), email: EMAIL, isAdmin: true, ...overrides })

      return request(http())
        .get("/api/admin/overview")
        .set("Authorization", `Bearer ${token}`)
        .expect(status)
    },
  }
}

describe("token checks: enforce", () => {
  const h = harness("enforce")

  it("admits a well-formed learner token", async () => {
    await h.student(201)
  })

  it("admits an array aud that contains a valid audience", async () => {
    await h.student(201, { audience: ["https://other.test", "https://auth.test"] })
  })

  it.each([
    ["a wrong issuer", { issuer: "https://evil.test" }, 401],
    ["no exp", { expiresAt: null }, 401],
    ["an expired token", { expiresAt: Math.floor(Date.now() / 1000) - 60 }, 401],
    ["a wrong audience", { audience: "https://other.test" }, 401],
    ["no audience", { audience: null }, 401],
    ["the admin-web client", { clientId: "quiz-admin-web" }, 403],
    ["the MCP client (an MCP token on a learner route)", { clientId: "quiz-admin-mcp", audience: "https://quiz.icovn.me/mcp" }, 403],
    ["no client_id", { clientId: null }, 403],
    ["no student role", { rolesByApp: {} }, 403],
    ["the student role under another app only", { rolesByApp: { other: ["student"] } }, 403],
    ["a service-account token", { serviceAccount: true, expiresAt: null }, 403],
  ] as Array<[string, Overrides, number]>)(
    "refuses a learner request with %s",
    async (_name, overrides, status) => {
      await h.student(status, overrides)
    },
  )

  it.each(["Bearer", "Bearer a.b", "Bearer a.!!!.c", "Basic abc"])(
    "answers a malformed Authorization header %j with 401, not 500",
    async (header) => {
      await h.student(401, {}, header)
    },
  )

  it("re-checks the student role on every request, not only at POST /session", async () => {
    const subject = sub()
    const granted = await h.app().mint({ sub: subject, email: EMAIL })
    const revoked = await h.app().mint({ sub: subject, email: EMAIL, rolesByApp: {} })

    await request(h.http()).post("/api/session").set("Authorization", `Bearer ${granted}`).expect(201)
    await request(h.http()).get("/api/me").set("Authorization", `Bearer ${granted}`).expect(200)
    await request(h.http()).get("/api/me").set("Authorization", `Bearer ${revoked}`).expect(403)
  })

  it("admits the quiz admin role from rolesByApp, and a global admin, on admin routes", async () => {
    await h.admin(200, { isAdmin: false, rolesByApp: { "quiz-web": ["admin"] }, clientId: "quiz-admin-web" })
    await h.admin(200, { clientId: "quiz-admin-mcp" })
  })

  it.each([
    ["the learner client even with the admin claim", { clientId: "quiz-web" }, 403],
    ["a student-only account", { isAdmin: false }, 403],
    ["an admin client but no role", { isAdmin: false, rolesByApp: {} }, 403],
    ["a wrong issuer", { issuer: "https://evil.test" }, 401],
    ["no exp", { expiresAt: null }, 401],
  ] as Array<[string, Overrides, number]>)(
    "refuses an admin request with %s",
    async (_name, overrides, status) => {
      await h.admin(status, overrides)
    },
  )
})

describe("token checks: report", () => {
  const h = harness("report")

  it("admits what enforce would refuse on the four claim checks, logging client id and audience but never the token", async () => {
    const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined)
    const token = await h.app().mint({
      sub: sub(),
      email: EMAIL,
      clientId: "quiz-admin-mcp",
      issuer: "https://evil.test",
      audience: "https://elsewhere.test",
    })

    await request(h.http()).post("/api/session").set("Authorization", `Bearer ${token}`).expect(201)

    const lines = warn.mock.calls.map((call) => String(call[0]))
    expect(
      lines.some((line) => line.includes("client_id=quiz-admin-mcp") && line.includes("aud=https://elsewhere.test")),
    ).toBe(true)
    expect(lines.join("\n")).not.toContain(token)
  })

  it("still enforces roles and service-token refusal in report mode", async () => {
    await h.student(403, { rolesByApp: {} })
    await h.student(403, { serviceAccount: true, expiresAt: null })
    await h.admin(403, { isAdmin: false })
  })
})
```

- [ ] **Step 2: Run to verify**

Run: `pnpm --filter @pp/server exec vitest run test/token-checks.e2e.test.ts`
Expected: PASS (Tasks 6-7 already implement the behaviour; a failing row reads like `expected 201 to be 403`, which means a guard is missing: fix the guard, not the test). To see red first, run this file before Task 7 Step 1: the learner routes then admit the wrong-client and no-role cases.

- [ ] **Step 3: Commit**

```bash
git add packages/server/test/token-checks.e2e.test.ts
git commit -m "test(server): token-check and role matrix in enforce and report modes"
```

---

### Task 9: Route inventory test

**Files:**
- Test: `packages/server/test/route-inventory.e2e.test.ts`

**Interfaces:**
- Consumes: `createTestApp`, `StudentGuard`/`AdminGuard`/`JwksGuard` class names, `PUBLIC_ROUTE` (Task 6). Enumerates every controller registered in the Nest app through `ModulesContainer`, so a controller added later is found without editing this test.

- [ ] **Step 1: Write the test**

```ts
import "reflect-metadata"
import { ModulesContainer } from "@nestjs/core"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PUBLIC_ROUTE } from "../src/auth/public-route.decorator.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

// Nest's own metadata keys (`@nestjs/common/constants`): the route verb, its
// path, and the guard list set by @UseGuards.
const GUARDS_METADATA = "__guards__"
const PATH_METADATA = "path"
const METHOD_METADATA = "method"

type Decision = "student" | "admin" | "public" | "none"

interface RouteDecision {
  route: string
  decision: Decision
  guards: string[]
}

function joinPath(...parts: Array<string | string[] | undefined>): string {
  return parts
    .map((part) => (Array.isArray(part) ? part[0] : part) ?? "")
    .map((part) => part.replace(/^\/+|\/+$/g, ""))
    .filter((part) => part.length > 0)
    .join("/")
}

function guardNames(target: object): string[] {
  const guards = (Reflect.getMetadata(GUARDS_METADATA, target) ?? []) as Array<{
    name: string
  }>

  return guards.map((guard) => guard.name)
}

function decide(guards: string[], isPublic: boolean): Decision {
  if (guards.includes("AdminGuard")) {
    return "admin"
  }

  if (guards.includes("StudentGuard")) {
    return "student"
  }

  return isPublic ? "public" : "none"
}

function inventory(app: TestApp): RouteDecision[] {
  const routes: RouteDecision[] = []

  for (const module of app.http.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as (new () => object) | null

      if (!controller) {
        continue
      }

      const base = Reflect.getMetadata(PATH_METADATA, controller) as
        | string
        | string[]
        | undefined
      const prototype = controller.prototype as Record<string, unknown>

      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name]

        if (
          name === "constructor" ||
          typeof handler !== "function" ||
          Reflect.getMetadata(METHOD_METADATA, handler) === undefined
        ) {
          continue
        }

        const verb = Reflect.getMetadata(METHOD_METADATA, handler) as number
        const sub = Reflect.getMetadata(PATH_METADATA, handler) as
          | string
          | string[]
          | undefined
        const guards = [...guardNames(controller), ...guardNames(handler)]
        const isPublic =
          Reflect.getMetadata(PUBLIC_ROUTE, controller) !== undefined ||
          Reflect.getMetadata(PUBLIC_ROUTE, handler) !== undefined

        routes.push({
          route: `${["GET", "POST", "PUT", "DELETE", "PATCH"][verb] ?? verb} ${joinPath(base, sub)}`,
          decision: decide(guards, isPublic),
          guards,
        })
      }
    }
  }

  return routes
}

describe("route inventory", () => {
  let app: TestApp | undefined = undefined

  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(async () => {
    await app?.close()
  })

  it("finds the whole route table, so an empty enumeration cannot pass", () => {
    expect(inventory(app!).length).toBeGreaterThan(30)
  })

  it("gives every route a guard decision", () => {
    const undecided = inventory(app!)
      .filter((route) => route.decision === "none")
      .map((route) => route.route)

    expect(undecided).toEqual([])
  })

  it("puts exactly one role guard on a guarded route, behind JwksGuard", () => {
    for (const route of inventory(app!).filter((r) => r.decision !== "public")) {
      const roleGuards = route.guards.filter(
        (name) => name === "StudentGuard" || name === "AdminGuard",
      )

      expect(roleGuards, route.route).toHaveLength(1)
      expect(route.guards.indexOf("JwksGuard"), route.route).toBeGreaterThanOrEqual(0)
      expect(route.guards.indexOf("JwksGuard"), route.route).toBeLessThan(
        route.guards.indexOf(roleGuards[0]),
      )
    }
  })

  it("decides every /admin route as admin", () => {
    for (const route of inventory(app!).filter((r) => r.route.split(" ")[1].startsWith("admin"))) {
      expect(route.decision, route.route).toBe("admin")
    }
  })

  it("lists exactly the deliberately public routes", () => {
    expect(
      inventory(app!)
        .filter((route) => route.decision === "public")
        .map((route) => route.route)
        .sort(),
    ).toEqual(["GET health", "GET media/:filename"])
  })
})
```

- [ ] **Step 2: Run to verify**

Run: `pnpm --filter @pp/server exec vitest run test/route-inventory.e2e.test.ts`
Expected: PASS. Mutation check (do once, then revert): remove `@PublicRoute` from `HealthController`; the "every route a decision" test must fail with `expected [ 'GET health' ] to deeply equal []`.

- [ ] **Step 3: Commit**

```bash
git add packages/server/test/route-inventory.e2e.test.ts
git commit -m "test(server): fail when a route has no guard decision"
```

---

### Task 10: `GET /api/admin/me` and `isAdmin` through `isQuizAdmin`

**Files:**
- Modify: `packages/server/src/admin/admin.controller.ts`, `packages/server/src/session/session.controller.ts`
- Test: `packages/server/test/admin-me.e2e.test.ts`; extend `packages/server/test/session.e2e.test.ts`

**Interfaces:**
- Consumes: `isQuizAdmin`, `AUTH_POLICY`, `AuthPolicy` (Tasks 3-4).
- Produces: `GET /api/admin/me` returning `AdminMe = { subject: string; email: string | null; clientId: string | null }`, `Cache-Control: no-store`, guarded by `JwksGuard, AdminGuard`; `GET /api/me` and `POST /api/session` set `isAdmin` from `isQuizAdmin(claims, policy)`.

- [ ] **Step 1: Write the failing tests**

`test/admin-me.e2e.test.ts`:

```ts
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createTestApp, type TestApp } from "./helpers/app.js"

describe("GET /api/admin/me", () => {
  let app: TestApp | undefined = undefined

  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(async () => {
    await app?.close()
  })

  const get = async (options: Parameters<TestApp["mint"]>[0]) =>
    request(app!.http.getHttpServer() as App)
      .get("/api/admin/me")
      .set("Authorization", `Bearer ${await app!.mint(options)}`)

  it("returns who the token is and which client signed it", async () => {
    const res = await get({
      sub: "me-admin",
      email: "admin@example.com",
      isAdmin: true,
      clientId: "quiz-admin-mcp",
    })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      subject: "me-admin",
      email: "admin@example.com",
      clientId: "quiz-admin-mcp",
    })
    expect(res.headers["cache-control"]).toBe("no-store")
  })

  it("is 403 for a student, 403 for the learner client, 401 without a token", async () => {
    expect((await get({ sub: "s", email: "s@example.com" })).status).toBe(403)
    expect(
      (await get({ sub: "a", email: "a@example.com", isAdmin: true, clientId: "quiz-web" })).status,
    ).toBe(403)
    await request(app!.http.getHttpServer() as App).get("/api/admin/me").expect(401)
  })
})
```

Append to `test/session.e2e.test.ts` inside its `describe`:

```ts
  it("reports isAdmin for the quiz-web admin role as well as the global admin", async () => {
    const a = ready()
    const token = await a.mint({
      sub: `${SUB}-role-admin`,
      email: EMAIL,
      rolesByApp: { "quiz-web": ["student", "admin"] },
    })

    const res = await request(a.http.getHttpServer() as App)
      .post("/api/session")
      .set("Authorization", `Bearer ${token}`)
      .expect(201)

    expect(body(res).isAdmin).toBe(true)
  })
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/server exec vitest run test/admin-me.e2e.test.ts test/session.e2e.test.ts`
Expected: FAIL: `GET /api/admin/me` is 404 (`expected 404 to be 200`), and the session test fails with `expected false to be true` (the role-based admin is not yet in `isAdmin`).

- [ ] **Step 3: Implement**

In `admin.controller.ts` add, above `AdminController`:

```ts
export interface AdminMe {
  subject: string
  email: string | null
  clientId: string | null
}
```

and inside `AdminController`, before `overview()`:

```ts
  /**
   * The MCP gateway probes this on `initialize` and `tools/list` (401 starts
   * the OAuth challenge, 403 means "not a quiz admin"); the admin app uses it
   * as its sign-in gate. Reaching the handler already proves the token is for
   * an admin client and holds the quiz admin role.
   */
  @Get("me")
  @Header("Cache-Control", "no-store")
  me(@Req() request: { claims: JwtClaims & { sub: string } }): AdminMe {
    const { sub, email, clientId } = request.claims

    return { subject: sub, email, clientId }
  }
```

In `session.controller.ts`: add imports `Inject` (from `@nestjs/common`), `import type { AuthPolicy } from "../auth/auth-policy.js"`, `import { isQuizAdmin } from "../auth/token-policy.js"`, `import { AUTH_POLICY } from "../auth/tokens.js"`; change the constructor to

```ts
  constructor(
    private readonly sessions: SessionService,
    @Inject(AUTH_POLICY) private readonly policy: AuthPolicy,
  ) {}
```

and replace both `claims.isAdmin` arguments to `toStudentView` with `isQuizAdmin(claims, this.policy)`.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/server exec vitest run test/admin-me.e2e.test.ts test/session.e2e.test.ts test/route-inventory.e2e.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/admin/admin.controller.ts packages/server/src/session/session.controller.ts packages/server/test/admin-me.e2e.test.ts packages/server/test/session.e2e.test.ts
git commit -m "feat(server): GET /api/admin/me and isAdmin from isQuizAdmin"
```

---

### Task 11: `upsertStudentBySubject` sets `display_name` only on create

**Files:**
- Modify: `packages/db/src/repositories/student.repository.ts` (the `UPSERT` constant and its doc comment)
- Test: `packages/db/test/student-repository.test.ts` (change one test)

**Interfaces:**
- Consumes/Produces: unchanged signature `upsertStudentBySubject(db, { subjectClaim, email, displayName, pictureUrl? }): Promise<{ student: StudentRow; created: boolean }>`. New behaviour: on conflict `email` and `picture_url` still follow the identity provider, `display_name` is never overwritten (an admin or the learner may have renamed it).

- [ ] **Step 1: Change the failing test**

In `test/student-repository.test.ts` replace the test `updates email and displayName when the identity provider changes them` with:

```ts
  it("keeps the stored displayName when the identity provider's changes, but follows email", async () => {
    await withDatabase(async (pool) => {
      const first = await upsertStudentBySubject(pool, IDENTITY)
      await pool.query(`UPDATE student SET display_name = 'Tommy' WHERE id = $1`, [
        first.student.id,
      ])
      const second = await upsertStudentBySubject(pool, {
        ...IDENTITY,
        email: "thomas@example.com",
        displayName: "Thomas",
        pictureUrl: "https://example.com/t.png",
      })

      expect(second.created).toBe(false)
      expect(second.student.id).toBe(first.student.id)
      expect(second.student.email).toBe("thomas@example.com")
      // A rename made after first sign-in (by the learner or an admin) survives.
      expect(second.student.displayName).toBe("Tommy")
      expect(second.student.pictureUrl).toBe("https://example.com/t.png")
    })
  }, 120_000)
```

(Keep whatever further assertions the original test made about `pictureUrl`; delete only the `displayName` expectation that says `"Thomas"`.)

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/db exec vitest run test/student-repository.test.ts`
Expected: FAIL with `expected 'Thomas' to be 'Tommy'`.

- [ ] **Step 3: Implement**

In `UPSERT`, delete the line `display_name = EXCLUDED.display_name,` so the clause reads:

```ts
  ON CONFLICT (subject_claim) DO UPDATE
     SET email        = EXCLUDED.email,
         picture_url  = EXCLUDED.picture_url,
         updated_at   = now()
```

and rewrite the paragraph above `UPSERT`: "The DO UPDATE branch keeps `email` and `picture_url` current, but never touches `display_name`: it is seeded once from the e-mail local part (`session.service.ts`), after which a learner or an admin may rename the profile, and a later sign-in must not undo that."

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/db exec vitest run test/student-repository.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/repositories/student.repository.ts packages/db/test/student-repository.test.ts
git commit -m "fix(db): upsertStudentBySubject sets display_name only when creating the row"
```

---

### Task 12: Audit rows for publish, import and media upload (database layer)

**Files:**
- Create: `packages/db/src/repositories/admin-audit.repository.ts`
- Modify: `packages/db/src/repositories/publish.repository.ts`, `test-import.repository.ts`, `media.repository.ts`, `packages/db/src/admin.ts`
- Test: `packages/db/test/admin-audit-writes.test.ts`

**Interfaces:**
- Produces (exported from `@pp/db/admin`):
  - `interface AuditActor { readonly subject: string; readonly clientId: string | null }`
  - `insertAdminAudit(db: PgQueryable, actor: AuditActor, entry: { action: string; resourceType: string; resourceId: string; metadata?: Record<string, unknown> }): Promise<void>` (writes `admin_audit_log`; `metadata` always gets `clientId`)
  - `publishDraftVersion(db, input: { testId: string; now: Date; actor?: AuditActor })`: on success appends `action 'test_published'`, `resource_type 'test_version'`, `resource_id <versionId>`, metadata `{ testId, version, clientId }` inside the publish transaction; on violations or `DraftNotFoundError` appends nothing.
  - `importTestDocument(pool: pg.Pool, doc: TestDocument, actor?: AuditActor)`: appends `'test_imported'`, `'test_version'`, `<versionId>`, metadata `{ testId, slug, version, clientId }` in the import transaction.
  - `recordMediaAsset(db: PgQueryable, input: {...unchanged}, actor?: AuditActor)`: appends `'media_uploaded'`, `'media_asset'`, `<asset id>`, metadata `{ filename, kind, byteSize, clientId }`.
  - Omitting `actor` writes no row. Only operator scripts (`scripts/seed-test.ts`, `import-fixtures.ts`, `import-toefl-primary.ts`) omit it; the server always passes it (Task 13).
- The existing patch, attempt-detail and math-import audits are not changed here (they gain `clientId` in plan 3).

- [ ] **Step 1: Write the failing test**

```ts
import { randomUUID } from "node:crypto"
import { withTransaction } from "@liam-workspace/node-postgres"
import type pg from "pg"
import { describe, expect, it } from "vitest"
import {
  importTestDocument,
  publishDraftVersion,
  recordMediaAsset,
  type AuditActor,
} from "../src/admin.js"
import { withDatabase } from "./helpers/database.js"

const ACTOR: AuditActor = { subject: "oidc|admin-1", clientId: "quiz-admin-mcp" }

function doc(slug: string) {
  return {
    title: "Audit",
    slug,
    durationSeconds: 60,
    sections: [
      {
        title: "Reading",
        type: "reading" as const,
        durationSeconds: 60,
        navigation: "free" as const,
        allowAnswerChange: true,
        instructions: [],
        playback: null,
        groups: [
          {
            questions: [
              {
                questionKey: "q1",
                prompt: "Q?",
                type: "single_choice" as const,
                points: 1,
                choices: [
                  { label: "Yes", isCorrect: true },
                  { label: "No", isCorrect: false },
                ],
              },
            ],
          },
        ],
      },
    ],
  }
}

async function audits(pool: pg.Pool) {
  const { rows } = await pool.query<{
    admin_subject: string
    action: string
    resource_type: string
    resource_id: string
    metadata: Record<string, unknown>
  }>(
    `SELECT admin_subject, action, resource_type, resource_id, metadata
       FROM admin_audit_log ORDER BY created_at, id`,
  )

  return rows
}

describe("admin audit rows (same transaction)", () => {
  it("import with an actor appends test_imported with subject and client id", async () => {
    await withDatabase(async (pool) => {
      const slug = `audit-${randomUUID()}`
      const imported = await importTestDocument(pool, doc(slug) as never, ACTOR)

      expect(await audits(pool)).toEqual([
        {
          admin_subject: "oidc|admin-1",
          action: "test_imported",
          resource_type: "test_version",
          resource_id: imported.versionId,
          metadata: {
            testId: imported.testId,
            slug,
            version: imported.version,
            clientId: "quiz-admin-mcp",
          },
        },
      ])
    })
  }, 120_000)

  it("import without an actor (operator scripts) writes no audit row", async () => {
    await withDatabase(async (pool) => {
      await importTestDocument(pool, doc(`audit-${randomUUID()}`) as never)
      expect(await audits(pool)).toEqual([])
    })
  }, 120_000)

  it("publish appends test_published only when the publish succeeds", async () => {
    await withDatabase(async (pool) => {
      const imported = await importTestDocument(pool, doc(`audit-${randomUUID()}`) as never)

      // One choice left: a publication violation, so nothing publishes and nothing is audited.
      const question = await pool.query<{ id: string }>(
        `SELECT id FROM question WHERE test_version_id = $1`,
        [imported.versionId],
      )
      await pool.query(`DELETE FROM choice WHERE question_id = $1 AND is_correct = false`, [
        question.rows[0].id,
      ])
      const refused = await publishDraftVersion(pool, {
        testId: imported.testId,
        now: new Date(),
        actor: ACTOR,
      })
      expect(refused.ok).toBe(false)
      expect(await audits(pool)).toEqual([])

      await pool.query(
        `INSERT INTO choice (question_id, ordinal, label, is_correct) VALUES ($1, 2, 'No', false)`,
        [question.rows[0].id],
      )
      const published = await publishDraftVersion(pool, {
        testId: imported.testId,
        now: new Date(),
        actor: ACTOR,
      })
      expect(published.ok).toBe(true)
      expect(await audits(pool)).toEqual([
        {
          admin_subject: "oidc|admin-1",
          action: "test_published",
          resource_type: "test_version",
          resource_id: imported.versionId,
          metadata: { testId: imported.testId, version: imported.version, clientId: "quiz-admin-mcp" },
        },
      ])
    })
  }, 120_000)

  it("a failing audit insert rolls the publish back: the draft stays a draft", async () => {
    await withDatabase(async (pool) => {
      const imported = await importTestDocument(pool, doc(`audit-${randomUUID()}`) as never)
      await pool.query(
        `ALTER TABLE admin_audit_log ADD CONSTRAINT refuse_publish_audit
           CHECK (action <> 'test_published') NOT VALID`,
      )

      await expect(
        publishDraftVersion(pool, { testId: imported.testId, now: new Date(), actor: ACTOR }),
      ).rejects.toThrow(/refuse_publish_audit/)

      const { rows } = await pool.query(
        `SELECT published_at FROM test_version WHERE id = $1`,
        [imported.versionId],
      )
      expect(rows[0].published_at).toBeNull()
    })
  }, 120_000)

  it("recordMediaAsset with an actor audits in the caller's transaction and rolls back with it", async () => {
    await withDatabase(async (pool) => {
      const input = {
        kind: "audio" as const,
        filename: `${randomUUID()}.mp3`,
        mimeType: "audio/mpeg",
        byteSize: 12,
        checksum: randomUUID().replaceAll("-", ""),
      }

      await expect(
        withTransaction(pool, async (tx) => {
          await recordMediaAsset(tx, input, ACTOR)
          throw new Error("file write failed")
        }),
      ).rejects.toThrow("file write failed")
      expect(await audits(pool)).toEqual([])

      const row = await withTransaction(pool, (tx) => recordMediaAsset(tx, input, ACTOR))
      expect(await audits(pool)).toEqual([
        {
          admin_subject: "oidc|admin-1",
          action: "media_uploaded",
          resource_type: "media_asset",
          resource_id: row.id,
          metadata: { filename: input.filename, kind: "audio", byteSize: 12, clientId: "quiz-admin-mcp" },
        },
      ])
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/db exec vitest run test/admin-audit-writes.test.ts`
Expected: FAIL: `AuditActor` / extra arguments are unknown (`importTestDocument(...)` audits nothing: `expected [] to deeply equal [ { ... } ]`).

- [ ] **Step 3: Implement**

`packages/db/src/repositories/admin-audit.repository.ts`:

```ts
import type { PgQueryable } from "@liam-workspace/node-postgres"

/** Who made an admin change: the token's subject and the client that signed it. */
export interface AuditActor {
  readonly subject: string
  readonly clientId: string | null
}

export interface AuditEntry {
  action: string
  resourceType: string
  resourceId: string
  metadata?: Record<string, unknown>
}

/**
 * Appends one `admin_audit_log` row through `db`. Pass the transaction client of
 * the change being audited, so the row commits or rolls back WITH the change:
 * a change that cannot be audited does not happen. `clientId` is always put in
 * the metadata so an MCP edit and a web edit can be told apart.
 */
export async function insertAdminAudit(
  db: PgQueryable,
  actor: AuditActor,
  entry: AuditEntry,
): Promise<void> {
  await db.query(
    `INSERT INTO admin_audit_log
       (admin_subject, action, resource_type, resource_id, metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [
      actor.subject,
      entry.action,
      entry.resourceType,
      entry.resourceId,
      JSON.stringify({ ...entry.metadata, clientId: actor.clientId }),
    ],
  )
}
```

`publish.repository.ts`: add `import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"`; change both `input: { testId: string; now: Date }` annotations (in `publishInTransaction` and `publishDraftVersion`) to `input: { testId: string; now: Date; actor?: AuditActor }`; in `publishInTransaction` after the `UPDATE test SET current_version_id` query and before the `return { ok: true ... }` add:

```ts
  if (input.actor) {
    await insertAdminAudit(tx, input.actor, {
      action: "test_published",
      resourceType: "test_version",
      resourceId: draft.id,
      metadata: { testId: draft.test_id, version: draft.version },
    })
  }
```

`test-import.repository.ts`: add `import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"` and replace `importTestDocument` with:

```ts
export function importTestDocument(
  pool: pg.Pool,
  doc: TestDocument,
  actor?: AuditActor,
): Promise<{ testId: string; versionId: string; version: number }> {
  return withTransaction(pool, async (tx) => {
    const result = await insertTestDocument(tx, doc)

    if (actor) {
      await insertAdminAudit(tx, actor, {
        action: "test_imported",
        resourceType: "test_version",
        resourceId: result.versionId,
        metadata: {
          testId: result.testId,
          slug: doc.slug,
          version: result.version,
        },
      })
    }

    return result
  })
}
```

`media.repository.ts`: add the same import; add a third parameter `actor?: AuditActor` to `recordMediaAsset`; after `const [row] = rows` insert:

```ts
  if (actor) {
    await insertAdminAudit(db, actor, {
      action: "media_uploaded",
      resourceType: "media_asset",
      resourceId: row.id,
      metadata: {
        filename: row.filename,
        kind: row.kind,
        byteSize: Number(row.byte_size),
      },
    })
  }
```

`packages/db/src/admin.ts`: add `import { insertAdminAudit, type AuditActor } from "./repositories/admin-audit.repository.js"`, add `AuditActor` to the `export type { ... }` list and `insertAdminAudit` to the `export { ... }` list.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/db test`
Expected: PASS (whole db suite; the existing publish/import/media tests pass because `actor` is optional).

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test/admin-audit-writes.test.ts
git commit -m "feat(db): audit publish, import and media upload in the same transaction"
```

---

### Task 13: API passes the actor; end-to-end audit tests

**Files:**
- Modify: `packages/server/src/admin/admin.service.ts` (methods `import`, `publish`, `runPublish`, `uploadMedia`), `packages/server/src/admin/admin.controller.ts`, `packages/server/test/admin-media.e2e.test.ts` (the direct service call)
- Test: `packages/server/test/admin-audit.e2e.test.ts`

**Interfaces:**
- Consumes: `AuditActor` from `@pp/db/admin` (Task 12).
- Produces: `AdminService.import(body: unknown, actor: AuditActor)`, `publish(testId: string, actor: AuditActor)`, `uploadMedia(kindInput: unknown, file: MulterFile | undefined, actor: AuditActor)`; the controller builds `actor = { subject: claims.sub, clientId: claims.clientId }`.

- [ ] **Step 1: Write the failing test**

```ts
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PgPool } from "@liam-workspace/node-postgres"
import { testDocumentSchema } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

const SUB = "oidc|audit-e2e"

function doc(slug: string) {
  return testDocumentSchema.parse({
    title: "Audit e2e",
    slug,
    level: "primary-step-1",
    durationSeconds: 100,
    sections: [
      {
        title: "Listening",
        type: "listening",
        durationSeconds: 100,
        navigation: "forward_only",
        allowAnswerChange: false,
        playback: null,
        instructions: [],
        groups: [
          {
            questions: [
              {
                questionKey: "q1",
                prompt: "A?",
                type: "single_choice",
                points: 1,
                choices: [
                  { label: "yes", isCorrect: true },
                  { label: "no", isCorrect: false },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
}

describe("admin audit rows over HTTP", () => {
  let app: TestApp | undefined = undefined
  let mediaRoot = ""

  beforeAll(async () => {
    mediaRoot = await mkdtemp(join(tmpdir(), "pp-audit-"))
    process.env.MEDIA_ROOT = mediaRoot
    app = await createTestApp()
  })
  afterAll(async () => {
    await app?.close()
    await rm(mediaRoot, { recursive: true, force: true })
    delete process.env.MEDIA_ROOT
  })

  const http = () => app!.http.getHttpServer() as App
  const pool = () => app!.get<PgPool>(REQUEST_POOL)
  const token = () =>
    app!.mint({ sub: SUB, email: "a@example.com", isAdmin: true, clientId: "quiz-admin-mcp" })

  async function rows(action: string) {
    const { rows: found } = await pool().query<{
      admin_subject: string
      resource_id: string
      metadata: Record<string, unknown>
    }>(
      `SELECT admin_subject, resource_id, metadata FROM admin_audit_log WHERE action = $1 ORDER BY created_at`,
      [action],
    )

    return found
  }

  it("import, then publish, each leave one row naming the admin and the client", async () => {
    const bearer = `Bearer ${await token()}`
    const imported = await request(http())
      .post("/api/admin/tests/import")
      .set("Authorization", bearer)
      .send(doc(`audit-e2e-${Date.now()}`))
      .expect(201)
    const { testId, versionId } = imported.body as { testId: string; versionId: string }

    const importAudits = (await rows("test_imported")).filter((r) => r.resource_id === versionId)
    expect(importAudits).toHaveLength(1)
    expect(importAudits[0].admin_subject).toBe(SUB)
    expect(importAudits[0].metadata).toMatchObject({ testId, clientId: "quiz-admin-mcp" })

    await request(http()).post(`/api/admin/tests/${testId}/publish`).set("Authorization", bearer).expect(200)
    const publishAudits = (await rows("test_published")).filter((r) => r.resource_id === versionId)
    expect(publishAudits).toHaveLength(1)
    expect(publishAudits[0].metadata).toMatchObject({ testId, clientId: "quiz-admin-mcp" })
  })

  it("a refused publish (no draft) leaves no audit row", async () => {
    const before = (await rows("test_published")).length

    await request(http())
      .post("/api/admin/tests/00000000-0000-4000-8000-000000000000/publish")
      .set("Authorization", `Bearer ${await token()}`)
      .expect(404)

    expect((await rows("test_published")).length).toBe(before)
  })

  it("a media upload leaves one row; the duplicate 409 leaves none", async () => {
    const bearer = `Bearer ${await token()}`
    const bytes = Buffer.from(`audit-bytes-${Date.now()}`)
    const send = () =>
      request(http())
        .post("/api/admin/media")
        .set("Authorization", bearer)
        .field("kind", "audio")
        .attach("file", bytes, { filename: "a.mp3", contentType: "audio/mpeg" })

    const first = await send().expect(201)
    const { id } = first.body as { id: string }
    await send().expect(409)

    const uploads = (await rows("media_uploaded")).filter((r) => r.resource_id === id)
    expect(uploads).toHaveLength(1)
    expect(uploads[0].metadata).toMatchObject({ kind: "audio", clientId: "quiz-admin-mcp" })
    expect((await rows("media_uploaded")).filter((r) => r.metadata.byteSize === bytes.length)).toHaveLength(1)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/server exec vitest run test/admin-audit.e2e.test.ts`
Expected: FAIL with `expected [] to have a length of 1` (no audit rows yet).

- [ ] **Step 3: Implement**

`admin.service.ts`: add `type AuditActor` to the `@pp/db/admin` import list; then

- `import(body: unknown, actor: AuditActor)` and `return importTestDocument(this.pool, parsed.data, actor)`;
- `async publish(testId: string, actor: AuditActor)` calling `this.runPublish(testId, actor)`;
- `private async runPublish(testId: string, actor: AuditActor)` passing `{ testId, now: this.clock.now(), actor }` to `publishDraftVersion`;
- `uploadMedia(kindInput: unknown, file: MulterFile | undefined, actor: AuditActor)` and `recordMediaAsset(tx, { ... }, actor)` (the third argument after the object literal).

`admin.controller.ts`: add `import type { AuditActor } from "@pp/db/admin"` and a helper above the controllers:

```ts
type AdminRequest = { claims: JwtClaims & { sub: string } }

function actorOf(request: AdminRequest): AuditActor {
  return { subject: request.claims.sub, clientId: request.claims.clientId }
}
```

then change the three handlers:

```ts
  @Post("tests/import")
  @HttpCode(201)
  import(@Body() body: unknown, @Req() request: AdminRequest): Promise<ImportResult> {
    return this.admin.import(body, actorOf(request))
  }

  @Post("tests/:testId/publish")
  @HttpCode(200)
  publish(@Param("testId") testId: string, @Req() request: AdminRequest): Promise<PublishResult> {
    return this.admin.publish(testId, actorOf(request))
  }
```

and in `AdminMediaController.upload` add `@Req() request: AdminRequest` and call `this.admin.uploadMedia(kind, file, actorOf(request))`.

`test/admin-media.e2e.test.ts`, the direct call near line 281: add a third argument `{ subject: "oidc|direct", clientId: "quiz-admin-web" }`.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/server exec vitest run test/admin-audit.e2e.test.ts test/admin-media.e2e.test.ts test/admin.e2e.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/admin packages/server/test/admin-audit.e2e.test.ts packages/server/test/admin-media.e2e.test.ts
git commit -m "feat(server): audit publish, import and media upload with admin subject and client id"
```

---

### Task 14: Protected-resource metadata `scopes_supported`

**Files:**
- Modify: `packages/mcp/src/protocol/metadata.ts`, `packages/mcp/src/protocol/edge.test.ts`

**Interfaces:**
- Produces: `protectedResourceMetadata(config)` returns `{ resource, authorization_servers, scopes_supported: ["openid","email","profile","roles","offline_access"], bearer_methods_supported: ["header"] }`.

- [ ] **Step 1: Update the test first**

In `edge.test.ts`, test "publishes the existing issuer as its authorization server", add `scopes_supported: ["openid", "email", "profile", "roles", "offline_access"],` to the expected object (between `authorization_servers` and `bearer_methods_supported`).

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/mcp exec vitest run src/protocol/edge.test.ts`
Expected: FAIL (`toEqual` diff showing the missing `scopes_supported`).

- [ ] **Step 3: Implement** in `metadata.ts`:

```ts
export const SCOPES_SUPPORTED = [
  "openid",
  "email",
  "profile",
  "roles",
  "offline_access",
] as const

export function protectedResourceMetadata(config: GatewayConfig): object {
  return {
    resource: `${config.publicOrigin}/mcp`,
    authorization_servers: [config.authorizationServer],
    scopes_supported: SCOPES_SUPPORTED,
    bearer_methods_supported: ["header"],
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/mcp exec vitest run src/protocol/edge.test.ts src/protocol/create-app.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src/protocol/metadata.ts packages/mcp/src/protocol/edge.test.ts
git commit -m "feat(mcp): advertise scopes_supported in protected-resource metadata"
```

---

### Task 15: MCP API client: admin paths only, safe problem summaries

**Files:**
- Modify: `packages/mcp/src/api/client.ts`, `packages/mcp/src/protocol/mcp-server.test.ts` (remove the old allowlist test, it moves)
- Test: `packages/mcp/src/api/client.test.ts`

**Interfaces:**
- Produces:
  - `interface ProblemSummary { readonly type: string; readonly title: string; readonly violations?: ReadonlyArray<{ rule: string; detail: string; questionId?: string; sectionId?: string }>; readonly issues?: ReadonlyArray<{ path: string; message: string }> }`
  - `class ApiError extends Error { constructor(readonly status: number, readonly problem: ProblemSummary | null = null) }`
  - `summarizeProblem(body: unknown): ProblemSummary | null`
  - `ApiClient.get(path: string): Promise<unknown>`: `path` must normalise (WHATWG URL, which also resolves `..` and `%2e%2e`) to a pathname that starts with `/api/admin/`, on the same origin; anything else throws `Error("MCP API path is not allowlisted")` before any fetch.

- [ ] **Step 1: Write the failing test** (`src/api/client.test.ts`)

```ts
import { describe, expect, it, vi } from "vitest"
import { ApiError, createApiClient, summarizeProblem } from "./client.js"

const config = { apiBaseUrl: "https://api.example.test", apiTimeoutMs: 1000 }
const BEARER = "header.payload.signature"

function client(response: Response) {
  const fetchFn = vi.fn().mockResolvedValue(response)

  return { fetchFn, api: createApiClient(config, BEARER, fetchFn) }
}

describe("createApiClient path allowlist", () => {
  it("forwards the bearer to /api/admin/ paths, keeping the query", async () => {
    const { fetchFn, api } = client(new Response(JSON.stringify({ ok: 1 })))

    await expect(api.get("/api/admin/tests?limit=10&search=a%20b")).resolves.toEqual({ ok: 1 })
    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.example.test/api/admin/tests?limit=10&search=a%20b",
      expect.objectContaining({ headers: { Authorization: `Bearer ${BEARER}` } }),
    )
  })

  it.each([
    "/api/me",
    "/api/tests",
    "/api/admin",
    "/api/administrator/x",
    "/api/admin/../me",
    "/api/admin/%2e%2e/me",
    "/api/admin/..%2fme",
    "//evil.example.test/api/admin/x",
    "https://evil.example.test/api/admin/x",
    "api/admin/x",
    "",
  ])("refuses %j before any request is made", async (path) => {
    const { fetchFn, api } = client(new Response("{}"))

    await expect(api.get(path)).rejects.toThrow("not allowlisted")
    expect(fetchFn).not.toHaveBeenCalled()
  })
})

describe("error summaries", () => {
  it("keeps type, title and violations from a problem body", async () => {
    const { api } = client(
      new Response(
        JSON.stringify({
          type: "validation_failed",
          title: "Content validation failed; the version stays a draft.",
          status: 422,
          violations: [{ rule: "too_few_choices", detail: "Q1 has 1 choice", questionId: "q-1" }],
        }),
        { status: 422, headers: { "content-type": "application/problem+json" } },
      ),
    )

    await expect(api.get("/api/admin/tests/x")).rejects.toMatchObject({
      status: 422,
      problem: {
        type: "validation_failed",
        title: "Content validation failed; the version stays a draft.",
        violations: [{ rule: "too_few_choices", detail: "Q1 has 1 choice", questionId: "q-1" }],
      },
    })
  })

  it("drops extra fields (a token in the body must not survive) and caps long text and long lists", () => {
    const summary = summarizeProblem({
      type: "x",
      title: "T".repeat(5000),
      authorization: `Bearer ${BEARER}`,
      stack: "at secret.ts:1",
      violations: Array.from({ length: 200 }, (_, i) => ({ rule: `r${i}`, detail: "d".repeat(1000), token: BEARER })),
    })

    expect(summary?.title).toHaveLength(300)
    expect(summary?.violations).toHaveLength(50)
    expect(summary?.violations?.[0]?.detail).toHaveLength(300)
    expect(JSON.stringify(summary)).not.toContain(BEARER)
    expect(JSON.stringify(summary)).not.toContain("secret.ts")
  })

  it.each([null, "text", 7, [], {}, { type: "only-type" }])("returns null for %j", (body) => {
    expect(summarizeProblem(body)).toBeNull()
  })

  it("carries the status with no problem when the body is not JSON", async () => {
    const { api } = client(new Response("<html>bad gateway</html>", { status: 502 }))

    const error = await api.get("/api/admin/overview").catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 502, problem: null })
    expect((error as Error).message).not.toContain("bad gateway")
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/mcp exec vitest run src/api/client.test.ts`
Expected: FAIL: `summarizeProblem` is not exported (`summarizeProblem is not a function`) and `/api/me` is not refused.

- [ ] **Step 3: Implement** (replace `src/api/client.ts`)

```ts
export interface ApiClient {
  get(path: string): Promise<unknown>
}

export interface ProblemSummary {
  readonly type: string
  readonly title: string
  readonly violations?: ReadonlyArray<{
    rule: string
    detail: string
    questionId?: string
    sectionId?: string
  }>
  readonly issues?: ReadonlyArray<{ path: string; message: string }>
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: ProblemSummary | null = null,
  ) {
    super(`API request failed with ${status}`)
  }
}

interface ApiConfig {
  readonly apiBaseUrl: string
  readonly apiTimeoutMs: number
}

const MAX_TEXT = 300
const MAX_ITEMS = 50
const MAX_BODY_CHARS = 65_536
const ADMIN_PREFIX = "/api/admin/"
const PLACEHOLDER_ORIGIN = "http://gateway.invalid"

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value.slice(0, MAX_TEXT) : undefined
}

function summarizeViolation(
  value: unknown,
): Array<NonNullable<ProblemSummary["violations"]>[number]> {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}
  const rule = text(record.rule)
  const detail = text(record.detail)

  if (!rule || !detail) {
    return []
  }

  const questionId = text(record.questionId)
  const sectionId = text(record.sectionId)

  return [
    {
      rule,
      detail,
      ...(questionId ? { questionId } : {}),
      ...(sectionId ? { sectionId } : {}),
    },
  ]
}

function summarizeIssue(
  value: unknown,
): Array<NonNullable<ProblemSummary["issues"]>[number]> {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}
  const message = text(record.message)

  if (!message) {
    return []
  }

  const path = Array.isArray(record.path)
    ? record.path.filter((part) => typeof part === "string" || typeof part === "number").join(".")
    : ""

  return [{ path: path.slice(0, MAX_TEXT), message }]
}

/**
 * Reduces an API problem body to what Claude needs to fix a request: the
 * problem type and title, the publication violations and the validation
 * issues. Every other field is dropped and every string and list is capped,
 * so a body can never carry a token or a stack trace through to the model.
 */
export function summarizeProblem(body: unknown): ProblemSummary | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null
  }

  const record = body as Record<string, unknown>
  const type = text(record.type)
  const title = text(record.title)

  if (!type || !title) {
    return null
  }

  const violations = Array.isArray(record.violations)
    ? record.violations.slice(0, MAX_ITEMS).flatMap(summarizeViolation)
    : []
  const issues = Array.isArray(record.issues)
    ? record.issues.slice(0, MAX_ITEMS).flatMap(summarizeIssue)
    : []

  return {
    type,
    title,
    ...(violations.length > 0 ? { violations } : {}),
    ...(issues.length > 0 ? { issues } : {}),
  }
}

async function readProblem(response: Response): Promise<ProblemSummary | null> {
  try {
    const raw = (await response.text()).slice(0, MAX_BODY_CHARS)

    return summarizeProblem(JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

/**
 * The only paths the gateway may call. The URL parser resolves `..`, `%2e%2e`
 * and a leading `//` first, so the check runs on what `fetch` would really
 * request, not on the string a caller typed.
 */
function adminTarget(path: string): string {
  let url: URL

  try {
    url = new URL(path, PLACEHOLDER_ORIGIN)
  } catch {
    throw new Error("MCP API path is not allowlisted")
  }

  if (
    !path.startsWith("/") ||
    url.origin !== PLACEHOLDER_ORIGIN ||
    !url.pathname.startsWith(ADMIN_PREFIX)
  ) {
    throw new Error("MCP API path is not allowlisted")
  }

  return `${url.pathname}${url.search}`
}

export function createApiClient(
  config: ApiConfig,
  bearer: string,
  fetchFn: typeof fetch = globalThis.fetch,
): ApiClient {
  return {
    async get(path: string): Promise<unknown> {
      const target = adminTarget(path)
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), config.apiTimeoutMs)

      try {
        const response = await fetchFn(`${config.apiBaseUrl}${target}`, {
          headers: { Authorization: `Bearer ${bearer}` },
          signal: controller.signal,
        })

        if (!response.ok) {
          throw new ApiError(response.status, await readProblem(response))
        }

        return await response.json()
      } finally {
        clearTimeout(timeout)
      }
    },
  }
}
```

`mcp-server.test.ts`: delete the test `forwards a bearer only to an allowlisted API path` and the now-unused `createApiClient` import (the file is rewritten in Task 17).

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/mcp exec vitest run src/api/client.test.ts src/protocol/mcp-server.test.ts`
Expected: PASS. Note the file `src/protocol/mcp-server.ts` still calls `/api/me` and `/api/tests`: the gateway is broken between this task and Task 17 (the allowlist now refuses those paths). That is intentional and local; do not merge between them.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src/api packages/mcp/src/protocol/mcp-server.test.ts
git commit -m "feat(mcp): API client only accepts /api/admin/ paths and summarises problem bodies"
```

---

### Task 16: The nine read-only admin tools

**Files:**
- Create: `packages/mcp/src/protocol/admin-tools.ts`
- Modify: `packages/mcp/package.json` (devDependency), `pnpm-lock.yaml`
- Test: `packages/mcp/src/protocol/admin-tools.test.ts`

**Interfaces:**
- Consumes: nothing from earlier MCP tasks. The test imports `adminPaginationSchema` from `@pp/common` (devDependency only; the gateway still never imports `@pp/db`, and `@pp/common` is not imported by `src/` code).
- Produces:
  - `const ADMIN_LIST_LIMIT = { minimum: 1, maximum: 100 } as const`
  - `interface AdminTool { readonly name: string; readonly description: string; readonly contractPath: string; readonly inputSchema: Tool["inputSchema"]; readonly annotations: Tool["annotations"]; readonly argumentNames: readonly string[]; pathFor(rawArguments: unknown): string }`
  - `const adminTools: readonly AdminTool[]` in the order `get_admin_overview`, `list_quizzes`, `get_quiz`, `export_quiz`, `search_questions`, `list_learners`, `list_attempts`, `get_attempt`, `get_result_rollups`. `pathFor` throws `ZodError` for invalid arguments (unknown keys included).
- Tool to endpoint map (all `GET`; `contractPath` is the key in `docs/api/openapi.yaml`):

| Tool | Path produced | `contractPath` |
| --- | --- | --- |
| `get_admin_overview` | `/api/admin/overview` | `/admin/overview` |
| `list_quizzes` | `/api/admin/tests?limit&cursor&search&status` | `/admin/tests` |
| `get_quiz` | `/api/admin/tests/{testId}` | `/admin/tests/{testId}` |
| `export_quiz` | `/api/admin/tests/{testId}/export?version` | `/admin/tests/{testId}/export` |
| `search_questions` | `/api/admin/questions?search&testId&limit&cursor` | `/admin/questions` |
| `list_learners` | `/api/admin/learners?search&limit&cursor` | `/admin/learners` |
| `list_attempts` | `/api/admin/results?testId&learnerId&limit&cursor` | `/admin/results` |
| `get_attempt` | `/api/admin/results/attempts/{attemptId}` | `/admin/results/attempts/{id}` |
| `get_result_rollups` | `/api/admin/results/rollups?testId&limit` | `/admin/results/rollups` |

All nine endpoints already exist in `packages/server/src/admin/admin.controller.ts` and in `docs/api/openapi.yaml` (verified), so no new server endpoint task is needed.

- [ ] **Step 1: Add the test-only dependency**

In `packages/mcp/package.json` `devDependencies` add `"@pp/common": "workspace:*",` (alphabetical, before `@types/express`). Then:

```bash
pnpm install          # NODE_AUTH_TOKEN must be set; never print it
git diff --stat pnpm-lock.yaml   # expect only the @pp/common link under importers → packages/mcp
pnpm --filter @pp/common build
```

- [ ] **Step 2: Write the failing test**

```ts
import { readFileSync } from "node:fs"
import { adminPaginationSchema } from "@pp/common"
import { describe, expect, it } from "vitest"
import { ZodError } from "zod"
import { ADMIN_LIST_LIMIT, adminTools } from "./admin-tools.js"

const UUID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const byName = (name: string) => adminTools.find((tool) => tool.name === name)!

describe("admin tool surface", () => {
  it("is exactly the nine read-only tools, in order", () => {
    expect(adminTools.map((tool) => tool.name)).toEqual([
      "get_admin_overview",
      "list_quizzes",
      "get_quiz",
      "export_quiz",
      "search_questions",
      "list_learners",
      "list_attempts",
      "get_attempt",
      "get_result_rollups",
    ])
  })

  it("marks every tool read-only and none destructive", () => {
    for (const tool of adminTools) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true)
      expect(tool.annotations?.destructiveHint, tool.name).not.toBe(true)
    }
  })

  it("documents exactly the arguments the validator accepts", () => {
    for (const tool of adminTools) {
      expect(Object.keys(tool.inputSchema.properties ?? {}).sort(), tool.name).toEqual(
        [...tool.argumentNames].sort(),
      )
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false)
    }
  })

  it("maps each tool to an existing contract path under /admin/", () => {
    const contract = readFileSync(
      new URL("../../../../docs/api/openapi.yaml", import.meta.url),
      "utf8",
    )

    for (const tool of adminTools) {
      expect(tool.contractPath.startsWith("/admin/"), tool.name).toBe(true)
      expect(contract, tool.name).toContain(`\n  ${tool.contractPath}:\n`)
    }
  })
})

describe("list limits equal the API's limits", () => {
  it("pins the gateway range to adminPaginationSchema's limit range", () => {
    const limit = adminPaginationSchema.shape.limit

    expect(limit.safeParse(ADMIN_LIST_LIMIT.minimum).success).toBe(true)
    expect(limit.safeParse(ADMIN_LIST_LIMIT.minimum - 1).success).toBe(false)
    expect(limit.safeParse(ADMIN_LIST_LIMIT.maximum).success).toBe(true)
    expect(limit.safeParse(ADMIN_LIST_LIMIT.maximum + 1).success).toBe(false)
  })

  it("advertises that range on every tool that takes a limit", () => {
    const withLimit = adminTools.filter((tool) => tool.argumentNames.includes("limit"))

    expect(withLimit.map((tool) => tool.name)).toEqual([
      "list_quizzes",
      "search_questions",
      "list_learners",
      "list_attempts",
      "get_result_rollups",
    ])
    for (const tool of withLimit) {
      expect(tool.inputSchema.properties?.limit, tool.name).toMatchObject({
        type: "integer",
        minimum: ADMIN_LIST_LIMIT.minimum,
        maximum: ADMIN_LIST_LIMIT.maximum,
      })
      expect(() => tool.pathFor({ limit: ADMIN_LIST_LIMIT.maximum + 1 }), tool.name).toThrow(ZodError)
      expect(() => tool.pathFor({ limit: 0 }), tool.name).toThrow(ZodError)
    }
  })
})

describe("tool to endpoint mapping", () => {
  it.each([
    ["get_admin_overview", {}, "/api/admin/overview"],
    ["list_quizzes", {}, "/api/admin/tests"],
    ["list_quizzes", { limit: 25, cursor: "abc", search: "toefl step", status: "draft" }, "/api/admin/tests?limit=25&cursor=abc&search=toefl+step&status=draft"],
    ["get_quiz", { testId: UUID }, `/api/admin/tests/${UUID}`],
    ["export_quiz", { testId: UUID }, `/api/admin/tests/${UUID}/export`],
    ["export_quiz", { testId: UUID, version: 2 }, `/api/admin/tests/${UUID}/export?version=2`],
    ["search_questions", { search: "ünïcode & more" }, "/api/admin/questions?search=%C3%BCn%C3%AFcode+%26+more"],
    ["search_questions", { testId: UUID, limit: 5 }, `/api/admin/questions?testId=${UUID}&limit=5`],
    ["list_learners", { search: "tom", limit: 10 }, "/api/admin/learners?search=tom&limit=10"],
    ["list_attempts", { testId: UUID, learnerId: UUID, cursor: "c" }, `/api/admin/results?testId=${UUID}&learnerId=${UUID}&cursor=c`],
    ["get_attempt", { attemptId: UUID }, `/api/admin/results/attempts/${UUID}`],
    ["get_result_rollups", { testId: UUID, limit: 3 }, `/api/admin/results/rollups?testId=${UUID}&limit=3`],
  ])("%s %j -> %s", (name, args, path) => {
    expect(byName(name).pathFor(args)).toBe(path)
  })

  it.each([
    ["get_quiz", { testId: "../me" }],
    ["get_quiz", { testId: `${UUID}/export` }],
    ["get_quiz", { testId: `${UUID}?x=1` }],
    ["get_attempt", { attemptId: "not-a-uuid" }],
    ["export_quiz", { testId: UUID, version: 0 }],
    ["export_quiz", { testId: UUID, version: 1.5 }],
    ["list_quizzes", { status: "deleted" }],
    ["list_quizzes", { search: "x".repeat(201) }],
    ["list_quizzes", { path: "/api/me" }],
    ["get_admin_overview", { testId: UUID }],
  ])("refuses %s with %j before building any path", (name, args) => {
    expect(() => byName(name).pathFor(args)).toThrow(ZodError)
  })
})
```

- [ ] **Step 3: Run to verify it fails**

Run: `pnpm --filter @pp/mcp exec vitest run src/protocol/admin-tools.test.ts`
Expected: FAIL with `Failed to resolve import "./admin-tools.js"`.

- [ ] **Step 4: Implement** `src/protocol/admin-tools.ts`

```ts
import type { Tool } from "@modelcontextprotocol/sdk/types.js"
import { z } from "zod"

/**
 * The API's own list limits (`adminPaginationSchema` in `@pp/common`: 1..100,
 * default 20). The gateway does not import `@pp/common` at run time; a test
 * pins this range to the schema so the two cannot drift.
 */
export const ADMIN_LIST_LIMIT = { minimum: 1, maximum: 100 } as const

export interface AdminTool {
  readonly name: string
  readonly description: string
  /** The key of the endpoint in docs/api/openapi.yaml (pinned by a test). */
  readonly contractPath: string
  readonly inputSchema: Tool["inputSchema"]
  readonly annotations: Tool["annotations"]
  readonly argumentNames: readonly string[]
  /** Validates the arguments (throws ZodError) and returns the API path. */
  pathFor(rawArguments: unknown): string
}

const READ_ONLY: Tool["annotations"] = {
  readOnlyHint: true,
  idempotentHint: true,
  openWorldHint: false,
}

const limit = z
  .number()
  .int()
  .min(ADMIN_LIST_LIMIT.minimum)
  .max(ADMIN_LIST_LIMIT.maximum)
  .optional()
const cursor = z.string().min(1).max(2_000).optional()
const search = z.string().trim().max(200).optional()
const id = z.uuid()

const limitProperty = {
  type: "integer",
  minimum: ADMIN_LIST_LIMIT.minimum,
  maximum: ADMIN_LIST_LIMIT.maximum,
  description: "Page size. The API default is 20.",
}
const cursorProperty = {
  type: "string",
  description: "nextCursor from the previous page.",
}
const searchProperty = { type: "string", maxLength: 200 }
const uuidProperty = { type: "string", format: "uuid" }

function withQuery(
  path: string,
  params: Record<string, string | number | undefined>,
): string {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      query.set(key, String(value))
    }
  }

  return query.size > 0 ? `${path}?${query}` : path
}

function defineTool<Shape extends z.ZodRawShape>(spec: {
  name: string
  description: string
  contractPath: string
  schema: z.ZodObject<Shape>
  properties: Record<string, object>
  required?: string[]
  path: (args: z.infer<z.ZodObject<Shape>>) => string
}): AdminTool {
  return {
    name: spec.name,
    description: spec.description,
    contractPath: spec.contractPath,
    inputSchema: {
      type: "object",
      properties: spec.properties,
      required: spec.required ?? [],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    argumentNames: Object.keys(spec.schema.shape),
    pathFor: (rawArguments) => spec.path(spec.schema.parse(rawArguments)),
  }
}

export const adminTools: readonly AdminTool[] = [
  defineTool({
    name: "get_admin_overview",
    description:
      "Counts of quizzes, attempts and learners, for orientation before drilling down.",
    contractPath: "/admin/overview",
    schema: z.strictObject({}),
    properties: {},
    path: () => "/api/admin/overview",
  }),
  defineTool({
    name: "list_quizzes",
    description:
      "List quizzes with their publication status (draft, published, archived). Page with cursor.",
    contractPath: "/admin/tests",
    schema: z.strictObject({
      limit,
      cursor,
      search,
      status: z.enum(["draft", "published", "archived"]).optional(),
    }),
    properties: {
      limit: limitProperty,
      cursor: cursorProperty,
      search: searchProperty,
      status: { type: "string", enum: ["draft", "published", "archived"] },
    },
    path: (a) =>
      withQuery("/api/admin/tests", {
        limit: a.limit,
        cursor: a.cursor,
        search: a.search,
        status: a.status,
      }),
  }),
  defineTool({
    name: "get_quiz",
    description: "A quiz with its sections and versions.",
    contractPath: "/admin/tests/{testId}",
    schema: z.strictObject({ testId: id }),
    properties: { testId: uuidProperty },
    required: ["testId"],
    path: (a) => `/api/admin/tests/${a.testId}`,
  }),
  defineTool({
    name: "export_quiz",
    description:
      "The full quiz document in the interchange format, answer key included. Defaults to the current published version; pass version for another.",
    contractPath: "/admin/tests/{testId}/export",
    schema: z.strictObject({
      testId: id,
      version: z.number().int().min(1).optional(),
    }),
    properties: {
      testId: uuidProperty,
      version: { type: "integer", minimum: 1 },
    },
    required: ["testId"],
    path: (a) =>
      withQuery(`/api/admin/tests/${a.testId}/export`, { version: a.version }),
  }),
  defineTool({
    name: "search_questions",
    description:
      "Search questions across quizzes, with their answer keys. Optionally limit to one quiz.",
    contractPath: "/admin/questions",
    schema: z.strictObject({ search, testId: id.optional(), limit, cursor }),
    properties: {
      search: searchProperty,
      testId: uuidProperty,
      limit: limitProperty,
      cursor: cursorProperty,
    },
    path: (a) =>
      withQuery("/api/admin/questions", {
        search: a.search,
        testId: a.testId,
        limit: a.limit,
        cursor: a.cursor,
      }),
  }),
  defineTool({
    name: "list_learners",
    description: "List learners who have signed in, with their level and activity.",
    contractPath: "/admin/learners",
    schema: z.strictObject({ search, limit, cursor }),
    properties: {
      search: searchProperty,
      limit: limitProperty,
      cursor: cursorProperty,
    },
    path: (a) =>
      withQuery("/api/admin/learners", {
        search: a.search,
        limit: a.limit,
        cursor: a.cursor,
      }),
  }),
  defineTool({
    name: "list_attempts",
    description:
      "List completed attempts with scores. Filter by quiz and/or learner. Page with cursor.",
    contractPath: "/admin/results",
    schema: z.strictObject({
      testId: id.optional(),
      learnerId: id.optional(),
      limit,
      cursor,
    }),
    properties: {
      testId: uuidProperty,
      learnerId: uuidProperty,
      limit: limitProperty,
      cursor: cursorProperty,
    },
    path: (a) =>
      withQuery("/api/admin/results", {
        testId: a.testId,
        learnerId: a.learnerId,
        limit: a.limit,
        cursor: a.cursor,
      }),
  }),
  defineTool({
    name: "get_attempt",
    description:
      "One completed attempt with the learner's answers. Reading it is recorded in the audit log.",
    contractPath: "/admin/results/attempts/{id}",
    schema: z.strictObject({ attemptId: id }),
    properties: { attemptId: uuidProperty },
    required: ["attemptId"],
    path: (a) => `/api/admin/results/attempts/${a.attemptId}`,
  }),
  defineTool({
    name: "get_result_rollups",
    description:
      "Score and timing rollups per quiz. Optionally limit to one quiz.",
    contractPath: "/admin/results/rollups",
    schema: z.strictObject({ testId: id.optional(), limit }),
    properties: { testId: uuidProperty, limit: limitProperty },
    path: (a) =>
      withQuery("/api/admin/results/rollups", {
        testId: a.testId,
        limit: a.limit,
      }),
  }),
]
```

- [ ] **Step 5: Run to verify it passes**

Run: `pnpm --filter @pp/mcp exec vitest run src/protocol/admin-tools.test.ts`
Expected: PASS. Mutation check (once, then revert): change `ADMIN_LIST_LIMIT.maximum` to `50`; the "pins the gateway range" test must fail with `expected true to be false` on the `maximum + 1`... line (the API accepts 100).

- [ ] **Step 6: Commit**

```bash
git add packages/mcp/package.json pnpm-lock.yaml packages/mcp/src/protocol/admin-tools.ts packages/mcp/src/protocol/admin-tools.test.ts
git commit -m "feat(mcp): the nine read-only admin tools, limits pinned to the API"
```

---

### Task 17: MCP server: admin tools, probe, error surfacing

**Files:**
- Modify (rewrite): `packages/mcp/src/protocol/mcp-server.ts`, `packages/mcp/src/protocol/mcp-server.test.ts`

**Interfaces:**
- Consumes: `adminTools`, `AdminTool` (Task 16); `ApiError` (Task 15).
- Produces: `toolDefinitions: ReadonlyArray<{ name; description; inputSchema; annotations }>` (the nine, no student tool); `const NOT_ADMIN_MESSAGE = "This account is not a quiz admin."`; `buildMcpServer(scope: McpServerScope): Server` with `McpServerScope { readonly api: ApiClient; onChallenge(): void }` (unchanged).
- Behaviour: `tools/list` probes `GET /api/admin/me` (401 -> `onChallenge()` and an error; 403 -> `McpError(InvalidRequest, NOT_ADMIN_MESSAGE)`); `tools/call` maps the name to its tool (unknown -> `McpError(InvalidParams, "Unknown tool.")`), a 401 -> challenge, a 403 -> tool error `NOT_ADMIN_MESSAGE`, an API problem -> tool error `{ error: <ProblemSummary + status> }`, invalid arguments -> tool error listing the offending argument names; never a token or stack.

- [ ] **Step 1: Write the failing test** (replace `mcp-server.test.ts`)

```ts
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { describe, expect, it, vi } from "vitest"
import { ApiError, type ApiClient } from "../api/client.js"
import { adminTools } from "./admin-tools.js"
import { buildMcpServer, NOT_ADMIN_MESSAGE, toolDefinitions } from "./mcp-server.js"

const UUID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"

async function connect(get: ApiClient["get"], onChallenge = vi.fn()) {
  const server = buildMcpServer({ api: { get }, onChallenge })
  const client = new Client({ name: "test", version: "1.0.0" })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()

  await Promise.all([server.connect(serverSide), client.connect(clientSide)])

  return { client, onChallenge }
}

function textOf(result: unknown): string {
  const content = (result as { content: Array<{ text: string }> }).content

  return content[0].text
}

describe("admin MCP server", () => {
  it("lists exactly the nine admin tools and no student tool", () => {
    expect(toolDefinitions.map((tool) => tool.name)).toEqual(adminTools.map((tool) => tool.name))
    for (const student of ["list_published_tests", "get_test_details", "list_finished_attempts", "get_attempt_result", "get_attempt_review"]) {
      expect(toolDefinitions.map((tool) => tool.name)).not.toContain(student)
    }
    expect(toolDefinitions.every((tool) => tool.annotations?.readOnlyHint === true)).toBe(true)
  })

  it("tools/list probes GET /api/admin/me and then lists the tools", async () => {
    const get = vi.fn().mockResolvedValue({ subject: "s" })
    const { client } = await connect(get)

    const listed = await client.listTools()

    expect(get).toHaveBeenCalledWith("/api/admin/me")
    expect(listed.tools).toHaveLength(9)
  })

  it("tools/list on a 403 says the account is not a quiz admin", async () => {
    const { client } = await connect(vi.fn().mockRejectedValue(new ApiError(403)))

    await expect(client.listTools()).rejects.toThrow(NOT_ADMIN_MESSAGE)
  })

  it("tools/list on a 401 raises the OAuth challenge", async () => {
    const { client, onChallenge } = await connect(vi.fn().mockRejectedValue(new ApiError(401)))

    await expect(client.listTools()).rejects.toThrow()
    expect(onChallenge).toHaveBeenCalledOnce()
  })

  it("a call goes to exactly the mapped endpoint", async () => {
    const get = vi.fn().mockResolvedValue({ items: [] })
    const { client } = await connect(get)

    const result = await client.callTool({ name: "list_quizzes", arguments: { limit: 5, status: "draft" } })

    expect(get).toHaveBeenCalledWith("/api/admin/tests?limit=5&status=draft")
    expect(textOf(result)).toBe('{"items":[]}')
  })

  it("an unknown tool and unknown arguments never reach the API", async () => {
    const get = vi.fn()
    const { client } = await connect(get)

    await expect(client.callTool({ name: "delete_quiz", arguments: {} })).rejects.toThrow("Unknown tool.")
    const result = await client.callTool({ name: "get_quiz", arguments: { testId: "../me" } })

    expect((result as { isError?: boolean }).isError).toBe(true)
    expect(textOf(result)).toContain("testId")
    expect(get).not.toHaveBeenCalled()
  })

  it("surfaces an API problem's type, title and violations to Claude, with no token", async () => {
    const problem = {
      type: "validation_failed",
      title: "Content validation failed; the version stays a draft.",
      violations: [{ rule: "too_few_choices", detail: "Q1 has 1 choice" }],
    }
    const { client } = await connect(vi.fn().mockRejectedValue(new ApiError(422, problem)))

    const result = await client.callTool({ name: "export_quiz", arguments: { testId: UUID } })

    expect((result as { isError?: boolean }).isError).toBe(true)
    expect(JSON.parse(textOf(result))).toEqual({ error: { status: 422, ...problem } })
  })

  it("a 403 on a call is the not-a-quiz-admin message; a bare 500 is a safe generic error", async () => {
    const forbidden = await connect(vi.fn().mockRejectedValue(new ApiError(403)))
    expect(textOf(await forbidden.client.callTool({ name: "get_admin_overview", arguments: {} }))).toContain(NOT_ADMIN_MESSAGE)

    const broken = await connect(vi.fn().mockRejectedValue(new ApiError(500)))
    expect(textOf(await broken.client.callTool({ name: "get_admin_overview", arguments: {} }))).toBe("The API refused the request (500).")

    const crashed = await connect(vi.fn().mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.1:3000 Bearer abc.def.ghi")))
    expect(textOf(await crashed.client.callTool({ name: "get_admin_overview", arguments: {} }))).toBe("The requested information is unavailable.")
  })

  it("a 401 on a call raises the challenge and asks to re-authorize", async () => {
    const { client, onChallenge } = await connect(vi.fn().mockRejectedValue(new ApiError(401)))

    const result = await client.callTool({ name: "get_admin_overview", arguments: {} })

    expect(onChallenge).toHaveBeenCalledOnce()
    expect(textOf(result)).toBe("Re-authorization required.")
  })

  it("keeps the response size guard", async () => {
    const { client } = await connect(vi.fn().mockResolvedValue({ big: "x".repeat(600_000) }))

    const result = await client.callTool({ name: "get_admin_overview", arguments: {} })

    expect((result as { isError?: boolean }).isError).toBe(true)
    expect(textOf(result)).toBe("Tool result is too large.")
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/mcp exec vitest run src/protocol/mcp-server.test.ts`
Expected: FAIL with `NOT_ADMIN_MESSAGE` not exported / `toolDefinitions` still holding the five student tools.

- [ ] **Step 3: Replace `src/protocol/mcp-server.ts`**

```ts
import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from "@modelcontextprotocol/sdk/types.js"
import { z } from "zod"
import { ApiError, type ApiClient } from "../api/client.js"
import { adminTools } from "./admin-tools.js"

export const NOT_ADMIN_MESSAGE = "This account is not a quiz admin."

/** What `tools/list` advertises: the registry minus the internal path mapping. */
export const toolDefinitions = adminTools.map(
  ({ name, description, inputSchema, annotations }) => ({
    name,
    description,
    inputSchema,
    annotations,
  }),
)

export interface McpServerScope {
  readonly api: ApiClient
  onChallenge(): void
}

const MAX_RESULT_CHARS = 500_000

function textResult(value: unknown, isError = false) {
  const text = JSON.stringify(value)
  const tooLarge = text.length > MAX_RESULT_CHARS

  return {
    content: [
      {
        type: "text" as const,
        text: tooLarge ? "Tool result is too large." : text,
      },
    ],
    ...(isError || tooLarge ? { isError: true } : {}),
  }
}

/** Names the bad arguments only; Zod's messages can echo the offending value. */
function describeInvalidArguments(error: z.ZodError): string {
  const names = new Set(
    error.issues.flatMap((issue) =>
      issue.code === "unrecognized_keys"
        ? issue.keys.map(String)
        : [issue.path.join(".") || "(arguments)"],
    ),
  )

  return `Invalid tool arguments: ${[...names].join(", ")}.`
}

// The low-level Server is intentional: tools are registered through raw
// request handlers so every call can be scoped to the caller's API token.
// eslint-disable-next-line typescript/no-deprecated
export function buildMcpServer(scope: McpServerScope): Server {
  // eslint-disable-next-line typescript/no-deprecated
  const server = new Server(
    { name: "primary-practice-admin", version: "2.0.0" },
    { capabilities: { tools: {} } },
  )

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    try {
      await scope.api.get("/api/admin/me")

      return { tools: toolDefinitions }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        scope.onChallenge()
      }

      if (error instanceof ApiError && error.status === 403) {
        throw new McpError(ErrorCode.InvalidRequest, NOT_ADMIN_MESSAGE)
      }

      throw new McpError(ErrorCode.InternalError, "Could not load your tools.")
    }
  })

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = adminTools.find(({ name }) => name === request.params.name)

    if (!tool) {
      throw new McpError(ErrorCode.InvalidParams, "Unknown tool.")
    }

    try {
      return textResult(
        await scope.api.get(tool.pathFor(request.params.arguments ?? {})),
      )
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        scope.onChallenge()

        return textResult("Re-authorization required.", true)
      }

      if (error instanceof z.ZodError) {
        return textResult(describeInvalidArguments(error), true)
      }

      if (error instanceof ApiError && error.status === 403) {
        return textResult(NOT_ADMIN_MESSAGE, true)
      }

      if (error instanceof ApiError && error.problem) {
        return textResult(
          { error: { status: error.status, ...error.problem } },
          true,
        )
      }

      if (error instanceof ApiError) {
        return textResult(`The API refused the request (${error.status}).`, true)
      }

      return textResult("The requested information is unavailable.", true)
    }
  })

  return server
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/mcp exec vitest run src/protocol/mcp-server.test.ts`
Expected: PASS. If `InMemoryTransport` is not found at `@modelcontextprotocol/sdk/inMemory.js` in SDK 1.32.0, check `node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js` for the export path and adjust the import (not verified here).

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src/protocol/mcp-server.ts packages/mcp/src/protocol/mcp-server.test.ts
git commit -m "feat(mcp): serve the nine admin tools behind a GET /api/admin/me probe"
```

---

### Task 18: Gateway `initialize` probe: 401 challenge, 403 message

**Files:**
- Modify: `packages/mcp/src/protocol/create-app.ts`, `packages/mcp/src/protocol/create-app.test.ts`

**Interfaces:**
- Consumes: `NOT_ADMIN_MESSAGE` (Task 17), `ApiError`.
- Behaviour: for `method === "initialize"` the gateway calls `GET /api/admin/me`; 401 -> existing OAuth challenge (HTTP 401 with `WWW-Authenticate: Bearer resource_metadata=...`); 403 -> HTTP 403 with JSON-RPC error `{ code: -32001, message: "This account is not a quiz admin." }` and the request `id`; other failures fall through as today.

- [ ] **Step 1: Write the failing tests** (append to `create-app.test.ts`; keep the existing three)

```ts
  it("probes /api/admin/me on initialize", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 401 }))
    vi.stubGlobal("fetch", fetchMock)

    await request(createGatewayApp(config))
      .post("/mcp")
      .set("Host", "mcp.example.test")
      .set("Authorization", "Bearer aaa.bbb.ccc")
      .send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })
      .expect(401)

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.example.test/api/admin/me")
  })

  it("answers 403 with the not-a-quiz-admin JSON-RPC error when the token is not an admin's", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ type: "admin_required", title: "x", status: 403 }), {
          status: 403,
          headers: { "content-type": "application/problem+json" },
        }),
      ),
    )

    const res = await request(createGatewayApp(config))
      .post("/mcp")
      .set("Host", "mcp.example.test")
      .set("Authorization", "Bearer aaa.bbb.ccc")
      .send({ jsonrpc: "2.0", id: 7, method: "initialize", params: {} })
      .expect(403)

    expect(res.body).toEqual({
      jsonrpc: "2.0",
      id: 7,
      error: { code: -32001, message: "This account is not a quiz admin." },
    })
    expect(JSON.stringify(res.body)).not.toContain("aaa.bbb.ccc")
  })
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/mcp exec vitest run src/protocol/create-app.test.ts`
Expected: FAIL: the probe URL is `.../api/me`, and the 403 case does not return 403 (`expected 200 to be 403` or a transport error).

- [ ] **Step 3: Implement** in `create-app.ts`: import `NOT_ADMIN_MESSAGE` from `./mcp-server.js` (extend the existing import), add above `createGatewayApp`:

```ts
function requestId(body: unknown): string | number | null {
  const id =
    typeof body === "object" && body !== null
      ? (body as { id?: unknown }).id
      : undefined

  return typeof id === "string" || typeof id === "number" ? id : null
}
```

and replace the `if (method === "initialize") { ... }` block, and the comment above it, with:

```ts
      // `initialize` otherwise has no reason to touch the API. Probe the admin
      // identity endpoint that tools/list uses, so a JWT-shaped but invalid or
      // expired token gets the OAuth challenge, and a valid token that is not
      // a quiz admin's is told so, before the client considers the MCP session
      // established.
      if (method === "initialize") {
        try {
          await api.get("/api/admin/me")
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) {
            sendChallenge(res, config)

            return
          }

          if (error instanceof ApiError && error.status === 403) {
            res.status(403).json({
              jsonrpc: "2.0",
              id: requestId(req.body),
              error: { code: -32001, message: NOT_ADMIN_MESSAGE },
            })

            return
          }
        }
      }
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/mcp test`
Expected: PASS (all MCP suites; `test` runs `vitest run --exclude dist/**`).

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src/protocol/create-app.ts packages/mcp/src/protocol/create-app.test.ts
git commit -m "feat(mcp): initialize probes /api/admin/me; 403 says the account is not a quiz admin"
```

---

### Task 19: Documentation: OpenAPI, README, superseded note

**Files:**
- Modify: `docs/api/openapi.yaml`, `README.md`, `docs/superpowers/specs/2026-11-14-mcp-oauth-gateway-design.md`

**Interfaces:** documentation only; every statement must match Tasks 3-18.

- [ ] **Step 1: Edit `docs/api/openapi.yaml`** with these exact replacements (each `old` string occurs once; if an Edit says it is not unique, include the line before it):

1. Identity paragraph. Replace

```yaml
    Every route requires `Authorization: Bearer <jwt>`, verified against the JWKS at
    `auth.icovn.me`. The `sub` claim resolves to a student; a student profile IS a Google
    account, one-to-one. `POST /session` provisions from the token claims — no `GET` ever
    creates state. Admin routes additionally require the `admin` role claim.
```

with

```yaml
    Every route requires `Authorization: Bearer <jwt>`, verified against the JWKS at
    `auth.icovn.me`. The `sub` claim resolves to a student; a student profile IS a Google
    account, one-to-one. `POST /session` provisions from the token claims — no `GET` ever
    creates state.

    Beyond the signature, the server checks the token is fit for this API: `iss` equals the
    configured issuer, `exp` is present and in the future, `aud` is the issuer or
    `https://quiz.icovn.me/mcp`, and `client_id` is the learner client `quiz-web` on student
    routes or an admin client (`quiz-admin-web`, `quiz-admin-mcp`) on `/admin/*` routes. A token
    that is not fit is `401 invalid_token`, or `403 wrong_client` when only its client is wrong.
    During rollout `TOKEN_CHECKS=report` logs those refusals instead of applying them. Service
    tokens are always refused (`403 service_token_refused`).

    Roles are checked on every request. Student routes require `student` in
    `rolesByApp["quiz-web"]` (`403 role_not_granted`). Admin routes require `admin` in
    `rolesByApp["quiz-web"]` or the global admin role (`403 admin_required`). `GET /me` reports
    `isAdmin` by the same rule.
```

2. Replace `        description: Email not permitted by the allowlist.` (under `/session` 403) with `        description: The token holds no `student` role (`role_not_granted`), was issued to another client (`wrong_client`) or is a service token (`service_token_refused`).`

3. Replace in `components.responses.AdminOnly` the line `      description: The token carries no admin role claim.` with `      description: The token holds no quiz admin role (`admin_required`) or was issued to a non-admin client (`wrong_client`).`

4. Insert before `  /admin/overview:`:

```yaml
  /admin/me:
    get:
      tags: [Admin]
      operationId: getAdminMe
      summary: Confirm the token belongs to a quiz admin
      description: |
        Used by the admin app as its sign-in gate and by the MCP gateway on `initialize` and
        `tools/list`. Succeeds only for a token signed by an admin client that holds the quiz
        admin role. Never cached.
      responses:
        "200":
          description: Who the token is and which client signed it.
          content:
            application/json:
              schema: { $ref: "#/components/schemas/AdminMe" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
```

5. Insert before `    SessionResult:` (components/schemas):

```yaml
    AdminMe:
      type: object
      description: The identity behind an admin token.
      required: [subject, email, clientId]
      additionalProperties: false
      properties:
        subject: { type: string }
        email: { type: [string, "null"] }
        clientId: { type: [string, "null"], description: The `client_id` that signed the token. }
```

6. Append one paragraph to each description (use the existing last line of the description as the anchor):
   - `/admin/tests/{testId}/publish`: after `versions, so after this point the content can never change under a recorded score.` add `        A successful publish appends a `test_published` audit row (admin subject and client ID) in the same transaction.`
   - `/admin/tests/import`: after `authoring editor is a later spec.` add `        Appends a `test_imported` audit row in the same transaction.`
   - `/admin/media`: after `the failure mode that prevents is a child hitting Play mid-section and getting a 404.` add `        Appends a `media_uploaded` audit row in the same transaction as the asset row.`

7. `/me` description: replace `Pure read, no side effects. `isAdmin` is not rendered by any student screen — it gates the\n        admin area, which is a separate spec.` with `Pure read, no side effects. `isAdmin` is true for a global admin or the `admin` role under\n        `rolesByApp["quiz-web"]` (the same rule as the admin routes). Needs the `student` role.`

- [ ] **Step 2: Lint the contract**

Run: `pnpm lint:api`
Expected: `Your API description is valid.` (this command worked in the Linux sandbox.)

- [ ] **Step 3: Update `README.md`**: replace the whole `### MCP gateway` section (from that heading up to, not including, `### 🛠️ Without Docker`) with:

````markdown
### MCP gateway (admin)

The MCP gateway is a separate process for the quiz **administrator**; students have no MCP
access. Configure `MCP_PUBLIC_ORIGIN` (the gateway's public origin, `https://quiz.icovn.me`
in production), `MCP_AUTHORIZATION_SERVER` (the OIDC issuer) and `API_BASE_URL` (this API's
origin), then run:

```bash
pnpm dev:mcp
```

It binds to `127.0.0.1:3100` by default (`MCP_BIND_HOST`, `MCP_PORT` to change). It serves
Streamable HTTP at `POST /mcp` and OAuth protected-resource metadata at
`/.well-known/oauth-protected-resource` (with `scopes_supported`). It only calls
`/api/admin/*`, with the caller's own token, so the API stays the authority.

`initialize` and `tools/list` probe `GET /api/admin/me`: an invalid token gets the OAuth
challenge, and a valid token that is not a quiz admin's gets "This account is not a quiz
admin." The tools are read-only: `get_admin_overview`, `list_quizzes`, `get_quiz`,
`export_quiz`, `search_questions`, `list_learners`, `list_attempts`, `get_attempt`,
`get_result_rollups`. List tools take `limit` 1 to 100 (the API's range) and a `cursor`.
`get_attempt` shows a learner's answers and is audited. Errors come back as the API's problem
type, title and violations; never as a token or stack trace.

Add it to Claude Code (client `quiz-admin-mcp` is registered at the sign-in service):

```bash
claude mcp add --transport http --scope user \
  --client-id quiz-admin-mcp --callback-port 8976 \
  quiz-admin https://quiz.icovn.me/mcp
```

The signed-in account needs the `admin` role on the `quiz-web` app (granted in the auth
console) or the global admin role.

#### Token checks (API)

| Variable | Meaning | Default |
| --- | --- | --- |
| `AUTH_ISSUER` | `iss` every token must carry | required (compose: `https://auth.icovn.me`) |
| `TOKEN_CHECKS` | `report` logs what would be refused, `enforce` refuses | `enforce` |
| `STUDENT_CLIENT_IDS` | clients allowed on learner routes | `quiz-web` |
| `ADMIN_CLIENT_IDS` | clients allowed on `/api/admin/*` | `quiz-admin-web,quiz-admin-mcp` |
| `TOKEN_AUDIENCES` | accepted `aud` values | issuer and `https://quiz.icovn.me/mcp` |
| `ADMIN_ROLE` | role under `ACCESS_APP_ID` that makes a quiz admin | `admin` |

Roles are checked on every request regardless of `TOKEN_CHECKS`.
````

- [ ] **Step 4: Mark the old spec superseded.** In `docs/superpowers/specs/2026-11-14-mcp-oauth-gateway-design.md`, directly under the `# OAuth MCP Gateway Design` heading insert:

```markdown
> **Superseded (2026-12-02):** the student-facing tool set below was replaced by the read-only
> admin tool set in `2026-12-01-admin-management-design.md` (Phase 1). The gateway structure,
> edge checks and security constraints still apply.
```

- [ ] **Step 5: Format and commit**

Run: `pnpm exec prettier --check README.md docs/api/openapi.yaml docs/superpowers/plans/2026-12-02-phase-1-security-and-admin-mcp.md` (fix with `prettier --write` on the first two only if `--check` fails; do not reformat unrelated lines).

```bash
git add docs/api/openapi.yaml README.md docs/superpowers/specs/2026-11-14-mcp-oauth-gateway-design.md
git commit -m "docs: token checks, admin me, admin MCP tools, audit rows"
```

---

### Task 20: Full gate

**Files:** none (fixes only if a gate fails; each fix is its own small commit).

- [ ] **Step 1: Typecheck, test, lint**

```bash
cd /Users/liam/projects/typescript-quiz
pnpm typecheck
pnpm test
pnpm lint
```

Expected: all three exit 0. `pnpm typecheck` and `pnpm lint` run `pnpm build` first. `pnpm test` runs Docker-backed suites (needs Docker; see Environment notes). Known interaction to confirm, not fix: the integrated admin screens in `packages/app` call `/api/admin/*` with the learner client's token, which `enforce` now refuses; plan 1b (admin app split) moves them, and until it ships production must stay on `TOKEN_CHECKS=report` (see Rollout).

- [ ] **Step 2: Confirm the working trees and branches**

```bash
git -C /Users/liam/projects/typescript-quiz branch --show-current   # feature/admin-management
git -C /Users/liam/projects/typescript-auth branch --show-current   # feature/quiz-admin-clients
git -C /Users/liam/projects/typescript-quiz status --short          # clean
git -C /Users/liam/projects/typescript-auth status --short          # clean
```

Nothing is pushed. Do not push or merge.

---

## Rollout (owner-run, not part of execution)

A push or merge to `main` deploys production in both repos; every step below is the owner's decision and the deploy-plane steps (`ai-devops`) need the owner's approval.

1. Merge `feature/quiz-admin-clients` in `typescript-auth` (release auth migration 0026; both clients appear at `auth.icovn.me`). The migration runs at service start. Check with a read of `app_registration` that `quiz-admin-web` and `quiz-admin-mcp` exist.
2. In the auth console, grant `admin` on the `quiz-web` app to the administrator (global admins already pass).
3. In `ai-devops`, add to the quiz Helm values: `AUTH_ISSUER=https://auth.icovn.me`, `TOKEN_CHECKS=report`, and optionally the client-id and audience variables (defaults match). Also the `ADMIN_HOST` setting and the DNS/tunnel/Kong host `quiz-admin.icovn.me` (spec: deploy-plane work in `ai-devops`).
4. Merge this branch to `main` (releases the quiz app). Role checks apply immediately; old student MCP connections stop working. Keep `TOKEN_CHECKS=report` because the integrated admin in `packages/app` still signs in with the learner client until plan 1b ships.
5. Sign in on the web and through the new connector (`claude mcp add ... quiz-admin`). Watch the API logs for `TokenChecks ... would refuse`; when real use shows none, set `TOKEN_CHECKS=enforce` (after plan 1b if the admin screens are still on the learner client).
6. Remove the `quiz-mcp` client in the auth console (`mcp-gateway` belongs to another app and stays) and republish the MCP guide.

## Interfaces for later plans (1b to 5)

Config keys: `AUTH_ISSUER`, `TOKEN_CHECKS`, `STUDENT_CLIENT_IDS`, `ADMIN_CLIENT_IDS`, `TOKEN_AUDIENCES`, `ACCESS_APP_ID`, `ACCESS_ROLE`, `ADMIN_ROLE`; `ServerConfig.auth: AuthPolicy` (`packages/server/src/auth/auth-policy.ts`).

Server exports:
- `AUTH_POLICY` token and `AuthPolicy` (inject with `@Inject(AUTH_POLICY)`); `isQuizAdmin(claims, policy)`, `hasStudentRole(claims, policy)`, `applyTokenChecks(request, kind, policy)`, `readTokenFacts`, `tokenRefusals` (`src/auth/token-policy.ts`).
- Guards: `JwksGuard` (authentication, service-token refusal), `StudentGuard`, `AdminGuard`; every new controller must use `@UseGuards(JwksGuard, StudentGuard)` or `@UseGuards(JwksGuard, AdminGuard)` or `@PublicRoute("reason")` (`src/auth/public-route.decorator.ts`), or `test/route-inventory.e2e.test.ts` fails. Plan 3 adds `student_disabled` to `StudentGuard`; plan 2's upload-token route adds its own guard and must be registered in the inventory test's allowed decisions (extend `Decision` and `decide`).
- Problems (`src/auth/problems.ts`): `invalidTokenError`, `wrongClientError`, `serviceTokenRefusedError`, `roleNotGrantedError`, `adminRequiredError`.
- `GET /api/admin/me` -> `AdminMe { subject; email; clientId }` (the admin app's sign-in gate in plan 1b).
- Audit: `AuditActor { subject; clientId }` and `insertAdminAudit(db, actor, entry)` from `@pp/db/admin`; the controller helper `actorOf(request)` in `admin.controller.ts`. Plans 2 to 4 audit every new admin change through `insertAdminAudit` with the transaction client. Still to convert to the actor form (clientId in metadata, same transaction): the existing draft-question patch (`admin.service.patchDraftQuestion`, which audits after commit), `attempt_detail_viewed`, and the math-import audit.
- Test helpers: `createTestApp({ tokenChecks })`, `MintOptions` (`clientId`, `issuer`, `audience`, `expiresAt`, `serviceAccount`, `rolesByApp`, `isAdmin`), `TEST_ISSUER` (`packages/server/test/helpers`). An `isAdmin` token defaults to client `quiz-admin-web`; pass `clientId: "quiz-web"` to use it on a learner route.

MCP exports (`packages/mcp/src/protocol/admin-tools.ts`): `AdminTool`, `adminTools`, `ADMIN_LIST_LIMIT`; `defineTool` is the pattern for plans 2 to 4 (write tools add `destructiveHint` and a non-GET client method; the client's `/api/admin/` allowlist in `src/api/client.ts` must stay). `ApiError.problem` carries `ProblemSummary` to Claude. `NOT_ADMIN_MESSAGE` and `buildMcpServer` are in `mcp-server.ts`. The MCP package has `@pp/common` as a devDependency for the limit-pinning test only.

Auth: clients `quiz-admin-web` (redirect `https://quiz-admin.icovn.me/auth/callback`, `http://localhost:5174/auth/callback`) and `quiz-admin-mcp`; role `admin` on `quiz-web`.

## Self-review

- Spec coverage: token checks (Tasks 3, 4, 6, 8); roles on every request and `isQuizAdmin` (4, 6, 7, 10); route inventory (9); migration 0026 (1, 2); `upsertStudentBySubject` (11); audit rows for publish, import, media (12, 13); `scopes_supported` (14); `GET /api/admin/me` (10); MCP tools, client allowlist, probe, limits, `readOnlyHint`, problem errors (15 to 18); docs and openapi (19); gate (20); rollout phase 1 steps 1 to 6 (Rollout section). Out of this plan by design: the admin web app (1b), the patch audit's same-transaction conversion (phase 2).
- Placeholders: none; every step has code or an exact command.
- Names: `AuthPolicy`, `AUTH_POLICY`, `applyTokenChecks`, `isQuizAdmin`, `hasStudentRole`, `AuditActor`, `insertAdminAudit`, `adminTools`, `ADMIN_LIST_LIMIT`, `NOT_ADMIN_MESSAGE`, `summarizeProblem` are spelled the same in every task that uses them.
