# Phase 3a: Learners and Assignment, Database, API and Enforcement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an admin pause and resume a learner, edit their profile, hide a quiz from everyone but the learners it is assigned to, and give each assignment an optional due date, with every rule enforced by the API and every change audited.

**Architecture:** Migration 1019 adds `student.disabled_at`, `test.visibility` and `test_assignment`. One SQL predicate (`visibleToStudentSql`) answers "may this learner see this quiz" for the library list, the brief (and through it the offline bundle) and the start of a new attempt, and is never applied to resume or offline sync. `StudentGuard` (plan 1) gains a per-request `student_disabled` check. Admin writes call repository functions that insert the audit row in the same transaction; the controllers only validate with `@pp/common` schemas and map outcomes to problems.

**Tech Stack:** NestJS 11, TypeScript 6 (ESM), PostgreSQL 16, node-pg-migrate 8 (`.cjs`), Vitest 4 with Testcontainers, Zod 4, `@liam-workspace/node-postgres` (`withTransaction`).

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 3, Errors and audit, Testing). Earlier plans: `2026-12-02-phase-1-security-and-admin-mcp.md` (StudentGuard, AdminGuard, `insertAdminAudit`), `2026-12-02-phase-1b-admin-app-split.md`, plan 2 (`2026-12-02-phase-2-quizzes-questions-media*.md`, migration 1018).

**Split in three files, run in order.** This file (a) is database, API, enforcement and OpenAPI (Tasks 1-12). **`2026-12-02-phase-3-learners-and-assignment-b.md` continues it** (MCP tools and the learner app), and file b is continued by `...-c.md` (admin screens). Files b and c assume this file is merged on the branch. Branch `feature/admin-management` stays checked out. **Never push, merge or switch branches** (a push to `main` deploys production).

## Environment notes (verified 2026-12-02)

- `vitest` runs here. Real-PostgreSQL tests start Testcontainers `postgres:16-alpine`; **each db test FILE takes about 70 s to start**, so per-task commands run only touched files (`cd packages/db && npx vitest run test/<file>.test.ts`, same in `packages/server`). Full suites only in Task 12.
- `pnpm install` is impossible here (no registry token): **this plan adds no dependency.** `@pp/server` reads `@pp/db` and `@pp/common` from `dist`: after editing their `src`, run `pnpm --filter @pp/common build && pnpm --filter @pp/db build`.
- Style (enforced by `pnpm lint`): no semicolons, double quotes, trailing commas, 80 columns, oxlint rules (`curly`, `max-params` 3, `init-declarations`, blank lines around `if`/`return`, no nested ternary). **Code blocks are compact:** after pasting a task's files run `pnpm exec oxlint --fix <paths> && pnpm exec prettier --write <paths>`.

## Conventions assumed from plans 1 and 2

