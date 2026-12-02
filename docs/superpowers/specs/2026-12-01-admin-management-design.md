# Admin Management Through the Web and MCP: Design

Status: approved with the prototypes (2026-12-02). Revised for the web/admin split
and geometry. Prototypes: `docs/prototype/split/web.html` (learner) and
`docs/prototype/split/admin.html` (admin); every screen, state and wording in
them is the reference for the web apps.

## Contents

1. [Intent](#intent)
2. [Decisions](#decisions)
3. [Architecture](#architecture)
4. [Phase 1: security and the admin MCP](#phase-1-security-and-the-admin-mcp)
5. [Phase 2: quizzes, questions and media](#phase-2-quizzes-questions-and-media)
6. [Phase 3: learners and assignment](#phase-3-learners-and-assignment)
7. [Phase 4: math generation](#phase-4-math-generation)
8. [Errors and audit](#errors-and-audit)
9. [Testing](#testing)
10. [Rollout](#rollout)
11. [Out of scope](#out-of-scope)
12. [Known limits](#known-limits)

## Intent

The administrator of this single-family practice platform can manage quizzes,
questions, media and learners from the web admin and from Claude through MCP,
under the same rules in both places. The security problems found on 2026-12-01
are fixed first.

Success means:

- A quiz can be created, edited, validated, published, revised and archived
  from either surface.
- Audio and images can be uploaded from either surface.
- A learner's access, profile and assigned quizzes can be managed from either
  surface.
- A token that is not for this app, or not held by an admin, changes nothing.

Geometry questions (figures drawn from numbers) are part of the quizzes this
manages. The admin is a separate web app from the learner app.

This replaces the student-facing, read-only gateway in
`2026-11-14-mcp-oauth-gateway-design.md`. It extends
`2026-11-16-admin-module-design.md`, whose rules on frozen published versions,
human approval of math candidates and role grants staying at the identity
provider still apply.

## Decisions

| Topic | Decision |
| --- | --- |
| "Users of a quiz" | App access and profiles, plus per-quiz assignment. No groups. |
| MCP audience | Admins only. The five student tools are removed. |
| Media upload | Supported through MCP and the web admin. |
| Web apps | Two separate apps: the learner app (`quiz.icovn.me`, today's `packages/app`) and a new admin app (`quiz-admin.icovn.me`, new `packages/admin`). Each has its own sign-in client. The admin app needs only the `admin` role, not `student` |
| Rules | One admin API. The admin app and MCP are clients of it. |
| Geometry | New section type `geometry`. A question may carry a `figure` drawn from numbers: rectangle, triangle with two known angles, circle with a radius, or one angle. Other diagrams use uploaded images |
| Wording | Admins "pause access"; a paused learner sees "Your practice is paused" |
| Invitations and roles | Stay in the auth.icovn.me console. |
| Questions | Stay inside their quiz. No shared question bank. |

Rejected: MCP writing to the database directly (duplicates rules, skips audit);
a second MCP endpoint for students (not wanted).

## Architecture

```mermaid
flowchart LR
  Web[Admin web app] -->|quiz-admin-web token| AdminApi["/api/admin/*"]
  Claude[Claude] -->|quiz-admin-mcp token| Mcp["/mcp"]
  Mcp -->|same token, loopback| AdminApi
  Claude -->|one-time upload token| Upload["/api/media-uploads"]
  AdminApi --> Db[(PostgreSQL)]
  Upload --> Db
  Learner[Learner web app] -->|quiz-web token| StudentApi["/api/*"]
  StudentApi --> Db
```

- The MCP gateway stays a stateless sidecar. It never imports `@pp/db`.
- Its API client gains write methods and only accepts paths under `/api/admin/`.

## Phase 1: security and the admin MCP

### Token checks (server)

After the signature check, from the verified payload:

| Check | Rule |
| --- | --- |
| `iss` | Equals `AUTH_ISSUER` exactly |
| `exp` | Present and in the future |
| `client_id` | Student routes: `quiz-web`. Admin routes: `quiz-admin-web` or `quiz-admin-mcp` |
| `aud` | `AUTH_ISSUER` or `https://quiz.icovn.me/mcp` |
| Service tokens | Rejected |

Client IDs and audiences come from configuration so local development can use
its own. `TOKEN_CHECKS=report|enforce` controls these four claim checks only:
`report` logs what would be refused (client ID and audience, never the token).

### Roles

- **Student routes** (everything outside `/api/admin` that needs sign-in)
  require `student` in `rolesByApp["quiz-web"]` on every request, not only at
  `POST /session`.
- **Admin routes** require `admin` in `rolesByApp["quiz-web"]`, or the global
  admin role. One function, `isQuizAdmin(claims)`, is used by the guard and by
  `GET /api/me`.
- The admin app and the MCP need `admin` only. A person who is both admin and
  learner signs in to each app separately. Roles live on the `quiz-web` row for
  every client; only the signing client differs.

### Sign-in service (`typescript-auth`, migration 0026)

Idempotent inserts:

- Client `quiz-admin-web`: public, `authorization_code` and `refresh_token`,
  `sign_in_requirement = 'open'`, redirect URIs `https://quiz-admin.icovn.me/auth/callback`
  and `http://localhost:5174/auth/callback`.
- Client `quiz-admin-mcp`: public, `authorization_code` and `refresh_token`,
  `sign_in_requirement = 'open'` (the quiz API enforces the role), redirect
  URIs `https://claude.ai/api/mcp/auth_callback`,
  `https://claude.com/api/mcp/auth_callback` and
  `http://localhost:8976/callback`.
- Role `admin` on `quiz-web`, only where the `quiz-web` row exists.

Granting the role to a person stays a console action.

### Smaller fixes

- `upsertStudentBySubject` sets `display_name` only when creating the row.
- Publish, import and media upload write audit rows (see
  [Errors and audit](#errors-and-audit)).
- Protected-resource metadata adds `scopes_supported`:
  `openid email profile roles offline_access`.

### Admin MCP

Same URL, `https://quiz.icovn.me/mcp`. `initialize` and `tools/list` probe a new
`GET /api/admin/me`; 401 returns the OAuth challenge and 403 returns "This
account is not a quiz admin."

Phase 1 tools, all read-only, each mirroring an existing endpoint:
`get_admin_overview`, `list_quizzes`, `get_quiz`, `export_quiz`,
`search_questions`, `list_learners`, `list_attempts`, `get_attempt`,
`get_result_rollups`. List limits match the API's limits, and a test pins that.

Claude Code setup:

```bash
claude mcp add --transport http --scope user \
  --client-id quiz-admin-mcp --callback-port 8976 \
  quiz-admin https://quiz.icovn.me/mcp
```

## Phase 2: quizzes, questions and media

### Lifecycle

| Action | Rule |
| --- | --- |
| Create | New quiz with an empty draft |
| Revise | Clone the published version into a draft. One draft per quiz |
| Delete draft | Only when a published version also exists |
| Delete quiz | Only if never published; removes its draft |
| Archive / unarchive | Archived: hidden from the library and no new attempts. Past results stay visible; attempts in progress can finish |
| Publish | Must name the draft revision; refused while violations exist |

- Revise copies, in one transaction: sections, instructions, stimuli, groups,
  questions with the same `question_key`, choices, tags and `question_math`
  rows. It must clone in the database. Export then import would lose worked
  solutions.
- Deleting a draft or a never-published quiz releases math candidates that
  point at the removed draft
  (`ai_generation_candidate.test_version_id`) so they can be imported again.
- Import into a quiz that already has a draft returns 409 `draft_exists`.

### Draft editing

- Resources: quiz title and level; sections (with instructions and playback
  rules); question groups (with their stimulus); questions (prompt, formula
  blocks, type, points, tags, choices). Each can be added, changed, removed and
  reordered.
- A question update replaces its whole choice list, so choices can be added and
  removed.
- `question_key` is generated when omitted and never changes.
- Validation reuses the `@pp/common` schemas, including the SVG allowlist and
  the rule that a stimulus may only tighten playback limits.
- The draft's duration is the sum of its sections, maintained by the server.
- Reordering renumbers inside the transaction through a temporary offset,
  because ordinals are unique.
- A question with a verified solution (`question_math`) cannot be edited
  (409 `math_question_locked`). It can be moved, or removed and replaced.
- Questions written by hand or by Claude have no worked solution.

### Concurrency

`test_version.revision` starts at 1. Every draft change and publish sends the
revision it read. The server increments it in the same transaction, or returns
409 `draft_changed` with the current revision.

### Publication checks

Existing violations, plus `no_sections`, `empty_section`, `empty_group` and
`invalid_formula` (every math block must render with the renderer used by math
import). `GET .../validation` returns them without publishing.

### API

| Method and path under `/api/admin` | Purpose |
| --- | --- |
| `POST /tests` | Create |
| `POST /tests/:testId/draft`, `DELETE` same | Revise, delete draft |
| `DELETE /tests/:testId` | Delete never-published quiz |
| `PUT /tests/:testId/archive`, `DELETE` same | Archive, unarchive |
| `PATCH /drafts/:versionId` | Title, level |
| `POST`, `PATCH`, `DELETE` under `/drafts/:versionId/sections`, `/groups`, `/questions` | Edit content |
| `PUT /drafts/:versionId/order` | Reorder |
| `GET /drafts/:versionId/validation` | Dry run |
| `POST /tests/:testId/publish` | Now requires `revision` |
| `GET /media`, `GET /media/:id/preview-url` | Library |
| `POST /media/upload-tickets`, `GET` `/:id` | Start and check an MCP upload |

The existing question patch gains `revision`. `docs/api/openapi.yaml` is updated
with every change.

### Media upload

Same limits as today: MP3, WAV, PNG, JPEG or WebP, up to 20 MB.

MCP has no finished standard for sending a file to a server, and a model cannot
reliably type a file as base64. So `create_media_upload(kind, mimeType)` returns
a ticket with two ways to send the file:

1. **From a shell (Claude Code):**

   ```bash
   curl -sS -X POST https://quiz.icovn.me/api/media-uploads \
     -H "Authorization: Upload <token>" \
     -F "file=@/path/to/audio.mp3;type=audio/mpeg"
   ```

   The `type=` part is required: curl does not guess it for MP3, WAV or WebP.

2. **From a browser (claude.ai, Claude Desktop):** open
   `/admin/media?upload=<ticketId>`, signed in as admin, and choose the file.

The browser upload sends the ticket ID with the normal admin upload, which
completes the ticket the same way.

Then `get_media_upload(ticketId)` returns the media ID and filename to use in a
question.

Ticket rules:

- 32 random bytes; only the SHA-256 is stored; expires after 10 minutes;
  works once; bound to the kind and MIME type.
- `POST /api/media-uploads` checks the token in a guard, before the body is
  read. The ticket is marked used in the same transaction as the media row, so
  a failed upload can be retried.
- Uploading bytes that already exist resolves the ticket to the existing asset.
- The token can only add one media file. It cannot read or change anything.

Short pictures can still be sent as inline SVG in a question, with no upload.

Rejected: base64 tool arguments; the server fetching a URL (request forgery
risk); the experimental MCP file extension. Revisit the extension once it is
part of the specification.

### Surfaces

- **Admin app:** create, import and export; draft editor with formula preview,
  figure editor, learner preview, revision-conflict notice, a violations panel
  and an "unsaved changes" prompt when leaving the editor; media library with
  upload and preview.
- **MCP:** `create_quiz`, `update_draft`, `revise_quiz`, `delete_draft`,
  `delete_quiz`, `archive_quiz`, `unarchive_quiz`, `import_quiz`; add, update
  and remove for section, question group and question; `reorder_draft`,
  `validate_draft`, `publish_quiz`, `list_media`, `create_media_upload`,
  `get_media_upload`.

### Geometry figures

- Section type `geometry` joins listening, reading, vocabulary, grammar, math.
- `figure` on a question: `{kind:"rect",w,h}`, `{kind:"triangle",a,b}`,
  `{kind:"circle",r}` or `{kind:"angle",deg}` (`deg` may be `"?"`). Numbers are
  above zero; triangle `a + b < 180`; angle `0 < deg < 180`. Units are cm.
- The renderer lives in `@pp/common` and draws the figure and its screen-reader
  description from the numbers, with "Not drawn to scale" under it.
- Violation `figure_mismatch`: for the recognised prompts (area, perimeter of a
  rectangle; third angle of a triangle; diameter of a circle) the marked answer
  must equal the value computed from the figure; `invalid_figure` for bad
  numbers. Saving or publishing is refused while either exists.
- Included in export and import, in the MCP question tools (`figure` argument)
  and in the learner and admin previews.

### Data (migration 1018)

`question.figure` (jsonb, nullable); section type `geometry`; `test_version.revision`; `test.archived_at`; allow `duration_seconds = 0` on
drafts only; extend `publication_violation`; table `media_upload_ticket`
(`id`, `token_hash`, `kind`, `mime_type`, `created_by`, `expires_at`,
`used_at`, `media_asset_id`).

## Phase 3: learners and assignment

### Rules

- A learner appears after their first sign-in. The web admin links to the auth
  console for invitations and roles.
- **Disable:** every student route returns 403 `student_disabled` from the next
  request. An admin cannot disable their own profile.
- **Visibility:** each quiz is `everyone` (default, today's behaviour) or
  `assigned`.
- **Assignment:** quiz, learner, optional due date, who assigned it. The due
  date is shown and never blocks.
- Access is enforced in the library list, the quiz detail, starting an attempt
  and the offline bundle. It is **not** enforced when resuming an attempt or
  syncing offline work, so nothing a child has done is lost.
- Past results stay visible after unassigning.

### Offline work must survive a refusal

Today the app treats a 403 on sync as final: the journal is kept but never sent
again. For `student_disabled` and `role_not_granted`, both the offline journal
and the answer queue must instead hold the work and send it after the next
successful sign-in.

### API, surfaces and data

| Method and path under `/api/admin` | Purpose |
| --- | --- |
| `GET /learners/:id` | Profile, status, assignments, attempts |
| `PATCH /learners/:id` | Name, level, disabled |
| `PUT /tests/:testId/visibility` | Everyone or assigned |
| `GET /tests/:testId/assignments` | Who is assigned |
| `PUT`, `DELETE /tests/:testId/assignments/:studentId` | Assign, unassign |

- **Admin app:** learners list and detail (pause or resume access, profile,
  assignments, attempts, link to the auth console for invitations); visibility
  and assignment with an optional due date on the quiz page.
- **Learner app:** an "Assigned to you" group with due dates in the library; a
  "Your practice is paused" screen on `student_disabled`; held answers are kept
  and sent after the next sign-in.
- **MCP:** `get_learner`, `update_learner`, `set_quiz_visibility`,
  `list_assignments`, `assign_quiz`, `unassign_quiz`.
- **Migration 1019:** `student.disabled_at`; `test.visibility`; table
  `test_assignment`, unique per quiz and learner.

## Phase 4: math generation

Uses the existing endpoints; no new rules.

- **Admin app:** screens to request generation, review each candidate (approve,
  ask again, reject) and make a quiz from approved ones.
- **MCP:** `request_math_questions`, `list_math_requests`,
  `list_math_candidates`, `get_math_candidate`, `review_math_candidate`,
  `import_math_candidates`.
- `review_math_candidate` is used only when the admin asks for that decision.
- Generation gains two geometry templates, "Area of a rectangle" and "Angles in a
  triangle", whose candidates carry a figure and are checked against it. The
  two existing templates stay.
- Generation otherwise stays limited to the templates above. Claude can instead
  write math questions into a draft (phase 2).

## Errors and audit

- API errors keep the problem format. The MCP returns the problem type, title
  and violations to Claude, replacing the generic "unavailable" message, and
  never returns tokens or stack traces.
- Every admin change inserts an audit row **in the same transaction**, with the
  admin subject and the client ID. This includes the existing question patch.
- MCP tools declare `readOnlyHint` or `destructiveHint`. Publish, delete,
  remove, archive, disable, unassign and candidate review are destructive.
- The MCP keeps its response size guard and 256 KB request limit.

## Testing

- **Tokens and roles:** locally signed RS256 tokens covering wrong issuer,
  expired, no expiry, wrong client, wrong audience, no role, removed student
  role, quiz admin, global admin, and an MCP token on a student route. A route
  inventory test fails when a route has no guard decision.
- **Database (real PostgreSQL):** clone keeps keys and worked solutions;
  published rows stay immutable; revision conflicts; reorder; delete releases
  candidates; assignment enforced in all four places and not on resume or sync.
- **Upload:** expired, reused, wrong type, too large, duplicate bytes, and two
  uploads racing on one ticket.
- **MCP:** each tool maps to its endpoint; paths outside `/api/admin/` are
  refused; limits match the API.
- **App:** a refused sync is held and later sent.
- **End to end:** local auth provider with local client rows. Never production
  with a personal account.
- Every phase passes `pnpm typecheck`, `pnpm test` and `pnpm lint`.

## Rollout

A merge to `main` deploys production, so each phase is released separately.

Phase 1 also covers the admin app's first release (sign-in, overview and the
read-only lists). Deploy-plane work in `ai-devops`, done only with the owner's
approval: DNS and tunnel host `quiz-admin.icovn.me`, the Kong edge host, and the
`ADMIN_HOST` setting.

Phase 1, in order:

1. Release auth migration 0026 (both new clients).
2. Grant `admin` on `quiz-web` in the console (global admins already pass).
3. Add the new settings, with `TOKEN_CHECKS=report`, to the quiz Helm values in
   `ai-devops`.
4. Release the quiz app. Role checks apply immediately; old student MCP
   connections stop working.
5. Sign in on the web and through the new connector. Confirm the logs show no
   refusal for real use, then set `TOKEN_CHECKS=enforce`.
6. Remove the `quiz-mcp` client in the console (`mcp-gateway` belongs to another
   app and stays) and republish the MCP guide.

Phases 2 to 4 each add API, admin app and MCP together. Plans:

1. `2026-12-02-phase-1-security-and-admin-mcp.md`
2. `2026-12-02-phase-1b-admin-app-split.md`
3. `2026-12-02-phase-2-quizzes-questions-media.md`
4. `2026-12-02-phase-3-learners-and-assignment.md`
5. `2026-12-02-phase-4-math-generation.md`

## Out of scope

Groups, several families or editor roles; inviting users or granting roles from
the quiz; a shared question bank; deleting media; a server-side AI provider;
student access through MCP; shapes beyond the four figure kinds; a
browser Back-button prompt for unsaved editor changes.

## Known limits

- Role changes at the identity provider apply when the access token expires (up
  to 8 hours). Disabling in the quiz is immediate.
- Confirmation before a destructive MCP tool is up to the Claude client. The
  server cannot prove a person approved it.
- The admin MCP can show learners' answers to Claude. Attempt views stay
  audited.
- The upload token appears in the chat or terminal history. It expires in 10
  minutes and works once.
