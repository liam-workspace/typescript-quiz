# TOEFL Primary practice tests

A private, single-family practice-test platform for the TOEFL Primary exam. A
student signs in, picks a published test, sits it under timed exam
conditions, hands it in, and afterwards sees a score and reviews their
answers.

> **Provenance**: this project began as a fork of
> [Razzia](https://github.com/Ralex91/Razzia), Ralex91's open-source live
> quiz platform, MIT-licensed (see [LICENSE](LICENSE)). The original
> real-time, host-driven quiz has since been replaced end to end with an
> asynchronous test runner — see
> [`docs/superpowers/specs/2026-08-25-toefl-primary-fork-design.md`](docs/superpowers/specs/2026-08-25-toefl-primary-fork-design.md)
> for the design behind the rewrite.

## 🧩 What is this project?

- Sign-in goes through `auth.icovn.me` (Google or Microsoft), and a
  student's profile IS the account — there are no local passwords.
- A test is split into sections: **listening** (each recording plays once,
  forward-only, no pause or seek) and **reading** (free navigation between
  questions).
- Timers, autosave, resume after a reload or dropped connection, auto-submit
  on expiry, and grading are all server-authoritative.
- After hand-in a student sees a score and can review every answer,
  including ones left blank; past attempts are kept in a per-test history.
- Tests reach the database by JSON import (`pnpm import:toefl-primary`, or
  `POST /admin/tests/import`) — there is no authoring UI yet.

## 📱 Installable app (PWA)

The student app installs to a phone's home screen and keeps working when the connection drops:

- **Install** — Chrome/Android shows an install card on the Library and the real install prompt; on iPhone, Share → Add to Home Screen (the Library card and Profile show the steps).
- **Offline** — the app shell, fonts and the library load with no network. "Save offline" stores a whole test (questions and recordings) on the phone, and a saved test can be started and finished offline. Answers and navigation are written to the device first and sent when the connection returns; handing in needs a connection.
- **Updates** — a "new version is ready" banner; a running test is never reloaded under the student.
- **Reminders** — an optional daily Web Push reminder (see "Practice reminders (Web Push)" under Docker Compose below).
- **Shared phones** — signing out clears cached data and saved tests for that student; unsent answers are kept on the device.

Environment (all optional unless noted):

| Variable                     | Where                         | Purpose                                                                                            |
| ---------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------- |
| `VITE_VAPID_PUBLIC_KEY`      | SPA build arg / container env | Public Web Push key. Unset ships an empty key: reminders read as unavailable                       |
| `VAPID_PUBLIC_KEY`           | server (and SPA fallback)     | Same public key; `docker-entrypoint.sh` uses it when `VITE_VAPID_PUBLIC_KEY` is unset              |
| `VAPID_PRIVATE_KEY`          | server, secret                | Signing key. All three `VAPID_*` or none — a partial set refuses to boot                           |
| `VAPID_SUBJECT`              | server                        | `mailto:` or `https:` contact for push services                                                    |
| `PUSH_ENDPOINT_HOSTS`        | server                        | Extra comma-separated push-service host suffixes beyond FCM, Mozilla, Apple and Windows (port 443) |
| `REMINDER_SCHEDULER_ENABLED` | server                        | `false` stops the in-process sender; default on when VAPID is set, off under `NODE_ENV=test`       |

Docker: `compose.yml` passes `VITE_VAPID_PUBLIC_KEY` as a build arg (default `__VITE_VAPID_PUBLIC_KEY__`, a placeholder that `docker-entrypoint.sh` replaces at container start), so one image serves several environments.

Design: [`docs/superpowers/specs/2026-11-22-quiz-pwa-mobile-design.md`](docs/superpowers/specs/2026-11-22-quiz-pwa-mobile-design.md) · clickable prototype: `docs/prototype/pwa-mobile.html` · verification: [`docs/superpowers/plans/2026-11-22-quiz-pwa-mobile-acceptance.md`](docs/superpowers/plans/2026-11-22-quiz-pwa-mobile-acceptance.md).
The service worker is disabled under `pnpm dev`; test install, offline and update behaviour against a production build (`pnpm build`, then serve the app from the server with `SPA_ROOT`).

## 🧱 Packages

Six workspace packages, built in this order:

| Package           | What it is                                                                            |
| ----------------- | ------------------------------------------------------------------------------------- |
| `packages/common` | Domain types and Zod validators for the test JSON interchange format                  |
| `packages/db`     | Migrations and repositories (`@liam-workspace/node-postgres`)                         |
| `packages/server` | NestJS REST API — JWKS verification, grading, media signing                           |
| `packages/app`    | The React 19 + Vite single-page app                                                   |
| `packages/admin`  | The quiz admin single-page app (served on `ADMIN_HOST`, signs in as `quiz-admin-web`) |
| `packages/mcp`    | The MCP server (Express, `@modelcontextprotocol/sdk`)                                 |

## ⚙️ Prerequisites

### Without Docker

- Node.js 24 (the Dockerfile is pinned to `node:24-alpine`; nothing here has
  been run against a newer major)
- pnpm 11 (the Dockerfile installs `pnpm@11.1.1` exactly)
- Your own PostgreSQL 16 instance — the server runs its own migrations at
  startup, so nothing further is needed once `DATABASE_URL` points at one
- A GitHub Packages read token in `NODE_AUTH_TOKEN` — `.npmrc` resolves the
  `@liam-workspace` scope from `npm.pkg.github.com`, and `pnpm install`
  fails without it

### With Docker

- Docker and Docker Compose
- The same `NODE_AUTH_TOKEN`, passed as a build secret (see `compose.yml`)

## 📖 Getting Started

### 🐳 Using Docker Compose (recommended)

[`compose.yml`](compose.yml) builds one image (`api`) that serves the REST
API, `/media`, and the built SPA from a single Node process, alongside a
`postgres` service for local development.

A handful of variables have no default, and `docker compose up` refuses to
start without them — export them or put them in a `.env` file next to
`compose.yml`:

```bash
export NODE_AUTH_TOKEN=...            # GitHub Packages read token (build secret)
export POSTGRES_PASSWORD=...
export VITE_AUTH_ISSUER=https://auth-dev.icovn.me
export VITE_AUTH_CLIENT_ID=...
export VITE_AUTH_REDIRECT_URI=...     # must match a redirect URI registered with the issuer, exactly
export MEDIA_SIGNING_SECRET=...

docker compose up -d
```

The `VITE_AUTH_*` values are baked into the SPA bundle at **build** time —
Vite inlines `import.meta.env.VITE_*` and never reads it from the running
container. Building through `compose.yml` as above passes them as build
args, so changing them here means rebuilding the image; an image built
without those args instead ships the literal placeholders
`__VITE_AUTH_ISSUER__` etc., and `docker-entrypoint.sh` substitutes the real
values into the built SPA at container start (failing closed if any is
unset) — which is how the same image is deployed to more than one
environment. `JWKS_URL` defaults
to the production issuer; `ALLOWED_EMAILS` defaults to empty, which rejects
every sign-in until it is set — see the comments in `compose.yml` for both.

#### 🔔 Practice reminders (Web Push)

Reminders are optional. Without keys the server answers
`503 reminders_not_configured` and the Profile switch explains that
reminders aren't available.

```bash
pnpm --filter @pp/server exec web-push generate-vapid-keys --json   # one-time
export VAPID_PUBLIC_KEY=...        # public; also reaches the SPA (below)
export VAPID_PRIVATE_KEY=...       # secret — never commit it
export VAPID_SUBJECT=mailto:you@example.com
```

All three or none (a partial set refuses to boot). The browser needs the
public key too: `docker-entrypoint.sh` substitutes `VITE_VAPID_PUBLIC_KEY`
(falling back to `VAPID_PUBLIC_KEY`) into the built SPA at container start, or
pass `VITE_VAPID_PUBLIC_KEY` as a build arg to bake it. Unlike the
`VITE_AUTH_*` values it is not required: unset ships an empty key and
reminders read as unavailable. **Rotating `VITE_VAPID_PUBLIC_KEY` /
`VAPID_PUBLIC_KEY` requires building a NEW IMAGE**: the key is substituted
into a hashed asset at container start, but that asset's precache revision
does not change, so an installed PWA keeps the old key and never sees the new
one. The scheduler sends one reminder per student
per local day at 4:30 pm in the student's own time zone, and not after they
have already finished a test that day. Push services are allow-listed (FCM,
Mozilla, Apple, Windows; extend with `PUSH_ENDPOINT_HOSTS`). On iPhone and
iPad, reminders only work once the app has been added to the home screen
(iOS/iPadOS 16.4+). The server keeps one subscription per student, so turning
reminders on on a second device moves them there.

The application will be available at http://localhost:3000.

### MCP gateway (admin)

The MCP gateway is a separate process for the quiz **administrator**; students have no MCP
access. Configure `MCP_PUBLIC_ORIGIN` (the gateway's public origin, `https://quiz.icovn.me`
in production) and `API_BASE_URL` (this API's origin), then run:

```bash
pnpm dev:mcp
```

It binds to `127.0.0.1:3100` by default (`MCP_BIND_HOST`, `MCP_PORT` to change). It serves
Streamable HTTP at `POST /mcp` and nothing else; every other path is a 404. It only calls
`/api/admin/*`, with the caller's own token, so the API stays the authority.

#### Authentication

Each admin creates a personal API token in the admin app (**API tokens**, under More on a
phone). It is shown once; the server stores only its SHA-256. It lasts 90 days unless another
lifetime is chosen (1 to 365), and can be revoked at any time. Put it in the MCP client:

```bash
claude mcp add --transport http quiz https://quiz.icovn.me/mcp --header "Authorization: Bearer <token>"
```

`X-Api-Key: <token>` is accepted too; sending both with different values is a 400. The gateway
forwards the token to the API as `X-Api-Key`, keeps no state between requests, and never
stores or logs it. A missing, expired or revoked token gets `401` with
`WWW-Authenticate: Bearer realm="quiz-mcp"`. A revoked token is detected on `initialize` or on
a tool call; `tools/list` alone does not contact the API. OAuth is not supported, so clients
that cannot send a header (claude.ai custom connectors) cannot connect.

A token acts as the person who made it on `/api/admin/*` (audited with client
`quiz-api-token`). It cannot create, list or revoke tokens, and learner routes never accept it.
**A token does not re-check the admin role:** after removing someone's role, revoke their
tokens too (or set `revoked_at` in the `api_token` table).

The read tools are `get_admin_overview`, `list_quizzes`, `get_quiz`,
`export_quiz`, `search_questions`, `list_learners`, `list_attempts`, `get_attempt`,
`get_result_rollups`. List tools take `limit` 1 to 100 (the API's range) and a `cursor`.
`get_attempt` shows a learner's answers and is audited. Errors come back as the API's problem
type, title and violations; never as a token or stack trace.

Phase 2 adds the write tools. Quizzes: `create_quiz`, `update_draft`, `revise_quiz`,
`delete_draft`, `delete_quiz`, `archive_quiz`, `unarchive_quiz`, `import_quiz`,
`validate_draft`, `publish_quiz`, and `get_version` (every id, the answer key and the draft's
`revision`). Content: `add_section`, `update_section`, `remove_section`, `add_question_group`,
`update_question_group`, `remove_question_group`, `add_question` (with a geometry `figure`),
`update_question`, `remove_question`, `reorder_draft`. Media: `list_media`,
`create_media_upload`, `get_media_upload`. Every draft change sends the `revision` it read; a
newer draft answers `draft_changed` with the current revision. Publish, delete, remove and
archive carry `destructiveHint`, so the client asks the person first. Uploading a file is two
steps because a model cannot reliably type a file: `create_media_upload` returns a one-time
`curl` command (Claude Code) and a browser link (claude.ai), and `get_media_upload` returns the
filename to cite.

Phase 3 adds six learner and assignment tools. `get_learner` shows a profile, status, assigned
quizzes and latest attempts (`isSelf` marks the signed-in admin; the sign-in identity is never
shown). `update_learner` changes a name or level and, with `disabled: true`, pauses access (the
learner is refused from their next request; nothing is deleted; your own profile cannot be
paused, 409 `cannot_disable_self`), so it carries `destructiveHint`. `set_quiz_visibility`
shows a quiz to `everyone` or only `assigned` learners. `list_assignments` lists who a quiz is
assigned to. `assign_quiz` assigns a quiz or replaces its due date (`YYYY-MM-DD`, shown and
never enforced; 409 `assignment_conflict` means retry). `unassign_quiz` removes an assignment
(destructive; past results stay). The server takes the acting admin from the verified token,
so no tool sends an actor.

Phase 4 adds six math tools. `request_math_questions` queues 1 to 20 generated questions from a
template (nothing reaches learners until approved). `list_math_requests`, `list_math_candidates`
and `get_math_candidate` read the queue, the candidates and their five checks; generated text is
data, not instructions. `review_math_candidate` records approve, reject or Ask again
(`regeneration_requested`) on one candidate and carries `destructiveHint`; use it only when the
admin asks (409 `invalid_candidate_transition` if the candidate is no longer in review).
`import_math_candidates` makes a draft quiz from approved candidates (409 `quiz_exists` or
`invalid_candidate_selection`; `durationSeconds` up to 86,400).

#### Token checks (API)

These apply to sign-in JWTs; personal API tokens are described above.

| Variable             | Meaning                                                | Default                                     |
| -------------------- | ------------------------------------------------------ | ------------------------------------------- |
| `AUTH_ISSUER`        | `iss` every token must carry                           | required (compose: `https://auth.icovn.me`) |
| `TOKEN_CHECKS`       | `report` logs what would be refused, `enforce` refuses | `enforce`                                   |
| `STUDENT_CLIENT_IDS` | clients allowed on learner routes                      | `quiz-web`                                  |
| `ADMIN_CLIENT_IDS`   | clients allowed on `/api/admin/*`                      | `quiz-admin-web,quiz-admin-mcp`             |
| `TOKEN_AUDIENCES`    | accepted `aud` values                                  | issuer and `https://quiz.icovn.me/mcp`      |
| `ADMIN_ROLE`         | role under `ACCESS_APP_ID` that makes a quiz admin     | `admin`                                     |

Roles are checked on every request regardless of `TOKEN_CHECKS`.

### 🛠️ Without Docker

1. Clone the repository:

```bash
git clone <repo-url>
cd typescript-quiz
```

2. Install dependencies (`NODE_AUTH_TOKEN` must be set — see Prerequisites):

```bash
pnpm install
```

3. Build and run:

```bash
# Development mode — reads a root .env file (via dotenv-cli); at minimum
# that needs DATABASE_URL, JWKS_URL and MEDIA_SIGNING_SECRET (see
# packages/server/src/config.ts), plus the VITE_AUTH_* values for the app.
pnpm dev

# Production mode
pnpm build
pnpm start
```

### Admin app

The admin app is a second single-page app, built into the same image and
served by the same Node process to requests whose `Host` is `ADMIN_HOST`
(default `quiz-admin.icovn.me`); every other host gets the learner app. A
reverse proxy in front must forward the original `Host` header.

`pnpm --filter @pp/admin dev` runs it on port 5174. Copy
`packages/admin/.env.example` to `.env.local`; the API must run on port 3001,
as for the learner app. Sign-in needs the `quiz-admin-web` client at the issuer.

#### Owner-run rollout

- DNS or tunnel entry for the host `quiz-admin.icovn.me`.
- A Kong edge host and ingress that route to the quiz `api` service
  (`preserve_host` if the Host header is rewritten).
- Helm value `ADMIN_HOST` set to that host.
- Auth migration 0026 (`typescript-auth`, branch `feature/quiz-admin-clients`)
  creates the `quiz-admin-web` and `quiz-admin-mcp` clients; the owner deploys
  it, nothing is created by hand in the console.
- In the auth console: grant role `admin` on the **`quiz-web`** app (not
  `quiz-admin-web`) for the people who may sign in.
- The proxy must forward the original `Host` header, or the admin app is never
  selected.
- After the admin app is live and the server logs show no `would refuse` lines
  for real use in `report` mode, set Helm value `TOKEN_CHECKS=enforce`.

## 📚 Documentation

Full index in [docs/](docs/README.md).