| Assumed | From | If different |
| --- | --- | --- |
| `insertAdminAudit(db, actor, { action, resourceType, resourceId, metadata? })` and `AuditActor = { subject: string; clientId: string \| null }` exported from `@pp/db/admin`; `clientId` is merged into `metadata` | plan 1 task 12 | Adapt the call sites in Tasks 6 and 7. |
| `request.claims.clientId` on `JwtClaims`; `StudentGuard` (`src/auth/student.guard.ts`) and problem factories (`src/auth/problems.ts`) | plan 1 tasks 6, 13 | Adapt `actor.ts` (Task 9) and Task 8. |
| Plan 2's `test/helpers/authoring.ts` (`ACTOR`) is separate from this plan's `test/helpers/access.ts`; both may exist | plan 2 | none |
| Test helpers `createTestApp({ now })`, `app.mint({ sub, email, isAdmin?, rolesByApp?, clientId? })` (an `isAdmin` token defaults to client `quiz-admin-web`), `provisionStudent(app, sub)` (existing, in `write-fixture.ts`) | plan 1 task 5 | Adapt tests only. |
| **Plan 2 runs first.** Its task 15 adds `t.archived_at IS NULL` to `PAGE_QUERY` and `TEST_BRIEF_QUERY` and an `archivedSlug` / `refuseIfArchived` pair to `startOrResumeAttempt`; Tasks 3 and 4 edit exactly those lines (read from plan 2's `-a4` file) and keep its filter | plan 2 `-a4` task 15 | If the lines differ, put this plan's predicate beside plan 2's filter and keep both. |
| Plan 2's migration is `1018`; this one is `1019` | spec | node-pg-migrate refuses out-of-order runs: run plan 2 first. |

## Global Constraints

Copied from the spec:

- **Disable:** every student route returns 403 `student_disabled` from the next request. An admin cannot disable their own profile.
- **Visibility:** each quiz is `everyone` (default, today's behaviour) or `assigned`. **Assignment:** quiz, learner, optional due date, who assigned it; unique per quiz and learner; the due date is shown and never blocks.
- Access is enforced in the library list, the quiz detail, starting an attempt and the offline bundle. It is **not** enforced when resuming an attempt or syncing offline work, so nothing a child has done is lost. Past results stay visible after unassigning.
- A learner appears after their first sign-in; invitations and roles stay in the auth console.
- Migration 1019: `student.disabled_at`; `test.visibility`; table `test_assignment`, unique per quiz and learner.
- Under `/api/admin`: `GET /learners/:id` (profile, status, assignments, attempts); `PATCH /learners/:id` (name, level, disabled); `PUT /tests/:testId/visibility`; `GET /tests/:testId/assignments`; `PUT`, `DELETE /tests/:testId/assignments/:studentId`. The learners list gains status. `docs/api/openapi.yaml` is updated with every change.
- Every admin change inserts an audit row **in the same transaction**, with the admin subject and the client ID. API errors keep the problem format. Every phase passes `pnpm typecheck`, `pnpm test`, `pnpm lint`.

## Review Focus

1. A paused learner's token stops working on the **very next request without signing in again**, including `POST /api/session` and offline sync, and a later sign-in must not un-pause them (`upsertStudentBySubject` leaves `disabled_at` alone). Tasks 2, 8.
2. A hidden quiz stays reachable for a child **already inside it**: the library and the rules screen still show it, and `POST /attempts` resumes; only a **new** attempt is refused, and a timed-out attempt is not silently replaced by a fresh one. Tasks 3, 4, 11.
3. An admin cannot pause their own profile by any path, and the refusal changes nothing (not even a rename sent in the same patch). Tasks 7, 9.
4. A failing audit insert rolls back the change it describes, and a no-op call (same due date, visibility or name) writes no audit row. Tasks 6, 7.
5. Hostile input: a name with a NUL byte or lone surrogate, due dates `0001-01-01`, `2026-02-30`, `2026-12-03T10:00`, a non-UUID path id, an unknown body key: always a 400 or 404 problem, never a 500. Tasks 5, 9, 10.

## File structure

Database (`packages/db`): create `migrations/1019_learners_and_assignment.cjs`, `src/repositories/{access,admin-access,admin-learner}.repository.ts`; modify `student.repository.ts`, `catalog.repository.ts`, `attempt.repository.ts`, `admin-read.repository.ts`, `src/admin.ts`, `src/index.ts`; tests `learners-assignment-schema`, `student-disabled`, `assignment-enforcement`, `admin-access`, `admin-learner`, helper `test/helpers/access.ts`. Common: modify `src/admin-contract.ts`, test `src/admin-contract.test.ts`. Server: create `src/admin/{params,actor,learners.service,learners.controller,assignments.service,assignments.controller}.ts`, modify `admin.module.ts`, `src/auth/{student.guard,problems}.ts`; tests `student-disabled.e2e`, `admin-learners.e2e`, `admin-assignments.e2e`, `assignment-access.e2e`, modify `auth.e2e`. Docs: `docs/api/openapi.yaml`, `docs/db/schema.sql`.

---

### Task 1: Migration 1019

**Files:**
- Create: `packages/db/migrations/1019_learners_and_assignment.cjs`; modify: `docs/db/schema.sql`
- Test: `packages/db/test/learners-assignment-schema.test.ts`

**Interfaces:**
- Produces: `student.disabled_at timestamptz NULL`; `test.visibility text NOT NULL DEFAULT 'everyone'` (check `everyone|assigned`, constraint `test_visibility_known`); `test_assignment(id, test_id -> test ON DELETE CASCADE, student_id -> student ON DELETE CASCADE, due_date date NULL, assigned_by text NOT NULL, created_at, updated_at)` with `test_assignment_unique UNIQUE (test_id, student_id)` and index `test_assignment_student_idx`.

- [ ] **Step 1: Write the failing test**

```ts
import { randomUUID } from "node:crypto"
import { describe, expect, it } from "vitest"
import { withDatabase } from "./helpers/database.js"
import { seedPublishedTest } from "./helpers/fixtures.js"

const assign = `INSERT INTO test_assignment (test_id, student_id, assigned_by, due_date)
                VALUES ($1, $2, $3, $4)`

describe("migration 1019: learners and assignment", () => {
  it("starts students active and quizzes open; rejects an unknown visibility", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const s = await pool.query(`SELECT disabled_at FROM student WHERE id = $1`, [fx.studentId])
      const t = await pool.query(`SELECT visibility FROM test WHERE id = $1`, [fx.testId])
      expect(s.rows[0].disabled_at).toBeNull()
      expect(t.rows[0].visibility).toBe("everyone")
      await expect(pool.query(`UPDATE test SET visibility = 'hidden' WHERE id = $1`, [fx.testId])).rejects.toMatchObject({ constraint: "test_visibility_known" })
    })
  }, 120_000)

  it("holds one assignment per quiz and learner, no blank assigner, a due date is a day", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      await pool.query(assign, [fx.testId, fx.studentId, "admin-1", "2026-12-03"])
      const day = await pool.query(`SELECT due_date::text AS due FROM test_assignment`)
      expect(day.rows[0].due).toBe("2026-12-03")
      await expect(pool.query(assign, [fx.testId, fx.studentId, "admin-2", null])).rejects.toMatchObject({ code: "23505", constraint: "test_assignment_unique" })
      const other = randomUUID()
      await pool.query(`INSERT INTO student (id, subject_claim, email, display_name) VALUES ($1, 'sub-b', 'b@example.test', 'B')`, [other])
      await expect(pool.query(assign, [fx.testId, other, "  ", null])).rejects.toThrow()
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/learners-assignment-schema.test.ts`
Expected: FAIL with `column "disabled_at" does not exist`.

- [ ] **Step 3: Write the migration** (`migrations/1019_learners_and_assignment.cjs`)

```js
/* eslint-disable camelcase, typescript/no-unsafe-call, typescript/no-unsafe-member-access */
exports.shorthands = undefined

exports.up = (pgm) => {
  pgm.sql(`
-- A paused learner (NULL = active): the quiz API refuses every learner route.
ALTER TABLE student ADD COLUMN disabled_at timestamptz;

-- 'assigned' hides the quiz from every learner without a test_assignment row.
ALTER TABLE test
    ADD COLUMN visibility text NOT NULL DEFAULT 'everyone',
    ADD CONSTRAINT test_visibility_known CHECK (visibility IN ('everyone', 'assigned'));

-- due_date is a calendar day: shown to the learner, never enforced.
-- assigned_by is the admin subject (a claim, not a foreign key).
CREATE TABLE test_assignment (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    test_id      uuid        NOT NULL REFERENCES test (id) ON DELETE CASCADE,
    student_id   uuid        NOT NULL REFERENCES student (id) ON DELETE CASCADE,
    due_date     date,
    assigned_by  text        NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT test_assignment_unique UNIQUE (test_id, student_id),
    CONSTRAINT test_assignment_assigned_by_not_blank CHECK (length(btrim(assigned_by)) > 0)
);
CREATE INDEX test_assignment_student_idx ON test_assignment (student_id);
  `)
}

exports.down = (pgm) => {
  pgm.sql(`
DROP TABLE test_assignment;
ALTER TABLE test DROP CONSTRAINT test_visibility_known, DROP COLUMN visibility;
ALTER TABLE student DROP COLUMN disabled_at;
  `)
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/learners-assignment-schema.test.ts`
Expected: PASS, 2 tests.

- [ ] **Step 5: Mirror it in `docs/db/schema.sql`**

In `CREATE TABLE student` add after the `level` line: `    disabled_at    timestamptz,                     -- null = active; set by an admin's "pause access"`. In `CREATE TABLE test` add next to `current_version_id` the column `    visibility          text        NOT NULL DEFAULT 'everyone',` and the constraint `    CONSTRAINT test_visibility_known CHECK (visibility IN ('everyone', 'assigned')),` before `test_slug_not_blank` (plan 2 may have edited nearby lines: keep the new lines inside the same table). Append the `test_assignment` table and its index (copy them from the migration, with a comment that the table is read by the library, brief, attempt start and offline bundle when `visibility = 'assigned'` and never when resuming or syncing).

- [ ] **Step 6: Commit**

```bash
git add packages/db/migrations/1019_learners_and_assignment.cjs packages/db/test/learners-assignment-schema.test.ts docs/db/schema.sql
git commit -m "feat(db): migration 1019, learner pause, quiz visibility and assignment"
```

---

### Task 2: A paused learner in the student repository

**Files:**
- Modify: `packages/db/src/repositories/student.repository.ts`, `packages/db/src/index.ts`
- Test: `packages/db/test/student-disabled.test.ts`

**Interfaces:**
- Produces: `StudentRow.disabledAt: Date | null`; `isStudentDisabled(db: PgQueryable, subjectClaim: string): Promise<boolean>` (false for an unknown subject) exported from `@pp/db`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest"
import { findStudentBySubject, isStudentDisabled, upsertStudentBySubject } from "../src/repositories/student.repository.js"
import { withDatabase } from "./helpers/database.js"

const ID = { subjectClaim: "sub-kid", email: "kid@example.test", displayName: "Kid" }

describe("a paused learner", () => {
  it("is active by default, unknown subjects are not disabled, sign-in cannot clear a pause", async () => {
    await withDatabase(async (pool) => {
      const { student } = await upsertStudentBySubject(pool, ID)
      expect(student.disabledAt).toBeNull()
      expect(await isStudentDisabled(pool, "sub-kid")).toBe(false)
      expect(await isStudentDisabled(pool, "nobody")).toBe(false)
      await pool.query(`UPDATE student SET disabled_at = now() WHERE id = $1`, [student.id])
      expect(await isStudentDisabled(pool, "sub-kid")).toBe(true)
      // The provisioning upsert runs at every sign-in: it must keep the pause.
      const again = await upsertStudentBySubject(pool, { ...ID, email: "new@example.test" })
      expect(again.created).toBe(false)
      expect(again.student.disabledAt).not.toBeNull()
      expect((await findStudentBySubject(pool, "sub-kid"))?.disabledAt).not.toBeNull()
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/student-disabled.test.ts`
Expected: FAIL: `isStudentDisabled` is not exported.

- [ ] **Step 3: Implement**

`student.repository.ts`: add `disabledAt: Date | null` to `StudentRow`, `disabled_at: Date | null` to `StudentDbRow`, `disabledAt: row.disabled_at,` to `toStudent`; set `const COLUMNS = \`id, subject_claim, email, display_name, picture_url, level, disabled_at\``; add:

```ts
/**
 * One small read, made on every learner request by `StudentGuard`. A subject
 * with no row (first sign-in, `POST /session` not yet called) is not paused.
 * The UPSERT never mentions `disabled_at`, which is what keeps a pause across
 * sign-ins.
 */
export async function isStudentDisabled(
  db: PgQueryable,
  subjectClaim: string,
): Promise<boolean> {
  const { rows } = await db.query<{ disabled: boolean }>(
    `SELECT disabled_at IS NOT NULL AS disabled FROM student WHERE subject_claim = $1`,
    [subjectClaim],
  )

  return rows.length > 0 && rows[0].disabled
}
```

`index.ts`: import and export `isStudentDisabled` next to `findStudentBySubject`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/student-disabled.test.ts test/student-repository.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test/student-disabled.test.ts
git commit -m "feat(db): a paused learner is readable per request"
```

---

### Task 3: Visibility in the library list, the brief and the offline bundle

**Files:**
- Create: `packages/db/src/repositories/access.repository.ts`, `packages/db/test/helpers/access.ts`
- Modify: `packages/db/src/repositories/catalog.repository.ts`
- Test: `packages/db/test/assignment-enforcement.test.ts`

**Interfaces:**
- Consumes: Task 1; fixture `seedPublishedTest(pool)` (student Tom, slug `practice-test-04`).
- Produces: `visibleToStudentSql(testAlias: string, studentParam: string): string` (the single predicate, ANDed with plan 2's archive filter); `TestCardRow.assigned: boolean`, `TestCardRow.dueDate: string | null` (`YYYY-MM-DD`); `listPublishedTests` lists a quiz when it is visible **or** the learner has an in-progress attempt on it; `loadTestBrief` (so `loadOfflineBundle`) returns `null` when not visible and the learner has no attempt in progress on it. Test helpers: `ACTOR`, `addStudent(pool, name)`, `setVisibility(pool, testId, v)`, `assignRow(pool, testId, studentId, dueDate?)`, `finishAttempt(pool, studentId, versionId, at?)`.

- [ ] **Step 1: Write the helpers and the failing test**

`test/helpers/access.ts`:

```ts
import { randomUUID } from "node:crypto"
import type pg from "pg"
import { finalizeAttempt } from "../../src/repositories/attempt.repository.js"

export const ACTOR = { subject: "oidc|admin-1", clientId: "quiz-admin-mcp" }

export async function addStudent(pool: pg.Pool, name: string): Promise<string> {
  const id = randomUUID()
  await pool.query(`INSERT INTO student (id, subject_claim, email, display_name) VALUES ($1, $2, $3, $4)`, [id, `sub-${id}`, `${name.toLowerCase()}@example.test`, name])
  return id
}

export async function setVisibility(pool: pg.Pool, testId: string, visibility: "everyone" | "assigned"): Promise<void> {
  await pool.query(`UPDATE test SET visibility = $2 WHERE id = $1`, [testId, visibility])
}

export async function assignRow(pool: pg.Pool, testId: string, studentId: string, dueDate: string | null = null): Promise<void> {
  await pool.query(`INSERT INTO test_assignment (test_id, student_id, assigned_by, due_date) VALUES ($1, $2, 'oidc|admin-1', $3)`, [testId, studentId, dueDate])
}

/** A submitted attempt, finished at `at` (default: two hours ago). */
export async function finishAttempt(pool: pg.Pool, studentId: string, versionId: string, at: Date = new Date(Date.now() - 2 * 3_600_000)): Promise<string> {
  const id = randomUUID()
  await pool.query(
    `INSERT INTO attempt (id, student_id, test_version_id, status, started_at, expires_at)
     VALUES ($1, $2, $3, 'in_progress', $4::timestamptz - interval '30 minutes', $4)`,
    [id, studentId, versionId, at],
  )
  await finalizeAttempt(pool, { attemptId: id, status: "submitted", submittedAt: at })
  return id
}
```

`test/assignment-enforcement.test.ts` (Task 4 appends a second describe):

```ts
import { describe, expect, it } from "vitest"
import { listPublishedTests, loadTestBrief } from "../src/repositories/catalog.repository.js"
import { loadOfflineBundle } from "../src/repositories/offline-bundle.repository.js"
import { addStudent, assignRow, setVisibility } from "./helpers/access.js"
import { withDatabase } from "./helpers/database.js"
import { seedPublishedTest } from "./helpers/fixtures.js"

const page = { limit: 20, cursor: null }

describe("who sees a quiz: library list, brief, offline bundle", () => {
  it("shows an open quiz to everyone; an assignment on it only adds the due date", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addStudent(pool, "Other")
      await assignRow(pool, fx.testId, fx.studentId, "2026-12-03")
      const mine = await listPublishedTests(pool, { studentId: fx.studentId, ...page })
      const theirs = await listPublishedTests(pool, { studentId: other, ...page })
      expect(mine.tests[0]).toMatchObject({ assigned: true, dueDate: "2026-12-03" })
      expect(theirs.tests[0]).toMatchObject({ assigned: false, dueDate: null })
      expect(await loadTestBrief(pool, { slug: fx.slug, studentId: other })).not.toBeNull()
    })
  }, 120_000)

  it("hides an 'assigned' quiz from an unassigned learner in all three places, not from the assigned one", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addStudent(pool, "Other")
      await setVisibility(pool, fx.testId, "assigned")
      await assignRow(pool, fx.testId, fx.studentId)
      const seen = async (studentId: string) => ({
        list: (await listPublishedTests(pool, { studentId, ...page })).tests.length,
        brief: (await loadTestBrief(pool, { slug: fx.slug, studentId })) !== null,
        bundle: (await loadOfflineBundle(pool, { slug: fx.slug, studentId })) !== null,
      })
      expect(await seen(fx.studentId)).toEqual({ list: 1, brief: true, bundle: true })
      expect(await seen(other)).toEqual({ list: 0, brief: false, bundle: false })
    })
  }, 120_000)

  it("keeps a hidden quiz in the library while the learner is inside an attempt", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      await pool.query(`INSERT INTO attempt (student_id, test_version_id, status) VALUES ($1, $2, 'in_progress')`, [fx.studentId, fx.versionId])
      await setVisibility(pool, fx.testId, "assigned")
      const { tests } = await listPublishedTests(pool, { studentId: fx.studentId, ...page })
      expect(tests).toHaveLength(1)
      expect(tests[0].inProgressAttemptId).not.toBeNull()
      expect(await loadTestBrief(pool, { slug: fx.slug, studentId: fx.studentId })).not.toBeNull()
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/assignment-enforcement.test.ts`
Expected: FAIL: `assigned` is `undefined`.

- [ ] **Step 3: Implement**

`src/repositories/access.repository.ts`:

```ts
/**
 * The ONE definition of "this learner may see this quiz". `studentParam` is a
 * positional parameter such as `$4`. Used by the library list, the brief (and
 * through it the offline bundle) and the start of a NEW attempt; never when
 * resuming or syncing, so nothing a child did is lost by hiding a quiz later.
 * Plan 2's archive filter is ANDed beside this, not folded into it.
 */
export function visibleToStudentSql(testAlias: string, studentParam: string): string {
  return `(${testAlias}.visibility = 'everyone' OR EXISTS (
    SELECT 1 FROM test_assignment visible_ta
     WHERE visible_ta.test_id = ${testAlias}.id
       AND visible_ta.student_id = ${studentParam}::uuid))`
}
```

`catalog.repository.ts` (plan 2 task 15 already added `t.archived_at IS NULL` to these two queries; keep it): add `import { visibleToStudentSql } from "./access.repository.js"`. `TestCardRow` gains (after `bestAttempt`) `assigned: boolean` and `dueDate: string | null` (doc comment: assigned to this learner; the due date is shown, never enforced). `CatalogPageDbRow` gains `assigned: boolean`, `due_date: string | null`; `toTestCard` adds `assigned: row.assigned,` `dueDate: row.due_date,`. In `PAGE_QUERY` make three replacements:

1. `    SELECT t.id, t.slug, tv.id AS version_id, tv.title, tv.level, tv.duration_seconds` and the two lines under it (`FROM test t`, `JOIN test_version tv ...`) become:

```sql
    SELECT t.id, t.slug, tv.id AS version_id, tv.title, tv.level, tv.duration_seconds,
           ta.id IS NOT NULL AS assigned, ta.due_date::text AS due_date
      FROM test t
      JOIN test_version tv ON tv.id = t.current_version_id AND tv.published_at IS NOT NULL
      LEFT JOIN test_assignment ta ON ta.test_id = t.id AND ta.student_id = $4
```

2. The `WHERE` line (after plan 2: `     WHERE t.archived_at IS NULL AND ($2::text IS NULL OR (tv.title, t.id) > ($2::text, $3::uuid))`) becomes:

```ts
     WHERE t.archived_at IS NULL
       AND (${visibleToStudentSql("t", "$4")}
            -- A child inside an attempt keeps the quiz so they can carry on.
            OR EXISTS (SELECT 1 FROM attempt live
                         JOIN test_version live_tv ON live_tv.id = live.test_version_id
                        WHERE live.student_id = $4 AND live_tv.test_id = t.id
                          AND live.status = 'in_progress'))
       AND ($2::text IS NULL OR (tv.title, t.id) > ($2::text, $3::uuid))
```

3. The outer `SELECT page.id, page.slug, page.version_id, page.title, page.level, page.duration_seconds,` gets a second line `         page.assigned, page.due_date,`.

In `TEST_BRIEF_QUERY` the last line (after plan 2: `   WHERE t.slug = $1 AND (t.archived_at IS NULL OR ip.attempt_id IS NOT NULL)`) gets one more line under it, so a child inside an attempt still reaches the rules (as plan 2 does for an archived quiz):

```ts
     AND (${visibleToStudentSql("t", "$2")} OR ip.attempt_id IS NOT NULL)
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/assignment-enforcement.test.ts test/catalog-repository.test.ts test/offline-bundle-repository.test.ts`
Expected: PASS. If an existing test compares a whole `TestCardRow` with `toEqual`, add `assigned: false, dueDate: null`.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test
git commit -m "feat(db): quiz visibility and assignment in the library, brief and offline bundle"
```

---

### Task 4: Starting a new attempt is gated; resuming and syncing are not

**Files:**
- Modify: `packages/db/src/repositories/attempt.repository.ts`
- Test: `packages/db/test/assignment-enforcement.test.ts` (append)

**Interfaces:**
- Consumes: `visibleToStudentSql` (Task 3); `TestNotFoundError`; plan 2 task 15's `archivedSlug` input and `refuseIfArchived` in `attempt.repository.ts`, which this task extends.
- Produces: `startOrResumeAttempt` throws `TestNotFoundError` when it would **create** an attempt on a quiz the learner may not see; it still resumes a live attempt. A timed-out attempt is not replaced by a new one (the refusal rolls back, so it stays `in_progress` and is finalised the next time it is read, exactly as plan 2 does for an archived quiz). `createOfflineAttempt` is unchanged and proved ungated.

- [ ] **Step 1: Write the failing tests** (append; add the imports)

```ts
import { randomUUID } from "node:crypto"
import { startOrResumeAttempt, TestNotFoundError } from "../src/repositories/attempt.repository.js"
import { listAttemptHistory } from "../src/repositories/attempt-result.repository.js"
import { createOfflineAttempt } from "../src/repositories/offline-journal.repository.js"
import { finishAttempt } from "./helpers/access.js"

describe("starting, resuming and syncing under a hidden quiz", () => {
  const start = (pool: import("pg").Pool, studentId: string, slug: string) =>
    startOrResumeAttempt(pool, { studentId, slug, now: new Date() })

  it("refuses a new attempt on a hidden quiz, allows it once assigned", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      await setVisibility(pool, fx.testId, "assigned")
      await expect(start(pool, fx.studentId, fx.slug)).rejects.toBeInstanceOf(TestNotFoundError)
      expect((await pool.query(`SELECT count(*)::int AS n FROM attempt`)).rows[0].n).toBe(0)
      await assignRow(pool, fx.testId, fx.studentId)
      expect((await start(pool, fx.studentId, fx.slug)).resumed).toBe(false)
    })
  }, 120_000)

  it("RESUMES a live attempt after the quiz is hidden and the learner unassigned", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const first = await start(pool, fx.studentId, fx.slug)
      await setVisibility(pool, fx.testId, "assigned")
      const again = await start(pool, fx.studentId, fx.slug)
      expect(again.resumed).toBe(true)
      expect(again.attempt.id).toBe(first.attempt.id)
    })
  }, 120_000)

  it("does not replace a timed-out attempt by a new one on a hidden quiz", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const stale = randomUUID()
      await pool.query(
        `INSERT INTO attempt (id, student_id, test_version_id, status, started_at, expires_at)
         VALUES ($1, $2, $3, 'in_progress', now() - interval '2 hours', now() - interval '1 hour')`,
        [stale, fx.studentId, fx.versionId],
      )
      await setVisibility(pool, fx.testId, "assigned")
      await expect(start(pool, fx.studentId, fx.slug)).rejects.toBeInstanceOf(TestNotFoundError)
      // Rolled back: still in progress, finalised lazily when next read.
      expect((await pool.query(`SELECT status FROM attempt WHERE id = $1`, [stale])).rows[0].status).toBe("in_progress")
      expect((await pool.query(`SELECT count(*)::int AS n FROM attempt`)).rows[0].n).toBe(1)
    })
  }, 120_000)

  it("adopts an offline attempt for a hidden quiz, and keeps past results", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      await finishAttempt(pool, fx.studentId, fx.versionId)
      await setVisibility(pool, fx.testId, "assigned")
      const outcome = await createOfflineAttempt(pool, { attemptId: randomUUID(), studentId: fx.studentId, testVersionId: fx.versionId, slug: fx.slug, now: new Date() })
      expect(outcome).toEqual({ kind: "created" })
      const history = await listAttemptHistory(pool, { studentId: fx.studentId, status: "finished", limit: 20, cursor: null })
      expect(history.attempts).toHaveLength(1)
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/assignment-enforcement.test.ts`
Expected: FAIL: the first new test starts an attempt instead of throwing.

- [ ] **Step 3: Implement** in `attempt.repository.ts`

Plan 2 task 15 already made `startOrResumeAttempt` read `archived`, pass `archivedSlug` into `startOrResumeInTransaction`, and call `refuseIfArchived(input)` before each of the two `createAttempt` returns. This task adds the same kind of refusal for a hidden quiz through those same seams, so resuming a live attempt (which never reaches those calls) stays ungated.

Add `import { visibleToStudentSql } from "./access.repository.js"`. In `startOrResumeAttempt` replace plan 2's first query and the `[{ version_id: versionId, archived }]` destructuring with:

```ts
  const { rows: versionRows } = await db.query<{ version_id: string; archived: boolean; visible: boolean }>(
    `SELECT tv.id AS version_id, (t.archived_at IS NOT NULL) AS archived,
            ${visibleToStudentSql("t", "$2")} AS visible
       FROM test t
       JOIN test_version tv ON tv.id = t.current_version_id AND tv.published_at IS NOT NULL
      WHERE t.slug = $1`,
    [input.slug, input.studentId],
  )

  if (versionRows.length === 0) {
    throw new TestNotFoundError(input.slug)
  }

  const [{ version_id: versionId, archived, visible }] = versionRows
```

and add `hiddenSlug: visible ? null : input.slug,` next to `archivedSlug: archived ? input.slug : null,` in the object passed to `startOrResumeInTransaction`; add `hiddenSlug?: string | null` to that function's `input` type. Replace plan 2's `refuseIfArchived` with (same name, so the two call sites stay as they are):

```ts
/**
 * A NEW attempt is refused for an archived quiz (plan 2) and for a quiz that is
 * hidden from this learner (plan 3). A hidden quiz reads like a missing one.
 * Resuming never gets here. The throw rolls the transaction back, so a refused
 * start leaves a timed-out attempt as it was; it is finalised when next read.
 */
function refuseIfArchived(input: { archivedSlug?: string | null; hiddenSlug?: string | null }): void {
  const slug = input.archivedSlug ?? input.hiddenSlug

  if (slug) {
    throw new TestNotFoundError(slug)
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/assignment-enforcement.test.ts test/attempt-repository.test.ts`
Expected: PASS (the second file proves visible-quiz behaviour is unchanged).

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test/assignment-enforcement.test.ts
git commit -m "feat(db): a hidden quiz cannot be started, but a live attempt resumes and sync is untouched"
```

---

### Task 5: Common contract: learner and assignment types, request schemas

**Files:**
- Modify: `packages/common/src/admin-contract.ts`
- Test: `packages/common/src/admin-contract.test.ts` (create, or add the cases to the existing file for this module)

**Interfaces:**
- Produces (from `@pp/common`): `AdminLearnerLevel`, `AdminTestVisibility`, `AdminAssignmentState`; `AdminLearnerSummary` gains `level: AdminLearnerLevel | null`, `disabled: boolean`; `AdminLearnerAssignment { testId; testTitle; dueDate; state; assignedAt }`; `AdminLearnerDetail extends AdminLearnerSummary { createdAt; disabledAt: string | null; isSelf: boolean; assignments; attempts: AdminResultSummary[] }`; `AdminAssignment { id; learnerId; learnerName; learnerEmail; learnerDisabled; dueDate; assignedBy; assignedAt; state }`; `AdminTestAccess { testId; visibility; assignments }`; `adminLearnerPatchSchema`, `AdminLearnerPatch`, `adminVisibilitySchema`, `adminAssignmentSchema` (`{ dueDate: string | null }`, absent = null).

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest"
import { adminAssignmentSchema, adminLearnerPatchSchema, adminVisibilitySchema } from "./admin-contract.js"

describe("learner patch", () => {
  it("accepts a name, a level, null to clear the level, and disabled", () => {
    expect(adminLearnerPatchSchema.parse({ displayName: "  Mia  " })).toEqual({ displayName: "Mia" })
    expect(adminLearnerPatchSchema.parse({ level: null })).toEqual({ level: null })
    expect(adminLearnerPatchSchema.parse({ level: "primary-step-2", disabled: true })).toEqual({ level: "primary-step-2", disabled: true })
  })

  it.each([[{}], [{ displayName: "   " }], [{ displayName: "a\0b" }], [{ displayName: "x".repeat(201) }], [{ displayName: "bad\ud800" }], [{ level: "step-3" }], [{ disabled: "yes" }], [{ email: "x@example.test" }]])("refuses %j", (body) => {
    expect(adminLearnerPatchSchema.safeParse(body).success).toBe(false)
  })
})

describe("visibility and assignment bodies", () => {
  it("takes only everyone or assigned; a missing due date is none; an unknown key is refused", () => {
    expect(adminVisibilitySchema.parse({ visibility: "assigned" })).toEqual({ visibility: "assigned" })
    expect(adminVisibilitySchema.safeParse({ visibility: "all" }).success).toBe(false)
    expect(adminAssignmentSchema.parse({})).toEqual({ dueDate: null })
    expect(adminAssignmentSchema.parse({ dueDate: "2026-12-03" })).toEqual({ dueDate: "2026-12-03" })
    expect(adminAssignmentSchema.safeParse({ dueDate: null, learnerId: "x" }).success).toBe(false)
  })

  it.each(["2026-02-30", "2026-12-03T10:00:00Z", "03/12/2026", "0001-01-01", "9999-12-31", "", 20261203])("refuses the due date %j", (dueDate) => {
    expect(adminAssignmentSchema.safeParse({ dueDate }).success).toBe(false)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/common exec vitest run src/admin-contract.test.ts`
Expected: FAIL: `adminLearnerPatchSchema` is not exported.

- [ ] **Step 3: Implement** in `packages/common/src/admin-contract.ts`

Replace `AdminLearnerSummary` with the version below, then append the rest:

```ts
export type AdminLearnerLevel = "primary-step-1" | "primary-step-2"
export type AdminTestVisibility = "everyone" | "assigned"
export type AdminAssignmentState = "not_started" | "done" | "overdue"

export interface AdminLearnerSummary {
  id: string
  displayName: string
  email: string
  level: AdminLearnerLevel | null
  /** True while an admin has paused this learner's access. */
  disabled: boolean
  attemptCount: number
  lastAttemptAt: string | null
}

export interface AdminLearnerAssignment {
  testId: string
  testTitle: string
  dueDate: string | null
  state: AdminAssignmentState
  assignedAt: string
}

export interface AdminLearnerDetail extends AdminLearnerSummary {
  createdAt: string
  disabledAt: string | null
  /** True when the signed-in admin IS this learner: pausing is refused. */
  isSelf: boolean
  assignments: AdminLearnerAssignment[]
  /** The latest finished attempts (up to 20). */
  attempts: AdminResultSummary[]
}

export interface AdminAssignment {
  id: string
  learnerId: string
  learnerName: string
  learnerEmail: string
  learnerDisabled: boolean
  dueDate: string | null
  assignedBy: string
  assignedAt: string
  state: AdminAssignmentState
}

export interface AdminTestAccess {
  testId: string
  visibility: AdminTestVisibility
  assignments: AdminAssignment[]
}

/** No NUL (PostgreSQL text cannot hold it) and no lone surrogate. */
const cleanName = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => value.isWellFormed() && !value.includes("\0"), {
    message: "contains characters that cannot be stored",
  })

/** A real calendar day within a sane range; never a timestamp. */
const dueDate = z.iso
  .date()
  .refine((day) => day >= "2000-01-01" && day <= "2100-12-31", {
    message: "outside 2000-01-01 to 2100-12-31",
  })

export const adminLearnerPatchSchema = z
  .object({
    displayName: cleanName.optional(),
    level: z.enum(["primary-step-1", "primary-step-2"]).nullable().optional(),
    disabled: z.boolean().optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, {
    message: "at least one field is required",
  })

export type AdminLearnerPatch = z.infer<typeof adminLearnerPatchSchema>

export const adminVisibilitySchema = z
  .object({ visibility: z.enum(["everyone", "assigned"]) })
  .strict()

/** PUT replaces the assignment: no `dueDate` means no due date. */
export const adminAssignmentSchema = z
  .object({ dueDate: dueDate.nullable().default(null) })
  .strict()
```

- [ ] **Step 4: Run to verify it passes, and rebuild**

Run: `pnpm --filter @pp/common exec vitest run src/admin-contract.test.ts && pnpm --filter @pp/common build`
Expected: PASS, build succeeds. If the installed Zod names the date helper differently, use `z.string().date()`; the test cases decide.

- [ ] **Step 5: Commit**

```bash
git add packages/common/src
git commit -m "feat(common): admin learner, visibility and assignment contract"
```

---

### Task 6: Admin access repository: visibility and assignments (audited)

**Files:**
- Create: `packages/db/src/repositories/admin-access.repository.ts`; modify: `packages/db/src/admin.ts`
- Test: `packages/db/test/admin-access.test.ts`

**Interfaces:**
- Consumes: `insertAdminAudit`, `AuditActor` (plan 1); Task 3 helpers.
- Produces (from `@pp/db/admin`): `loadTestAccess(db: PgQueryable, { testId, today }): Promise<AdminTestAccess | null>` (null = no such quiz; `today` is `YYYY-MM-DD`, the caller owns the clock); `setTestVisibility(db: PgPool, { testId, visibility }, actor): Promise<{ testId; visibility; changed: boolean } | null>`; `upsertAssignment(db: PgPool, { testId, studentId, dueDate: string | null }, actor): Promise<AssignOutcome>` where `AssignOutcome = { kind: "test_not_found" } | { kind: "learner_not_found" } | { kind: "ok"; id; created: boolean; changed: boolean; dueDate: string | null }`; `removeAssignment(db: PgPool, { testId, studentId }, actor): Promise<boolean>` (false = was not assigned).
- Audit actions, in the change's transaction, none for a no-op: `quiz_visibility_changed` (resource `test`, metadata `{ from, to }`); `quiz_assigned` (resource `test_assignment`, `{ testId, studentId, dueDate }`); `quiz_assignment_due_changed` (`{ testId, studentId, from, to }`); `quiz_unassigned` (`{ testId, studentId, dueDate }`).
- `state`: `done` if the learner has any finished attempt on any version of the quiz, else `overdue` if `due_date < today`, else `not_started`.

- [ ] **Step 1: Write the failing test**

```ts
import type pg from "pg"
import { describe, expect, it } from "vitest"
import { loadTestAccess, removeAssignment, setTestVisibility, upsertAssignment } from "../src/admin.js"
import { ACTOR, addStudent, finishAttempt } from "./helpers/access.js"
import { withDatabase } from "./helpers/database.js"
import { seedPublishedTest } from "./helpers/fixtures.js"

const NOBODY = "00000000-0000-4000-8000-000000000000"
const BAD_ACTOR = { subject: " ", clientId: null }
const audits = async (pool: pg.Pool) =>
  (await pool.query(`SELECT action, resource_type, resource_id, admin_subject, metadata FROM admin_audit_log ORDER BY created_at, id`)).rows

describe("test visibility", () => {
  it("changes once and audits once; a repeat or an unknown quiz writes nothing", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const set = (testId: string) => setTestVisibility(pool, { testId, visibility: "assigned" }, ACTOR)
      expect(await set(fx.testId)).toEqual({ testId: fx.testId, visibility: "assigned", changed: true })
      expect((await set(fx.testId))?.changed).toBe(false)
      expect(await set(NOBODY)).toBeNull()
      expect(await audits(pool)).toEqual([{ action: "quiz_visibility_changed", resource_type: "test", resource_id: fx.testId, admin_subject: ACTOR.subject, metadata: { from: "everyone", to: "assigned", clientId: ACTOR.clientId } }])
    })
  }, 120_000)

  it("rolls the change back when its audit row cannot be written", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      await expect(setTestVisibility(pool, { testId: fx.testId, visibility: "assigned" }, BAD_ACTOR)).rejects.toThrow()
      expect((await pool.query(`SELECT visibility FROM test WHERE id = $1`, [fx.testId])).rows[0].visibility).toBe("everyone")
    })
  }, 120_000)
})

describe("assignments", () => {
  it("assigns, moves the due date, ignores a repeat; audits only real changes", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const put = (dueDate: string | null) => upsertAssignment(pool, { testId: fx.testId, studentId: fx.studentId, dueDate }, ACTOR)
      expect(await put("2026-12-10")).toMatchObject({ kind: "ok", created: true, changed: true, dueDate: "2026-12-10" })
      expect(await put("2026-12-10")).toMatchObject({ created: false, changed: false })
      expect(await put(null)).toMatchObject({ created: false, changed: true, dueDate: null })
      const rows = await audits(pool)
      expect(rows.map((r) => r.action)).toEqual(["quiz_assigned", "quiz_assignment_due_changed"])
      expect(rows[1].metadata).toMatchObject({ from: "2026-12-10", to: null })
    })
  }, 120_000)

  it("refuses unknown ids without writing; rolls back on an audit failure", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      expect(await upsertAssignment(pool, { testId: NOBODY, studentId: fx.studentId, dueDate: null }, ACTOR)).toEqual({ kind: "test_not_found" })
      expect(await upsertAssignment(pool, { testId: fx.testId, studentId: NOBODY, dueDate: null }, ACTOR)).toEqual({ kind: "learner_not_found" })
      await expect(upsertAssignment(pool, { testId: fx.testId, studentId: fx.studentId, dueDate: null }, BAD_ACTOR)).rejects.toThrow()
      expect((await pool.query(`SELECT count(*)::int AS n FROM test_assignment`)).rows[0].n).toBe(0)
      expect(await audits(pool)).toEqual([])
    })
  }, 120_000)

  it("unassigns once, audits it, and leaves past results", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const ids = { testId: fx.testId, studentId: fx.studentId }
      await upsertAssignment(pool, { ...ids, dueDate: null }, ACTOR)
      await finishAttempt(pool, fx.studentId, fx.versionId)
      expect([await removeAssignment(pool, ids, ACTOR), await removeAssignment(pool, ids, ACTOR)]).toEqual([true, false])
      expect((await audits(pool)).map((r) => r.action)).toEqual(["quiz_assigned", "quiz_unassigned"])
      expect((await pool.query(`SELECT count(*)::int AS n FROM attempt WHERE status <> 'in_progress'`)).rows[0].n).toBe(1)
    })
  }, 120_000)

  it("lists who is assigned: done, overdue, not started, paused", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const late = await addStudent(pool, "Late")
      const early = await addStudent(pool, "Early")
      for (const [studentId, dueDate] of [[fx.studentId, "2026-11-01"], [late, "2026-11-01"], [early, "2026-12-30"]] as const) {
        await upsertAssignment(pool, { testId: fx.testId, studentId, dueDate }, ACTOR)
      }
      await finishAttempt(pool, fx.studentId, fx.versionId)
      await pool.query(`UPDATE student SET disabled_at = now() WHERE id = $1`, [early])
      const access = await loadTestAccess(pool, { testId: fx.testId, today: "2026-12-02" })
      const by = Object.fromEntries((access?.assignments ?? []).map((a) => [a.learnerName, a]))
      expect(access?.visibility).toBe("everyone")
      expect(by.Tom.state).toBe("done")
      expect(by.Late.state).toBe("overdue")
      expect(by.Early).toMatchObject({ state: "not_started", learnerDisabled: true, assignedBy: ACTOR.subject })
      expect(await loadTestAccess(pool, { testId: NOBODY, today: "2026-12-02" })).toBeNull()
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/admin-access.test.ts`
Expected: FAIL: `setTestVisibility` is not exported from `../src/admin.js`.

- [ ] **Step 3: Implement** `src/repositories/admin-access.repository.ts`

```ts
import { withTransaction, type PgPool, type PgQueryable } from "@liam-workspace/node-postgres"
import type { AdminAssignment, AdminTestAccess, AdminTestVisibility } from "@pp/common"
import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"

/** A family has a handful of learners; the cap only bounds a runaway table. */
const ASSIGNMENT_LIST_CAP = 500

interface AssignmentDbRow {
  id: string
  student_id: string
  display_name: string
  email: string
  disabled: boolean
  due_date: string | null
  assigned_by: string
  created_at: Date
  state: AdminAssignment["state"]
}

export async function loadTestAccess(
  db: PgQueryable,
  input: { testId: string; today: string },
): Promise<AdminTestAccess | null> {
  const test = await db.query<{ visibility: AdminTestVisibility }>(
    `SELECT visibility FROM test WHERE id = $1`,
    [input.testId],
  )

  if (test.rows.length === 0) {
    return null
  }

  // `done` beats `overdue`: a finished quiz is never late.
  const { rows } = await db.query<AssignmentDbRow>(
    `SELECT ta.id, ta.student_id, s.display_name, s.email,
            s.disabled_at IS NOT NULL AS disabled, ta.due_date::text AS due_date,
            ta.assigned_by, ta.created_at,
            CASE
              WHEN EXISTS (SELECT 1 FROM attempt a JOIN test_version v ON v.id = a.test_version_id
                            WHERE a.student_id = ta.student_id AND v.test_id = ta.test_id
                              AND a.status <> 'in_progress') THEN 'done'
              WHEN ta.due_date IS NOT NULL AND ta.due_date < $2::date THEN 'overdue'
              ELSE 'not_started'
            END AS state
       FROM test_assignment ta JOIN student s ON s.id = ta.student_id
      WHERE ta.test_id = $1
      ORDER BY s.display_name, s.id LIMIT ${ASSIGNMENT_LIST_CAP}`,
    [input.testId, input.today],
  )

  return {
    testId: input.testId,
    visibility: test.rows[0].visibility,
    assignments: rows.map((row) => ({
      id: row.id,
      learnerId: row.student_id,
      learnerName: row.display_name,
      learnerEmail: row.email,
      learnerDisabled: row.disabled,
      dueDate: row.due_date,
      assignedBy: row.assigned_by,
      assignedAt: row.created_at.toISOString(),
      state: row.state,
    })),
  }
}

export async function setTestVisibility(
  db: PgPool,
  input: { testId: string; visibility: AdminTestVisibility },
  actor: AuditActor,
): Promise<{ testId: string; visibility: AdminTestVisibility; changed: boolean } | null> {
  return withTransaction(db, async (tx) => {
    const { rows } = await tx.query<{ visibility: AdminTestVisibility }>(
      `SELECT visibility FROM test WHERE id = $1 FOR UPDATE`,
      [input.testId],
    )

    if (rows.length === 0) {
      return null
    }

    const from = rows[0].visibility
    const changed = from !== input.visibility

    if (changed) {
      await tx.query(`UPDATE test SET visibility = $2, updated_at = now() WHERE id = $1`, [input.testId, input.visibility])
      await insertAdminAudit(tx, actor, {
        action: "quiz_visibility_changed",
        resourceType: "test",
        resourceId: input.testId,
        metadata: { from, to: input.visibility },
      })
    }

    return { testId: input.testId, visibility: input.visibility, changed }
  })
}

export type AssignOutcome =
  | { kind: "test_not_found" }
  | { kind: "learner_not_found" }
  | { kind: "ok"; id: string; created: boolean; changed: boolean; dueDate: string | null }

export async function upsertAssignment(
  db: PgPool,
  input: { testId: string; studentId: string; dueDate: string | null },
  actor: AuditActor,
): Promise<AssignOutcome> {
  return withTransaction(db, async (tx): Promise<AssignOutcome> => {
    const found = await tx.query<{ test: boolean; learner: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM test WHERE id = $1) AS test,
              EXISTS (SELECT 1 FROM student WHERE id = $2) AS learner`,
      [input.testId, input.studentId],
    )

    if (!found.rows[0].test) {
      return { kind: "test_not_found" }
    }

    if (!found.rows[0].learner) {
      return { kind: "learner_not_found" }
    }

    const prior = await tx.query<{ id: string; due_date: string | null }>(
      `SELECT id, due_date::text AS due_date FROM test_assignment
        WHERE test_id = $1 AND student_id = $2 FOR UPDATE`,
      [input.testId, input.studentId],
    )
    const was = prior.rows.length > 0 ? prior.rows[0] : null

    if (was !== null && was.due_date === input.dueDate) {
      return { kind: "ok", id: was.id, created: false, changed: false, dueDate: was.due_date }
    }

    // ON CONFLICT covers two admins racing on a first assignment.
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO test_assignment (test_id, student_id, due_date, assigned_by)
       VALUES ($1, $2, $3::date, $4)
       ON CONFLICT (test_id, student_id)
       DO UPDATE SET due_date = EXCLUDED.due_date, updated_at = now()
       RETURNING id`,
      [input.testId, input.studentId, input.dueDate, actor.subject],
    )
    const ids = { testId: input.testId, studentId: input.studentId }

    await insertAdminAudit(tx, actor, {
      action: was === null ? "quiz_assigned" : "quiz_assignment_due_changed",
      resourceType: "test_assignment",
      resourceId: rows[0].id,
      metadata: was === null ? { ...ids, dueDate: input.dueDate } : { ...ids, from: was.due_date, to: input.dueDate },
    })

    return { kind: "ok", id: rows[0].id, created: was === null, changed: true, dueDate: input.dueDate }
  })
}

export async function removeAssignment(
  db: PgPool,
  input: { testId: string; studentId: string },
  actor: AuditActor,
): Promise<boolean> {
  return withTransaction(db, async (tx) => {
    const { rows } = await tx.query<{ id: string; due_date: string | null }>(
      `DELETE FROM test_assignment WHERE test_id = $1 AND student_id = $2
       RETURNING id, due_date::text AS due_date`,
      [input.testId, input.studentId],
    )

    if (rows.length === 0) {
      return false
    }

    await insertAdminAudit(tx, actor, {
      action: "quiz_unassigned",
      resourceType: "test_assignment",
      resourceId: rows[0].id,
      metadata: { ...input, dueDate: rows[0].due_date },
    })

    return true
  })
}
```

`src/admin.ts`: import `loadTestAccess`, `removeAssignment`, `setTestVisibility`, `upsertAssignment` and `type AssignOutcome` from `./repositories/admin-access.repository.js` and add them to the `export { ... }` / `export type { ... }` lists.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/common build && cd packages/db && npx vitest run test/admin-access.test.ts`
Expected: PASS, 6 tests. If plan 1's `insertAdminAudit` import path or signature differs, adapt only the import and the three call sites.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test/admin-access.test.ts
git commit -m "feat(db): audited quiz visibility and assignments"
```

---

### Task 7: Admin learner repository: detail, pause, profile, status in the list

**Files:**
- Create: `packages/db/src/repositories/admin-learner.repository.ts`; modify: `packages/db/src/repositories/admin-read.repository.ts`, `packages/db/src/admin.ts`
- Test: `packages/db/test/admin-learner.test.ts`

**Interfaces:**
- Consumes: `AdminLearnerDetail`, `AdminLearnerPatch` (Task 5), `insertAdminAudit`.
- Produces (from `@pp/db/admin`): `AdminLearnerRow = Omit<AdminLearnerDetail, "isSelf"> & { subjectClaim: string }`; `loadAdminLearner(db: PgQueryable, { id, today }): Promise<AdminLearnerRow | null>`; `updateAdminLearner(db: PgPool, { id, patch: AdminLearnerPatch }, actor): Promise<{ kind: "not_found" } | { kind: "self_disable" } | { kind: "ok"; changed: string[] }>` (`changed` lists `displayName`, `level`, `access`); `listAdminLearners` items gain `level`, `disabled`.
- Audit: `learner_profile_updated` (resource `student`, metadata `{ fields }`), `learner_access_paused`, `learner_access_resumed`. The self check (`patch.disabled === true` and the row's `subject_claim === actor.subject`) runs inside the row lock and before any write, so a refused pause also refuses a rename sent with it.

- [ ] **Step 1: Write the failing test**

```ts
import type pg from "pg"
import { describe, expect, it } from "vitest"
import { listAdminLearners, loadAdminLearner, updateAdminLearner, upsertAssignment } from "../src/admin.js"
import { upsertStudentBySubject } from "../src/repositories/student.repository.js"
import { ACTOR, finishAttempt } from "./helpers/access.js"
import { withDatabase } from "./helpers/database.js"
import { seedPublishedTest } from "./helpers/fixtures.js"

const TODAY = "2026-12-02"
const actions = async (pool: pg.Pool) => (await pool.query(`SELECT action FROM admin_audit_log ORDER BY created_at, id`)).rows.map((r) => r.action as string)
const patch = (pool: pg.Pool, id: string, p: Parameters<typeof updateAdminLearner>[1]["patch"], actor = ACTOR) => updateAdminLearner(pool, { id, patch: p }, actor)

describe("admin learner detail and list", () => {
  it("returns profile, status, assignments and recent attempts; the list carries status", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      await upsertAssignment(pool, { testId: fx.testId, studentId: fx.studentId, dueDate: "2026-11-01" }, ACTOR)
      await finishAttempt(pool, fx.studentId, fx.versionId)
      await patch(pool, fx.studentId, { disabled: true, level: "primary-step-1" })
      const learner = await loadAdminLearner(pool, { id: fx.studentId, today: TODAY })
      expect(learner).toMatchObject({ id: fx.studentId, displayName: "Tom", level: "primary-step-1", disabled: true, subjectClaim: "sub-tom", attemptCount: 1 })
      expect(learner?.disabledAt).toEqual(expect.any(String))
      expect(learner?.assignments).toEqual([expect.objectContaining({ testId: fx.testId, dueDate: "2026-11-01", state: "done" })])
      expect(learner?.attempts).toHaveLength(1)
      expect((await listAdminLearners(pool, { limit: 20, cursor: null })).items[0]).toMatchObject({ displayName: "Tom", level: "primary-step-1", disabled: true })
      expect(await loadAdminLearner(pool, { id: "00000000-0000-4000-8000-000000000000", today: TODAY })).toBeNull()
    })
  }, 120_000)
})

describe("updating a learner", () => {
  it("renames, sets and clears the level, pauses and resumes: one audit row each", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      expect(await patch(pool, fx.studentId, { displayName: "Tommy", level: "primary-step-2" })).toEqual({ kind: "ok", changed: ["displayName", "level"] })
      expect(await patch(pool, fx.studentId, { level: null })).toEqual({ kind: "ok", changed: ["level"] })
      expect(await patch(pool, fx.studentId, { disabled: true })).toEqual({ kind: "ok", changed: ["access"] })
      expect((await loadAdminLearner(pool, { id: fx.studentId, today: TODAY }))?.disabled).toBe(true)
      expect(await patch(pool, fx.studentId, { disabled: false })).toEqual({ kind: "ok", changed: ["access"] })
      expect(await actions(pool)).toEqual(["learner_profile_updated", "learner_profile_updated", "learner_access_paused", "learner_access_resumed"])
    })
  }, 120_000)

  it("a no-op patch writes no audit row and keeps updated_at", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const read = async () => (await pool.query(`SELECT updated_at FROM student WHERE id = $1`, [fx.studentId])).rows[0].updated_at
      const before = await read()
      expect(await patch(pool, fx.studentId, { displayName: "Tom", disabled: false })).toEqual({ kind: "ok", changed: [] })
      expect(await actions(pool)).toEqual([])
      expect(await read()).toEqual(before)
    })
  }, 120_000)

  it("refuses to pause the admin's own profile and changes nothing; renaming oneself is fine", async () => {
    await withDatabase(async (pool) => {
      const { student } = await upsertStudentBySubject(pool, { subjectClaim: ACTOR.subject, email: "me@example.test", displayName: "Me" })
      expect(await patch(pool, student.id, { disabled: true, displayName: "Renamed" })).toEqual({ kind: "self_disable" })
      expect(await loadAdminLearner(pool, { id: student.id, today: TODAY })).toMatchObject({ disabled: false, displayName: "Me" })
      expect(await actions(pool)).toEqual([])
      expect(await patch(pool, student.id, { displayName: "Me too" })).toEqual({ kind: "ok", changed: ["displayName"] })
    })
  }, 120_000)

  it("reports an unknown learner and rolls back when the audit insert fails", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      expect(await patch(pool, "00000000-0000-4000-8000-000000000000", { disabled: true })).toEqual({ kind: "not_found" })
      await expect(patch(pool, fx.studentId, { disabled: true }, { subject: " ", clientId: null })).rejects.toThrow()
      expect((await loadAdminLearner(pool, { id: fx.studentId, today: TODAY }))?.disabled).toBe(false)
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/admin-learner.test.ts`
Expected: FAIL: `loadAdminLearner` is not exported from `../src/admin.js`.

- [ ] **Step 3: Implement** `src/repositories/admin-learner.repository.ts`

```ts
import { withTransaction, type PgPool, type PgQueryable } from "@liam-workspace/node-postgres"
import type { AdminLearnerDetail, AdminLearnerPatch } from "@pp/common"
import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"

export type AdminLearnerRow = Omit<AdminLearnerDetail, "isSelf"> & { subjectClaim: string }

const RECENT_ATTEMPTS = 20

interface LearnerDbRow {
  id: string
  subject_claim: string
  display_name: string
  email: string
  level: AdminLearnerRow["level"]
  disabled_at: Date | null
  created_at: Date
  attempt_count: string
  last_attempt_at: Date | null
}

export async function loadAdminLearner(
  db: PgQueryable,
  input: { id: string; today: string },
): Promise<AdminLearnerRow | null> {
  const learner = await db.query<LearnerDbRow>(
    `SELECT s.id, s.subject_claim, s.display_name, s.email, s.level, s.disabled_at,
            s.created_at, activity.attempt_count, activity.last_attempt_at
       FROM student s
       LEFT JOIN LATERAL (
         SELECT count(*) AS attempt_count, max(created_at) AS last_attempt_at
           FROM attempt WHERE student_id = s.id
       ) activity ON true
      WHERE s.id = $1`,
    [input.id],
  )

  if (learner.rows.length === 0) {
    return null
  }

  const [row] = learner.rows
  const assignments = await db.query<{
    test_id: string
    title: string
    due_date: string | null
    created_at: Date
    state: AdminLearnerRow["assignments"][number]["state"]
  }>(
    `SELECT ta.test_id, latest.title, ta.due_date::text AS due_date, ta.created_at,
            CASE
              WHEN EXISTS (SELECT 1 FROM attempt a JOIN test_version v ON v.id = a.test_version_id
                            WHERE a.student_id = ta.student_id AND v.test_id = ta.test_id
                              AND a.status <> 'in_progress') THEN 'done'
              WHEN ta.due_date IS NOT NULL AND ta.due_date < $2::date THEN 'overdue'
              ELSE 'not_started'
            END AS state
       FROM test_assignment ta
       JOIN LATERAL (SELECT title FROM test_version WHERE test_id = ta.test_id
                      ORDER BY version DESC LIMIT 1) latest ON true
      WHERE ta.student_id = $1
      ORDER BY ta.due_date NULLS LAST, latest.title, ta.id`,
    [input.id, input.today],
  )
  const attempts = await db.query<{
    attempt_id: string
    test_id: string
    title: string
    points_earned: number
    points_possible: number
    submitted_at: Date
  }>(
    `SELECT a.id AS attempt_id, tv.test_id, tv.title, a.points_earned,
            a.points_possible, a.submitted_at
       FROM attempt a JOIN test_version tv ON tv.id = a.test_version_id
      WHERE a.student_id = $1 AND a.status <> 'in_progress'
      ORDER BY a.submitted_at DESC, a.id LIMIT ${RECENT_ATTEMPTS}`,
    [input.id],
  )

  return {
    id: row.id,
    subjectClaim: row.subject_claim,
    displayName: row.display_name,
    email: row.email,
    level: row.level,
    disabled: row.disabled_at !== null,
    disabledAt: row.disabled_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    attemptCount: Number(row.attempt_count),
    lastAttemptAt: row.last_attempt_at?.toISOString() ?? null,
    assignments: assignments.rows.map((a) => ({
      testId: a.test_id,
      testTitle: a.title,
      dueDate: a.due_date,
      state: a.state,
      assignedAt: a.created_at.toISOString(),
    })),
    attempts: attempts.rows.map((a) => ({
      attemptId: a.attempt_id,
      testId: a.test_id,
      testTitle: a.title,
      learnerId: row.id,
      score: a.points_earned,
      maxScore: a.points_possible,
      completedAt: a.submitted_at.toISOString(),
    })),
  }
}

export type UpdateLearnerOutcome =
  | { kind: "not_found" }
  | { kind: "self_disable" }
  | { kind: "ok"; changed: string[] }

export async function updateAdminLearner(
  db: PgPool,
  input: { id: string; patch: AdminLearnerPatch },
  actor: AuditActor,
): Promise<UpdateLearnerOutcome> {
  return withTransaction(db, async (tx): Promise<UpdateLearnerOutcome> => {
    const { rows } = await tx.query<{
      subject_claim: string
      display_name: string
      level: AdminLearnerRow["level"]
      disabled_at: Date | null
    }>(
      `SELECT subject_claim, display_name, level, disabled_at
         FROM student WHERE id = $1 FOR UPDATE`,
      [input.id],
    )

    if (rows.length === 0) {
      return { kind: "not_found" }
    }

    const [row] = rows
    const { patch } = input

    // Under the row lock, before any write: an admin who is also a learner can
    // never lock themselves out, from any surface.
    if (patch.disabled === true && row.subject_claim === actor.subject) {
      return { kind: "self_disable" }
    }

    const name = patch.displayName ?? row.display_name
    const level = patch.level === undefined ? row.level : patch.level
    const fields: string[] = []

    if (name !== row.display_name) {
      fields.push("displayName")
    }

    if (level !== row.level) {
      fields.push("level")
    }

    // true = pause, false = resume, null = access unchanged.
    const access = patch.disabled === undefined || patch.disabled === (row.disabled_at !== null) ? null : patch.disabled
    const changed = access === null ? fields : [...fields, "access"]

    if (changed.length === 0) {
      return { kind: "ok", changed }
    }

    await tx.query(
      `UPDATE student
          SET display_name = $2, level = $3,
              disabled_at = CASE WHEN $4::boolean IS NULL THEN disabled_at
                                 WHEN $4 THEN COALESCE(disabled_at, now()) END,
              updated_at = now()
        WHERE id = $1`,
      [input.id, name, level, access],
    )

    if (fields.length > 0) {
      await insertAdminAudit(tx, actor, { action: "learner_profile_updated", resourceType: "student", resourceId: input.id, metadata: { fields } })
    }

    if (access !== null) {
      await insertAdminAudit(tx, actor, { action: access ? "learner_access_paused" : "learner_access_resumed", resourceType: "student", resourceId: input.id })
    }

    return { kind: "ok", changed }
  })
}
```

`admin-read.repository.ts` (learners list): in `LearnerDbRow` add `level: "primary-step-1" | "primary-step-2" | null` and `disabled_at: Date | null`; in the `page` CTE change `SELECT id, display_name, email FROM student` to `SELECT id, display_name, email, level, disabled_at FROM student`; in the item mapping add `level: row.level,` and `disabled: row.disabled_at !== null,` after `email`. `admin.ts`: import and export `loadAdminLearner`, `updateAdminLearner`, `type AdminLearnerRow`, `type UpdateLearnerOutcome`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/admin-learner.test.ts test/admin-read.test.ts`
Expected: PASS. If `admin-read.test.ts` compares a learner item with `toEqual`, add `level: null, disabled: false`.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test/admin-learner.test.ts
git commit -m "feat(db): admin learner detail, pause and profile edits, audited"
```

---

### Task 8: `student_disabled` on every learner route

**Files:**
- Modify: `packages/server/src/auth/student.guard.ts`, `packages/server/src/auth/problems.ts`, `packages/server/test/auth.e2e.test.ts`
- Test: `packages/server/test/student-disabled.e2e.test.ts`

**Interfaces:**
- Consumes: `isStudentDisabled` (Task 2); plan 1's `StudentGuard`, `applyTokenChecks`, `hasStudentRole`, `roleNotGrantedError`.
- Produces: `studentDisabledError(): ProblemException` (403, type `student_disabled`, title `This practice account is paused.`); `StudentGuard` now injects `REQUEST_POOL` and runs the pause check last, so a token without the student role still reads `role_not_granted`.

- [ ] **Step 1: Write the failing test**

```ts
import type { PgPool } from "@liam-workspace/node-postgres"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { provisionStudent } from "./helpers/write-fixture.js"

const SUB = "sub-paused-kid"
const UUID = "00000000-0000-4000-8000-000000000000"
// One route per learner controller. Each must refuse a paused learner.
const ROUTES: Array<["get" | "post" | "put" | "patch", string]> = [
  ["post", "/api/session"], ["get", "/api/me"], ["get", "/api/tests"], ["get", "/api/tests/some-quiz"],
  ["get", "/api/tests/some-quiz/offline-bundle"], ["get", "/api/attempts"], ["post", "/api/attempts"],
  ["get", `/api/attempts/${UUID}`], ["get", `/api/attempts/${UUID}/result`], ["post", "/api/attempts/offline-sync"],
  ["patch", `/api/attempts/${UUID}/responses`], ["put", `/api/attempts/${UUID}/responses/${UUID}`], ["put", "/api/me/reminders"],
]

describe("a paused learner", () => {
  let app: TestApp | undefined = undefined
  let token = ""

  beforeAll(async () => {
    app = await createTestApp()
    token = (await provisionStudent(app, SUB)).token
  })
  afterAll(async () => {
    await app?.close()
  })

  const http = () => (app as TestApp).http.getHttpServer() as App
  const call = (method: "get" | "post" | "put" | "patch", path: string, bearer = token) =>
    request(http())[method](path).set("Authorization", `Bearer ${bearer}`).send({})
  const setPaused = (paused: boolean) =>
    (app as TestApp).get<PgPool>(REQUEST_POOL).query(`UPDATE student SET disabled_at = ${paused ? "now()" : "NULL"} WHERE subject_claim = $1`, [SUB])

  it("is refused on the very next request, same token, on every learner route; restored on resume", async () => {
    await call("get", "/api/me").expect(200)
    await setPaused(true)
    for (const [method, path] of ROUTES) {
      const res = await call(method, path)
      expect(res.status, `${method} ${path}`).toBe(403)
      expect(res.body, `${method} ${path}`).toMatchObject({ type: "student_disabled", status: 403 })
    }
    await setPaused(false)
    await call("get", "/api/me").expect(200)
  })

  it("is not un-paused by signing in again", async () => {
    await setPaused(true)
    await call("post", "/api/session").expect(403)
    const { rows } = await (app as TestApp).get<PgPool>(REQUEST_POOL).query(`SELECT disabled_at FROM student WHERE subject_claim = $1`, [SUB])
    expect(rows[0].disabled_at).not.toBeNull()
  })

  it("reads role_not_granted for a token without the role, and leaves others and /health alone", async () => {
    const noRole = await (app as TestApp).mint({ sub: SUB, email: "x@example.test", rolesByApp: {} })
    expect((await call("get", "/api/me", noRole)).body).toMatchObject({ type: "role_not_granted" })
    const other = await provisionStudent(app as TestApp, "sub-other-kid")
    await call("get", "/api/me", other.token).expect(200)
    await request(http()).get("/health").expect(200)
    const admin = await (app as TestApp).mint({ sub: "oidc|an-admin", email: "a@example.test", isAdmin: true })
    await request(http()).get("/api/admin/overview").set("Authorization", `Bearer ${admin}`).expect(200)
    await setPaused(false)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/server && npx vitest run test/student-disabled.e2e.test.ts`
Expected: FAIL: the paused learner gets 200 (`expected 200 to be 403`).

- [ ] **Step 3: Implement**

`src/auth/problems.ts`:

```ts
export function studentDisabledError(): ProblemException {
  return new ProblemException({
    type: "student_disabled",
    title: "This practice account is paused.",
    status: HttpStatus.FORBIDDEN,
  })
}
```

`src/auth/student.guard.ts` (plan 1's file; the three changes are marked):

```ts
import type { PgQueryable } from "@liam-workspace/node-postgres" // new
import { isStudentDisabled } from "@pp/db" // new
import { REQUEST_POOL } from "../database/tokens.js" // new
import { roleNotGrantedError, studentDisabledError } from "./problems.js" // studentDisabledError is new

@Injectable()
export class StudentGuard implements CanActivate {
  constructor(
    @Inject(AUTH_POLICY) private readonly policy: AuthPolicy,
    @Inject(REQUEST_POOL) private readonly pool: PgQueryable, // new
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> { // now async
    const request = context.switchToHttp().getRequest<AuthedRequest>()
    const claims = applyTokenChecks(request, "student", this.policy)

    if (!hasStudentRole(claims, this.policy)) {
      throw roleNotGrantedError()
    }

    // New. Read per request (one indexed lookup) so "pause access" bites on the
    // very next call, not when the token expires. A fault reading it refuses
    // the request (500); it never admits.
    if (claims.sub && (await isStudentDisabled(this.pool, claims.sub))) {
      throw studentDisabledError()
    }

    return true
  }
}
```

`test/auth.e2e.test.ts` (plan 1's probe module has no pool): import `REQUEST_POOL` from `../src/database/tokens.js` and add to `providers` `{ provide: REQUEST_POOL, useValue: { query: () => Promise.resolve({ rows: [] }) } }` (a pool in which nobody is paused). Then run `grep -rln "StudentGuard" packages/server/test`: any other module that provides the guard without `AppModule` needs the same stub.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/db build && cd packages/server && npx vitest run test/student-disabled.e2e.test.ts test/auth.e2e.test.ts test/session.e2e.test.ts`
Expected: PASS. A route in `ROUTES` that does not answer 403 is a learner route missing `StudentGuard` (plan 1 task 7): add the guard, do not delete the route from the list.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/auth packages/server/test
git commit -m "feat(server): a paused learner is refused on the next request"
```

---

### Task 9: Admin learner endpoints

**Files:**
- Create: `packages/server/src/admin/{params,actor,learners.service,learners.controller}.ts`; modify: `packages/server/src/admin/admin.module.ts`
- Test: `packages/server/test/admin-learners.e2e.test.ts`

**Interfaces:**
- Consumes: Tasks 5 and 7.
- Produces: `params.ts`: `isUuid(value)`, `calendarDay(clock): string` (UTC `YYYY-MM-DD`), `learnerNotFound()`, `testNotFound()` (404 problems `learner_not_found`, `test_not_found`); `actor.ts`: `AdminRequest`, `actorOf(request): AuditActor` (plan 1 keeps a private copy in `admin.controller.ts`; leave it. If plan 2's API files already export a shared `actorOf`, import that and drop `actor.ts`); `GET /api/admin/learners/:id` -> `AdminLearnerDetail` (`Cache-Control: no-store`); `PATCH` -> the detail after the change. Problems: 404 `learner_not_found`; 400 `invalid_learner_patch` (with `issues`); 409 `cannot_disable_self`.

- [ ] **Step 1: Write the failing test**

```ts
import type { PgPool } from "@liam-workspace/node-postgres"
import type { AdminLearnerDetail } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { provisionStudent } from "./helpers/write-fixture.js"

const ADMIN_SUB = "oidc|learner-admin"

describe("admin learners", () => {
  let app: TestApp | undefined = undefined
  let admin = ""
  let kid = { studentId: "", token: "" }

  beforeAll(async () => {
    app = await createTestApp()
    admin = await app.mint({ sub: ADMIN_SUB, email: "admin@example.test", isAdmin: true, clientId: "quiz-admin-mcp" })
    kid = await provisionStudent(app, "sub-learner-kid")
  })
  afterAll(async () => {
    await app?.close()
  })

  const http = () => (app as TestApp).http.getHttpServer() as App
  const get = (path: string, token = admin) => request(http()).get(path).set("Authorization", `Bearer ${token}`)
  const patch = (id: string, body: object, token = admin) => request(http()).patch(`/api/admin/learners/${id}`).set("Authorization", `Bearer ${token}`).send(body)
  const me = (token: string) => request(http()).get("/api/me").set("Authorization", `Bearer ${token}`)

  it("shows the profile; unknown, malformed, learner-token and anonymous callers are refused", async () => {
    const res = await get(`/api/admin/learners/${kid.studentId}`).expect(200)
    expect(res.headers["cache-control"]).toBe("no-store")
    expect(res.body as AdminLearnerDetail).toMatchObject({ id: kid.studentId, disabled: false, isSelf: false, assignments: [], attempts: [] })
    expect(res.body).not.toHaveProperty("subjectClaim")
    await get("/api/admin/learners/00000000-0000-4000-8000-000000000000").expect(404)
    await get("/api/admin/learners/not-a-uuid").expect(404)
    await patch("not-a-uuid", { disabled: true }).expect(404)
    await get(`/api/admin/learners/${kid.studentId}`, kid.token).expect(403)
    await request(http()).get(`/api/admin/learners/${kid.studentId}`).expect(401)
  })

  it("renames and sets the level; the audit row names the admin and the client", async () => {
    const res = await patch(kid.studentId, { displayName: "Mia Tran", level: "primary-step-1" }).expect(200)
    expect(res.body).toMatchObject({ displayName: "Mia Tran", level: "primary-step-1" })
    const { rows } = await (app as TestApp).get<PgPool>(REQUEST_POOL).query(`SELECT admin_subject, metadata FROM admin_audit_log WHERE action = 'learner_profile_updated' AND resource_id = $1`, [kid.studentId])
    expect(rows).toEqual([{ admin_subject: ADMIN_SUB, metadata: { fields: ["displayName", "level"], clientId: "quiz-admin-mcp" } }])
  })

  it("pauses: the learner is refused on the next request; resuming restores them; the list shows it", async () => {
    await me(kid.token).expect(200)
    const paused = await patch(kid.studentId, { disabled: true }).expect(200)
    expect(paused.body).toMatchObject({ disabled: true, disabledAt: expect.any(String) })
    expect((await me(kid.token).expect(403)).body.type).toBe("student_disabled")
    const list = (await get("/api/admin/learners?search=Mia").expect(200)).body.items as Array<{ id: string; disabled: boolean; level: string }>
    expect(list.find((i) => i.id === kid.studentId)).toMatchObject({ disabled: true, level: "primary-step-1" })
    await patch(kid.studentId, { disabled: false }).expect(200)
    await me(kid.token).expect(200)
  })

  it("will not pause the admin's own profile, and says so", async () => {
    const mine = await provisionStudent(app as TestApp, ADMIN_SUB)
    expect((await get(`/api/admin/learners/${mine.studentId}`).expect(200)).body.isSelf).toBe(true)
    const res = await patch(mine.studentId, { disabled: true }).expect(409)
    expect(res.body).toMatchObject({ type: "cannot_disable_self", status: 409 })
    await me(mine.token).expect(200)
  })

  it.each([[{}], [{ disabled: "yes" }], [{ displayName: "" }], [{ displayName: "a\u0000b" }], [{ level: "step-9" }], [{ email: "x@example.test" }]])("rejects the patch %j with a 400 problem", async (body) => {
    expect((await patch(kid.studentId, body).expect(400)).body).toMatchObject({ type: "invalid_learner_patch" })
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/db build && cd packages/server && npx vitest run test/admin-learners.e2e.test.ts`
Expected: FAIL: `GET /api/admin/learners/:id` answers 404 (no route).

- [ ] **Step 3: Implement**

`src/admin/params.ts`:

```ts
import { HttpStatus } from "@nestjs/common"
import type { Clock } from "@pp/common"
import { ProblemException } from "../attempts/problem.exception.js"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (value: string): boolean => UUID_PATTERN.test(value)

/** The server's calendar day (UTC): the "today" that decides overdue. */
export const calendarDay = (clock: Clock): string => clock.now().toISOString().slice(0, 10)

const notFound = (type: string, title: string): ProblemException =>
  new ProblemException({ type, title, status: HttpStatus.NOT_FOUND })

export const learnerNotFound = () => notFound("learner_not_found", "No such learner exists.")
export const testNotFound = () => notFound("test_not_found", "No such test exists.")
```

`src/admin/actor.ts`:

```ts
import type { JwtClaims } from "@liam-workspace/node-auth-server"
import type { AuditActor } from "@pp/db/admin"

export type AdminRequest = { claims: JwtClaims & { sub: string } }

/** Who is acting and through which client: written on every audit row. */
export function actorOf(request: AdminRequest): AuditActor {
  return { subject: request.claims.sub, clientId: request.claims.clientId }
}
```

`src/admin/learners.service.ts`:

```ts
import type { PgPool } from "@liam-workspace/node-postgres"
import { HttpStatus, Inject, Injectable } from "@nestjs/common"
import { adminLearnerPatchSchema, type AdminLearnerDetail, type Clock } from "@pp/common"
import { loadAdminLearner, updateAdminLearner, type AuditActor } from "@pp/db/admin"
import { ProblemException } from "../attempts/problem.exception.js"
import { CLOCK, JOB_POOL, REQUEST_POOL } from "../database/tokens.js"
import { calendarDay, isUuid, learnerNotFound } from "./params.js"

@Injectable()
export class AdminLearnersService {
  constructor(
    @Inject(JOB_POOL) private readonly pool: PgPool,
    @Inject(REQUEST_POOL) private readonly readPool: PgPool,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(id: string, actor: AuditActor): Promise<AdminLearnerDetail> {
    const row = isUuid(id) ? await loadAdminLearner(this.readPool, { id, today: calendarDay(this.clock) }) : null

    if (!row) {
      throw learnerNotFound()
    }

    const { subjectClaim, ...rest } = row

    return { ...rest, isSelf: subjectClaim === actor.subject }
  }

  async patch(id: string, body: unknown, actor: AuditActor): Promise<AdminLearnerDetail> {
    if (!isUuid(id)) {
      throw learnerNotFound()
    }

    const parsed = adminLearnerPatchSchema.safeParse(body)

    if (!parsed.success) {
      throw new ProblemException({
        type: "invalid_learner_patch",
        title: "The learner patch failed validation.",
        status: HttpStatus.BAD_REQUEST,
        issues: parsed.error.issues,
      })
    }

    const outcome = await updateAdminLearner(this.pool, { id, patch: parsed.data }, actor)

    if (outcome.kind === "not_found") {
      throw learnerNotFound()
    }

    if (outcome.kind === "self_disable") {
      throw new ProblemException({
        type: "cannot_disable_self",
        title: "You cannot pause your own profile.",
        status: HttpStatus.CONFLICT,
      })
    }

    return this.get(id, actor)
  }
}
```

`src/admin/learners.controller.ts`:

```ts
import { Body, Controller, Get, Header, Param, Patch, Req, UseFilters, UseGuards } from "@nestjs/common"
import type { AdminLearnerDetail } from "@pp/common"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import { AdminGuard } from "../auth/admin.guard.js"
import { JwksGuard } from "../auth/jwks.guard.js"
import { actorOf, type AdminRequest } from "./actor.js"
import { AdminLearnersService } from "./learners.service.js"

/** The list (`GET /admin/learners`) stays in `AdminController`. */
@Controller("admin/learners")
@UseGuards(JwksGuard, AdminGuard)
@UseFilters(ProblemExceptionFilter)
export class AdminLearnersController {
  constructor(private readonly learners: AdminLearnersService) {}

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@Param("id") id: string, @Req() request: AdminRequest): Promise<AdminLearnerDetail> {
    return this.learners.get(id, actorOf(request))
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  patch(@Param("id") id: string, @Body() body: unknown, @Req() request: AdminRequest): Promise<AdminLearnerDetail> {
    return this.learners.patch(id, body, actorOf(request))
  }
}
```

`admin.module.ts`: add `AdminLearnersController` to `controllers` and `AdminLearnersService` to `providers`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/server && npx vitest run test/admin-learners.e2e.test.ts test/admin.e2e.test.ts`
Expected: PASS. If `admin.e2e.test.ts` compares a learners-list item with `toEqual`, add `level: null, disabled: false`.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/admin packages/server/test/admin-learners.e2e.test.ts
git commit -m "feat(server): admin learner detail and pause, profile edits"
```

---

### Task 10: Admin visibility and assignment endpoints

**Files:**
- Create: `packages/server/src/admin/assignments.service.ts`, `assignments.controller.ts`; modify: `packages/server/src/admin/admin.module.ts`
- Test: `packages/server/test/admin-assignments.e2e.test.ts`

**Interfaces:**
- Consumes: Tasks 5, 6, 9 (`params.ts`, `actor.ts`).
- Produces: `PUT /api/admin/tests/:testId/visibility` body `{ visibility }` -> `{ testId, visibility }`; `GET .../assignments` -> `AdminTestAccess` (`no-store`); `PUT .../assignments/:studentId` body `{ dueDate?: string | null }` -> `{ testId, studentId, dueDate, created }`; `DELETE .../assignments/:studentId` -> `{ testId, studentId, removed: true }`. Problems: 404 `test_not_found`, `learner_not_found`, `assignment_not_found`; 400 `invalid_visibility`, `invalid_assignment` (with `issues`).

- [ ] **Step 1: Write the failing test**

```ts
import type { PgPool } from "@liam-workspace/node-postgres"
import type { AdminTestAccess } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { seedOfflineFixture } from "./helpers/offline-fixture.js"
import { provisionStudent } from "./helpers/write-fixture.js"

const NOW = new Date("2026-12-02T09:00:00.000Z")
const ADMIN_SUB = "oidc|assign-admin"
const NOBODY = "00000000-0000-4000-8000-000000000000"

describe("admin visibility and assignments", () => {
  let app: TestApp | undefined = undefined
  let admin = ""
  let testId = ""
  let kid = { studentId: "", token: "" }

  beforeAll(async () => {
    app = await createTestApp({ now: NOW })
    admin = await app.mint({ sub: ADMIN_SUB, email: "admin@example.test", isAdmin: true, clientId: "quiz-admin-mcp" })
    await seedOfflineFixture(app, "assign-quiz")
    kid = await provisionStudent(app, "sub-assign-kid")
    testId = (await app.get<PgPool>(REQUEST_POOL).query(`SELECT id FROM test WHERE slug = 'assign-quiz'`)).rows[0].id as string
  })
  afterAll(async () => {
    await app?.close()
  })

  const send = (method: "get" | "put" | "delete", path: string, body?: object, token = admin) => {
    const call = request((app as TestApp).http.getHttpServer() as App)[method](path).set("Authorization", `Bearer ${token}`)

    return body === undefined ? call : call.send(body)
  }
  const access = async () => (await send("get", `/api/admin/tests/${testId}/assignments`).expect(200)).body as AdminTestAccess
  const assignPath = (id = kid.studentId) => `/api/admin/tests/${testId}/assignments/${id}`

  it("starts open; switching visibility audits once and a repeat is quiet", async () => {
    expect(await access()).toEqual({ testId, visibility: "everyone", assignments: [] })
    await send("put", `/api/admin/tests/${testId}/visibility`, { visibility: "assigned" }).expect(200)
    await send("put", `/api/admin/tests/${testId}/visibility`, { visibility: "assigned" }).expect(200)
    expect((await access()).visibility).toBe("assigned")
    const { rows } = await (app as TestApp).get<PgPool>(REQUEST_POOL).query(`SELECT metadata FROM admin_audit_log WHERE action = 'quiz_visibility_changed'`)
    expect(rows).toEqual([{ metadata: { from: "everyone", to: "assigned", clientId: "quiz-admin-mcp" } }])
  })

  it("assigns with a due date, lists the state, moves the date, takes none, unassigns", async () => {
    const made = await send("put", assignPath(), { dueDate: "2026-12-01" }).expect(200)
    expect(made.body).toEqual({ testId, studentId: kid.studentId, dueDate: "2026-12-01", created: true })
    expect((await access()).assignments).toEqual([expect.objectContaining({ learnerId: kid.studentId, dueDate: "2026-12-01", state: "overdue", learnerDisabled: false, assignedBy: ADMIN_SUB })])
    expect((await send("put", assignPath(), { dueDate: "2026-12-20" }).expect(200)).body).toMatchObject({ created: false, dueDate: "2026-12-20" })
    expect((await access()).assignments[0].state).toBe("not_started")
    await send("put", assignPath(), {}).expect(200)
    expect((await access()).assignments[0].dueDate).toBeNull()
    expect((await send("delete", assignPath()).expect(200)).body).toEqual({ testId, studentId: kid.studentId, removed: true })
    expect((await access()).assignments).toEqual([])
    expect((await send("delete", assignPath()).expect(404)).body.type).toBe("assignment_not_found")
  })

  it("answers 404 for what is not there", async () => {
    await send("get", `/api/admin/tests/${NOBODY}/assignments`).expect(404)
    await send("get", "/api/admin/tests/not-a-uuid/assignments").expect(404)
    await send("put", assignPath(NOBODY), {}).expect(404)
    await send("put", `/api/admin/tests/${NOBODY}/assignments/${kid.studentId}`, {}).expect(404)  })

  it.each([
    ["visibility", { visibility: "hidden" }, "invalid_visibility"],
    ["visibility", {}, "invalid_visibility"],
    ["assignment", { dueDate: "2026-02-30" }, "invalid_assignment"],
    ["assignment", { dueDate: "2026-12-03T10:00:00Z" }, "invalid_assignment"],
    ["assignment", { dueDate: "0001-01-01" }, "invalid_assignment"],
    ["assignment", { dueDate: null, extra: 1 }, "invalid_assignment"],
  ])("rejects a bad %s body %j with %s", async (kind, body, type) => {
    const path = kind === "visibility" ? `/api/admin/tests/${testId}/visibility` : assignPath()
    expect((await send("put", path, body).expect(400)).body.type).toBe(type)
  })

  it("refuses a learner token (403) and a missing token (401)", async () => {
    await send("put", assignPath(), {}, kid.token).expect(403)
    await request((app as TestApp).http.getHttpServer() as App).get(`/api/admin/tests/${testId}/assignments`).expect(401)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/server && npx vitest run test/admin-assignments.e2e.test.ts`
Expected: FAIL: `PUT .../visibility` answers 404 (no route).

- [ ] **Step 3: Implement**

`src/admin/assignments.service.ts`:

```ts
import type { PgPool } from "@liam-workspace/node-postgres"
import { HttpStatus, Inject, Injectable } from "@nestjs/common"
import { adminAssignmentSchema, adminVisibilitySchema, type AdminTestAccess, type Clock } from "@pp/common"
import { loadTestAccess, removeAssignment, setTestVisibility, upsertAssignment, type AuditActor } from "@pp/db/admin"
import { ProblemException } from "../attempts/problem.exception.js"
import { CLOCK, JOB_POOL, REQUEST_POOL } from "../database/tokens.js"
import { calendarDay, isUuid, learnerNotFound, testNotFound } from "./params.js"

const invalid = (type: string, title: string, issues: unknown): ProblemException =>
  new ProblemException({ type, title, status: HttpStatus.BAD_REQUEST, issues })

@Injectable()
export class AdminAssignmentsService {
  constructor(
    @Inject(JOB_POOL) private readonly pool: PgPool,
    @Inject(REQUEST_POOL) private readonly readPool: PgPool,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async access(testId: string): Promise<AdminTestAccess> {
    const found = isUuid(testId) ? await loadTestAccess(this.readPool, { testId, today: calendarDay(this.clock) }) : null

    if (!found) {
      throw testNotFound()
    }

    return found
  }

  async setVisibility(testId: string, body: unknown, actor: AuditActor) {
    if (!isUuid(testId)) {
      throw testNotFound()
    }

    const parsed = adminVisibilitySchema.safeParse(body)

    if (!parsed.success) {
      throw invalid("invalid_visibility", "The visibility request failed validation.", parsed.error.issues)
    }

    const done = await setTestVisibility(this.pool, { testId, visibility: parsed.data.visibility }, actor)

    if (!done) {
      throw testNotFound()
    }

    return { testId: done.testId, visibility: done.visibility }
  }

  async assign(testId: string, studentId: string, body: unknown, actor: AuditActor) {
    if (!isUuid(testId)) {
      throw testNotFound()
    }

    if (!isUuid(studentId)) {
      throw learnerNotFound()
    }

    const parsed = adminAssignmentSchema.safeParse(body ?? {})

    if (!parsed.success) {
      throw invalid("invalid_assignment", "The assignment request failed validation.", parsed.error.issues)
    }

    const outcome = await upsertAssignment(this.pool, { testId, studentId, dueDate: parsed.data.dueDate }, actor)

    if (outcome.kind === "test_not_found") {
      throw testNotFound()
    }

    if (outcome.kind === "learner_not_found") {
      throw learnerNotFound()
    }

    return { testId, studentId, dueDate: outcome.dueDate, created: outcome.created }
  }

  async unassign(testId: string, studentId: string, actor: AuditActor) {
    if (!isUuid(testId)) {
      throw testNotFound()
    }

    if (!isUuid(studentId) || !(await removeAssignment(this.pool, { testId, studentId }, actor))) {
      throw new ProblemException({
        type: "assignment_not_found",
        title: "That learner is not assigned to this quiz.",
        status: HttpStatus.NOT_FOUND,
      })
    }

    return { testId, studentId, removed: true as const }
  }
}
```

`src/admin/assignments.controller.ts`:

```ts
import { Body, Controller, Delete, Get, Header, Param, Put, Req, UseFilters, UseGuards } from "@nestjs/common"
import type { AdminTestAccess } from "@pp/common"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import { AdminGuard } from "../auth/admin.guard.js"
import { JwksGuard } from "../auth/jwks.guard.js"
import { actorOf, type AdminRequest } from "./actor.js"
import { AdminAssignmentsService } from "./assignments.service.js"

@Controller("admin/tests/:testId")
@UseGuards(JwksGuard, AdminGuard)
@UseFilters(ProblemExceptionFilter)
export class AdminAssignmentsController {
  constructor(private readonly assignments: AdminAssignmentsService) {}

  @Put("visibility")
  setVisibility(@Param("testId") testId: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.assignments.setVisibility(testId, body, actorOf(request))
  }

  @Get("assignments")
  @Header("Cache-Control", "no-store")
  list(@Param("testId") testId: string): Promise<AdminTestAccess> {
    return this.assignments.access(testId)
  }

  @Put("assignments/:studentId")
  assign(@Param("testId") testId: string, @Param("studentId") studentId: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.assignments.assign(testId, studentId, body, actorOf(request))
  }

  @Delete("assignments/:studentId")
  unassign(@Param("testId") testId: string, @Param("studentId") studentId: string, @Req() request: AdminRequest) {
    return this.assignments.unassign(testId, studentId, actorOf(request))
  }
}
```

`admin.module.ts`: add `AdminAssignmentsController` to `controllers` and `AdminAssignmentsService` to `providers`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/server && npx vitest run test/admin-assignments.e2e.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/admin packages/server/test/admin-assignments.e2e.test.ts
git commit -m "feat(server): admin quiz visibility and assignment endpoints"
```

---

### Task 11: Access end to end through the learner API

**Files:**
- Test: `packages/server/test/assignment-access.e2e.test.ts` (no source change expected: it proves Tasks 3, 4, 8 and 10 together over HTTP)

- [ ] **Step 1: Write the test**

```ts
import { randomUUID } from "node:crypto"
import type { PgPool } from "@liam-workspace/node-postgres"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { seedOfflineFixture, type OfflineFixture } from "./helpers/offline-fixture.js"
import { provisionStudent } from "./helpers/write-fixture.js"

const NOW = new Date("2026-12-02T09:00:00.000Z")
const SLUG = "access-quiz"

describe("who sees a quiz, over HTTP", () => {
  let app: TestApp | undefined = undefined
  let fx: OfflineFixture | undefined = undefined
  let admin = ""
  let testId = ""
  let mia = { studentId: "", token: "" }
  let leo = { studentId: "", token: "" }

  beforeAll(async () => {
    app = await createTestApp({ now: NOW })
    fx = await seedOfflineFixture(app, SLUG)
    admin = await app.mint({ sub: "oidc|access-admin", email: "a@example.test", isAdmin: true })
    mia = await provisionStudent(app, "sub-mia")
    leo = await provisionStudent(app, "sub-leo")
    testId = (await app.get<PgPool>(REQUEST_POOL).query(`SELECT id FROM test WHERE slug = $1`, [SLUG])).rows[0].id as string
  })
  afterAll(async () => {
    await app?.close()
  })

  const http = () => (app as TestApp).http.getHttpServer() as App
  const as = (token: string) => ({
    get: (path: string) => request(http()).get(path).set("Authorization", `Bearer ${token}`),
    post: (path: string) => request(http()).post(path).set("Authorization", `Bearer ${token}`),
  })
  const adminCall = (method: "put" | "delete", path: string, body: object = {}) =>
    request(http())[method](`/api/admin/tests/${testId}${path}`).set("Authorization", `Bearer ${admin}`).send(body)
  const slugsFor = async (token: string) =>
    ((await as(token).get("/api/tests").expect(200)).body.tests as Array<{ slug: string }>).map((t) => t.slug)

  it("hides it in all four places from an unassigned learner, shows the assigned one its due date", async () => {
    await adminCall("put", "/visibility", { visibility: "assigned" }).expect(200)
    await adminCall("put", `/assignments/${mia.studentId}`, { dueDate: "2026-12-05" }).expect(200)
    expect(await slugsFor(leo.token)).not.toContain(SLUG)
    await as(leo.token).get(`/api/tests/${SLUG}`).expect(404)
    await as(leo.token).get(`/api/tests/${SLUG}/offline-bundle`).expect(404)
    await as(leo.token).post("/api/attempts").send({ slug: SLUG }).expect(409)
    const card = ((await as(mia.token).get("/api/tests").expect(200)).body.tests as Array<{ slug: string; assigned: boolean; dueDate: string | null }>).find((t) => t.slug === SLUG)
    expect(card).toMatchObject({ assigned: true, dueDate: "2026-12-05" })
    await as(mia.token).get(`/api/tests/${SLUG}`).expect(200)
    await as(mia.token).get(`/api/tests/${SLUG}/offline-bundle`).expect(200)
    await as(mia.token).post("/api/attempts").send({ slug: SLUG }).expect(201)
  })

  it("does NOT enforce on resume: unassigned mid-attempt, the learner carries on", async () => {
    await adminCall("delete", `/assignments/${mia.studentId}`).expect(200)
    const resumed = await as(mia.token).post("/api/attempts").send({ slug: SLUG }).expect(200)
    await as(mia.token).get(`/api/attempts/${resumed.body.id as string}`).expect(200)
    // Inside an attempt, the library and the rules screen stay reachable (plan 2 does the same for an archived quiz).
    expect(await slugsFor(mia.token)).toContain(SLUG)
    await as(mia.token).get(`/api/tests/${SLUG}`).expect(200)
    // Another learner, with no attempt, still cannot see it.
    await as(leo.token).get(`/api/tests/${SLUG}`).expect(404)
  })

  it("does NOT enforce on offline sync: a journal for a hidden quiz is applied", async () => {
    const attemptId = randomUUID()
    const start = { eventSeq: 1, type: "start", clientAt: new Date(NOW.getTime() - 60_000).toISOString(), payload: { slug: SLUG, testVersionId: (fx as OfflineFixture).versionId } }
    const res = await as(leo.token).post("/api/attempts/offline-sync").send({ attemptId, clientSentAt: NOW.toISOString(), events: [start] }).expect(200)
    expect(res.body).toMatchObject({ attemptId, applied: 1, ackedThrough: 1 })
  })
})
```

- [ ] **Step 2: Run it**

Run: `cd packages/server && npx vitest run test/assignment-access.e2e.test.ts`
Expected: PASS. A failing case names its task: "four places" -> Task 3; "resume" or "sync" -> Task 4. The 409 on `POST /attempts` is the existing `test_not_published` mapping, by design: a hidden quiz reads like a missing one.

- [ ] **Step 3: Commit**

```bash
git add packages/server/test/assignment-access.e2e.test.ts
git commit -m "test(server): assignment enforced in four places and not on resume or sync"
```

---

### Task 12: OpenAPI and the full gate

**Files:**
- Modify: `docs/api/openapi.yaml`

**Interfaces:**
- Produces: contract entries for the six endpoints and their schemas, `StudentDisabled`, `TestCard.assigned/dueDate`, `AdminLearnerSummary.level/disabled`. File b's MCP tests assert these path keys exist (`/admin/learners/{id}`, `/admin/tests/{testId}/visibility`, `/admin/tests/{testId}/assignments`, `/admin/tests/{testId}/assignments/{studentId}`).

- [ ] **Step 1: Add the paths** after the `/admin/learners:` block (before `/admin/math/generation-requests:`)

```yaml
  /admin/learners/{id}:
    parameters: [{ name: id, in: path, required: true, schema: { type: string, format: uuid } }]
    get:
      tags: [Admin]
      operationId: getAdminLearner
      summary: One learner's profile, status, assignments and recent attempts
      responses:
        "200": { description: The learner., content: { application/json: { schema: { $ref: "#/components/schemas/AdminLearnerDetail" } } } }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
    patch:
      tags: [Admin]
      operationId: updateAdminLearner
      summary: Change a learner's name or level, or pause or resume their access
      description: |
        `disabled: true` pauses access: every learner route answers 403 `student_disabled` from the
        learner's next request. An admin cannot pause their own profile (409 `cannot_disable_self`).
        A change that alters nothing writes no audit row.
      requestBody: { required: true, content: { application/json: { schema: { $ref: "#/components/schemas/AdminLearnerPatch" } } } }
      responses:
        "200": { description: The learner after the change., content: { application/json: { schema: { $ref: "#/components/schemas/AdminLearnerDetail" } } } }
        "400": { description: Invalid patch (invalid_learner_patch)., content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } } }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { description: The admin tried to pause their own profile (cannot_disable_self)., content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } } }
  /admin/tests/{testId}/visibility:
    parameters: [{ name: testId, in: path, required: true, schema: { type: string, format: uuid } }]
    put:
      tags: [Admin]
      operationId: setTestVisibility
      summary: Show a quiz to everyone, or only to assigned learners
      requestBody:
        required: true
        content: { application/json: { schema: { type: object, required: [visibility], additionalProperties: false, properties: { visibility: { $ref: "#/components/schemas/TestVisibility" } } } } }
      responses:
        "200": { description: The visibility now in force., content: { application/json: { schema: { type: object, required: [testId, visibility], properties: { testId: { type: string, format: uuid }, visibility: { $ref: "#/components/schemas/TestVisibility" } } } } } }
        "400": { description: Invalid body (invalid_visibility)., content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } } }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
  /admin/tests/{testId}/assignments:
    parameters: [{ name: testId, in: path, required: true, schema: { type: string, format: uuid } }]
    get:
      tags: [Admin]
      operationId: listTestAssignments
      summary: Who a quiz is assigned to, with due dates
      responses:
        "200": { description: The quiz's visibility and its assignments., content: { application/json: { schema: { $ref: "#/components/schemas/AdminTestAccess" } } } }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
  /admin/tests/{testId}/assignments/{studentId}:
    parameters:
      - { name: testId, in: path, required: true, schema: { type: string, format: uuid } }
      - { name: studentId, in: path, required: true, schema: { type: string, format: uuid } }
    put:
      tags: [Admin]
      operationId: assignTest
      summary: Assign a quiz to a learner, or change the due date
      description: Replaces the assignment; a missing `dueDate` means none. The due date is shown and never blocks. A repeat changes nothing and writes no audit row.
      requestBody:
        required: false
        content: { application/json: { schema: { type: object, additionalProperties: false, properties: { dueDate: { type: [string, "null"], format: date, description: "2000-01-01 to 2100-12-31." } } } } }
      responses:
        "200": { description: The assignment now in force., content: { application/json: { schema: { type: object, required: [testId, studentId, dueDate, created], properties: { testId: { type: string, format: uuid }, studentId: { type: string, format: uuid }, dueDate: { type: [string, "null"], format: date }, created: { type: boolean } } } } } }
        "400": { description: Invalid body (invalid_assignment)., content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } } }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
    delete:
      tags: [Admin]
      operationId: unassignTest
      summary: Remove a learner's assignment (past results stay)
      responses:
        "200": { description: Removed., content: { application/json: { schema: { type: object, required: [testId, studentId, removed], properties: { testId: { type: string, format: uuid }, studentId: { type: string, format: uuid }, removed: { type: boolean, const: true } } } } } }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { description: Not assigned, or no such quiz or learner (assignment_not_found)., content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } } }
```

- [ ] **Step 2: Add the response and schemas**

Under `components/responses`, after `AdminOnly`:

```yaml
    StudentDisabled:
      description: The learner's access is paused (`student_disabled`): sent on every learner route from the next request, including `POST /session`. Clients keep unsent answers and send them after the next successful sign-in.
      content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } }
```

Change `/session`'s `"403"` description to `Email not permitted, or access paused (role_not_granted, student_disabled).`; add `"403": { $ref: "#/components/responses/StudentDisabled" }` under the `"401"` line of `GET /me`, `GET /tests` and `POST /attempts` (if one already has a `"403"`, append the type to its description). In `TestCard` add, and list in `required`:

```yaml
        assigned: { type: boolean, description: An admin assigned this quiz to this learner. }
        dueDate: { type: [string, "null"], format: date, description: Shown, never enforced; an overdue quiz can still be started. }
```

Add `level` (`oneOf` the existing level schema or null) and `disabled` (boolean) to `AdminLearnerSummary`, both in `required`. Then add:

```yaml
    TestVisibility: { type: string, enum: [everyone, assigned] }
    AssignmentState: { type: string, enum: [not_started, done, overdue] }
    AdminLearnerPatch:
      type: object
      minProperties: 1
      additionalProperties: false
      properties:
        displayName: { type: string, minLength: 1, maxLength: 200 }
        level: { oneOf: [{ $ref: "#/components/schemas/StudentLevel" }, { type: "null" }] }
        disabled: { type: boolean }
    AdminLearnerDetail:
      allOf:
        - { $ref: "#/components/schemas/AdminLearnerSummary" }
        - type: object
          required: [createdAt, disabledAt, isSelf, assignments, attempts]
          properties:
            createdAt: { type: string, format: date-time }
            disabledAt: { type: [string, "null"], format: date-time }
            isSelf: { type: boolean, description: The signed-in admin is this learner; pausing is refused. }
            assignments:
              type: array
              items:
                type: object
                required: [testId, testTitle, dueDate, state, assignedAt]
                properties:
                  testId: { type: string, format: uuid }
                  testTitle: { type: string }
                  dueDate: { type: [string, "null"], format: date }
                  state: { $ref: "#/components/schemas/AssignmentState" }
                  assignedAt: { type: string, format: date-time }
            attempts: { type: array, description: The latest finished attempts (up to 20)., items: { $ref: "#/components/schemas/AdminResultSummary" } }
    AdminAssignment:
      type: object
      required: [id, learnerId, learnerName, learnerEmail, learnerDisabled, dueDate, assignedBy, assignedAt, state]
      properties:
        id: { type: string, format: uuid }
        learnerId: { type: string, format: uuid }
        learnerName: { type: string }
        learnerEmail: { type: string }
        learnerDisabled: { type: boolean }
        dueDate: { type: [string, "null"], format: date }
        assignedBy: { type: string, description: The admin subject that first assigned it. }
        assignedAt: { type: string, format: date-time }
        state: { $ref: "#/components/schemas/AssignmentState" }
    AdminTestAccess:
      type: object
      required: [testId, visibility, assignments]
      properties:
        testId: { type: string, format: uuid }
        visibility: { $ref: "#/components/schemas/TestVisibility" }
        assignments: { type: array, items: { $ref: "#/components/schemas/AdminAssignment" } }
```

If `AdminResultSummary` or `StudentLevel` carry other names, use the names already in the file (`grep -n "AdminResult\|StudentLevel" docs/api/openapi.yaml`).

- [ ] **Step 3: Lint the contract, then run the whole gate**

Run: `pnpm lint:api`
Expected: no errors (warnings that exist on the unmodified file are acceptable).

Run: `pnpm exec prettier --write packages/db packages/common packages/server docs/api/openapi.yaml && pnpm exec oxlint packages/db packages/common packages/server && pnpm typecheck`
Expected: PASS. A type error naming `StudentRow`, `TestCardRow` or `AdminLearnerSummary` means a literal in a test lacks the new fields: add `assigned: false, dueDate: null` or `level: null, disabled: false` there. (`packages/app` has its own types, which file b changes.)

Run: `pnpm --filter @pp/common test && pnpm --filter @pp/db test && pnpm --filter @pp/server test`
Expected: PASS. Every db and server test file starts its own container (about 70 s each): allow 30-60 minutes.

- [ ] **Step 4: Commit**

```bash
git add docs/api/openapi.yaml packages
git commit -m "docs(api): learner pause, quiz visibility and assignment endpoints"
git status --short && git log --oneline -12
```

Expected: only this file's commits, tree clean, nothing pushed.

---

## Rollout (owner-run, not part of execution)

A merge to `main` deploys production; anything in `ai-devops` needs the owner's approval. This file is safe to release alone (the learner app ignores the new fields), but files b and c are released the same way, after it.

1. Merge after plan 2 (migration 1018 must exist before 1019). The quiz service runs migration 1019 at start: every quiz becomes `visibility = 'everyone'`, nobody is paused, no assignments exist. Nothing changes for learners.
2. Read-only checks: `SELECT visibility, count(*) FROM test GROUP BY 1` shows only `everyone`; `SELECT count(*) FROM student WHERE disabled_at IS NOT NULL` is 0.
3. With a test learner, pause then resume through the admin API (or file c's screen) and confirm the very next learner request is 403 `student_disabled`, and the resume restores it without a new sign-in.
4. No new environment variable, Helm value, DNS or Kong change.

## Interfaces for later plans (files b and c, plan 5)

- `@pp/db/admin`: `loadTestAccess`, `setTestVisibility`, `upsertAssignment`, `removeAssignment`, `loadAdminLearner`, `updateAdminLearner`, `AssignOutcome`, `AdminLearnerRow`. `@pp/db`: `isStudentDisabled`, `StudentRow.disabledAt`, `TestCardRow.assigned/dueDate`. Predicate `visibleToStudentSql(testAlias, studentParam)` (plan 2's archive filter is ANDed beside it).
- `@pp/common`: `AdminLearnerDetail`, `AdminLearnerSummary` (`level`, `disabled`), `AdminLearnerAssignment`, `AdminAssignment`, `AdminTestAccess`, `AdminLearnerLevel`, `AdminTestVisibility`, `AdminAssignmentState`, `adminLearnerPatchSchema`, `adminVisibilitySchema`, `adminAssignmentSchema`.
- Wire, all in `docs/api/openapi.yaml`: `GET|PATCH /api/admin/learners/{id}`, `PUT /api/admin/tests/{testId}/visibility`, `GET /api/admin/tests/{testId}/assignments`, `PUT|DELETE /api/admin/tests/{testId}/assignments/{studentId}`; `GET /api/tests` cards carry `assigned` and `dueDate`; every learner route can answer 403 `student_disabled`.
- Problem types: `student_disabled` (403), `learner_not_found`, `test_not_found`, `assignment_not_found` (404), `invalid_learner_patch`, `invalid_visibility`, `invalid_assignment` (400, with `issues`), `cannot_disable_self` (409). Audit actions: `quiz_visibility_changed`, `quiz_assigned`, `quiz_assignment_due_changed`, `quiz_unassigned`, `learner_profile_updated`, `learner_access_paused`, `learner_access_resumed`.
- Server helpers for new admin controllers: `src/admin/params.ts` (`isUuid`, `calendarDay`, `learnerNotFound`, `testNotFound`), `src/admin/actor.ts` (`actorOf`, `AdminRequest`).

## Self-review

- Spec coverage: migration 1019 (1); pause on every student route from the next request (2, 8); admin cannot pause self (7, 9); visibility and assignment with due date and `assigned_by` (1, 6); enforcement in list, detail, start, bundle and not on resume or sync, results stay (3, 4, 11); the learner library data (`assigned`, `dueDate`, 3); the six admin endpoints (5, 9, 10, 12); learners list status (7); audit in the same transaction with admin and client (6, 7, 9, 10); problem format (8-10); OpenAPI (12). Not here: MCP tools and the learner app (file b), admin screens (file c).
- Left out on purpose: reminder pushes still reach a paused learner's device (a follow-up in `listReminderCandidates`, not in the spec); an "overdue" list on the admin overview (not in the spec's API table; the `overdue` state is available per assignment and per learner); a quiz-list "Who sees it" column (would change plan 2's list query).
- Placeholders: none. Names `visibleToStudentSql`, `isStudentDisabled`, `setTestVisibility`, `upsertAssignment`, `removeAssignment`, `loadTestAccess`, `loadAdminLearner`, `updateAdminLearner`, `studentDisabledError`, `actorOf`, `calendarDay` are spelled the same wherever used.
- Carried to the hand-off: converting the `attempt_detail_viewed` and math-import audits to the actor form is plan 2's task 19 (plan 1 mentions "plan 3" in one place; nothing here needs it).
