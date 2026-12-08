# Phase 1b: Admin App Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the quiz admin as its own web app (`packages/admin`, `quiz-admin.icovn.me`): this file builds the signed-in app skeleton and the hosting for it (server host routing, Docker, compose); "What is left" lists the screens and the learner-app clean-up that a second plan file carries.

**Architecture:** `packages/admin` is a React 19 + Vite SPA signed in as the public OIDC client `quiz-admin-web`. It asks `GET /api/admin/me` whether the account may enter, then calls the existing `/api/admin/*` endpoints. Shell, tokens and CSS come from the approved prototype; screens whose data exists today are built, the rest are deferred. The server picks the learner or admin bundle from the request hostname (`ADMIN_HOST`); `/api` is identical on both hosts.

**Tech Stack:** React 19, Vite 8, TanStack Router (file routes, as in `packages/app`), Radix Dialog, the prototype's plain CSS, vitest + Testing Library, NestJS 11 + Express 5, `@liam-workspace/auth-client`.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Decisions "Web apps", Phase 1 "Rollout"). Reference UI: `docs/prototype/split/admin.html` and `docs/prototype/split/src/{base.css,base.js,admin.css,admin.js}`. Code being moved: see `docs/superpowers/specs/2026-11-16-admin-module-design.md`.

**Scope of this file.** The full Phase 1b work is about 3.5 times the ~2000-line limit for one plan file, so it is split. This file (Tasks 1-5) leaves a deployable skeleton: the admin app signs in as `quiz-admin-web`, guards itself with `GET /api/admin/me`, shows the shell and a stand-in overview, and the one image serves it on `ADMIN_HOST`. **Part 2** (see "What is left") adds the shared UI kit, moves the existing admin screens, builds the prototype screens that the API can feed, and removes the admin module from the learner app.

## Global Constraints

- OAuth client `quiz-admin-web` (public, PKCE, no `resource` parameter, as in the learner app). Redirect URIs `https://quiz-admin.icovn.me/auth/callback` and `http://localhost:5174/auth/callback`. Scopes `openid email profile roles offline_access`.
- Admin app needs the `admin` role only; it never calls `POST /api/session` or `GET /api/me`.
- Admin API is `/api/admin/*`. `GET /api/admin/me`: 200 admin, 401 no valid token, 403 `This account is not a quiz admin.` The 200 body is not relied on.
- Server config `ADMIN_HOST` (hostname, default `quiz-admin.icovn.me`). `/api` and `/health` are identical on both hosts.
- Light theme only; Nunito + IBM Plex Mono; dev port `5174` (strict: the redirect URI is exact); NOT a PWA (no service worker, manifest or offline install).
- Never show data the API cannot supply: such prototype screens go to "Deferred to plans 3-5", not mocks. Visible copy comes from the prototype.
- Style (enforced by `pnpm lint`): no semicolons, double quotes, trailing commas, 80 columns; oxlint rules in `oxlint.config.ts` (`curly` always, no `++`, `max-params` 3, `init-declarations`, blank lines around `if`/`return`/`export`, comments above the line and capitalised, no nested ternary); strict TS with `erasableSyntaxOnly`; `.js` suffix on relative imports.
- `frontend-lint`: `src/components/*` is stateless (no `useState`/`useEffect`/`useReducer`/`useLayoutEffect`; `useRef` ok) and must not import `pages/`, `hooks/` or a path containing `/api/`. State lives in `src/pages/*` and `src/lib/*`.
- **Code blocks below are written compactly.** After pasting a task's files run `pnpm exec oxlint --fix packages/admin && pnpm exec prettier --write packages/admin` (they restore blank-line padding and wrapping), then the **package gate**: `pnpm --filter @pp/admin typecheck && pnpm exec oxlint packages/admin && pnpm exec frontend-lint packages/admin/src && pnpm exec prettier --check packages/admin`. Fix whatever it reports.
- `packages/admin/src/route.gen.ts` is generated and committed (like `packages/app`). After adding a file under `src/pages` run `pnpm --filter @pp/admin exec vite build`; `git diff` must then show only route-tree changes.
- Branch `feature/admin-management` stays checked out. Commit after each task. Do not push.

## Review Focus

Failure modes the spec implies but a happy path misses, each pinned by a named test:

1. A signed-in non-admin (403) must reach the "not an admin" screen with a way to switch account, not a blank page or a sign-in loop, and send no data requests (Task 2, `admin-access.test.ts`).
2. A token that expires or is revoked mid-session: a 401 on any data call goes to sign-in and back to the same page, and a planted `//host` return path is ignored (Task 2, `api-client.test.ts`, `admin-pages.test.tsx`).
3. Hostnames in the wild (upper case, port, trailing dot, no `Host`): the admin bundle is served only on the exact admin host, an admin host with no admin bundle gets a JSON 404 and never the learner shell, `/api` is untouched (Task 4, `spa-roots.test.ts`).
4. A container started with `ADMIN_SPA_ROOT` set but no admin build inside must refuse to start, not serve the admin host from nothing; a placeholder left in the admin bundle must also refuse (Task 5, `docker-entrypoint.test.ts`).
5. The offline notice and toasts are live regions that exist before their text, and a sheet returns focus to what opened it (Task 3, `shell.test.tsx`).

## Task Overview

1. Scaffold `packages/admin` and port the prototype styles
2. Sign-in, API client and the admin access guard
3. App shell: nav, account and More sheets, offline banner, toasts
4. Server: serve the admin bundle on the admin host
5. Build, Docker and compose wiring

---

### Task 1: Scaffold `packages/admin` and port the prototype styles

**Files:**
- Create: `packages/admin/{package.json,tsconfig.json,vite.config.ts,vitest.config.ts,index.html,.env.example,public/icon.svg}`
- Create: `packages/admin/src/main.tsx`, `src/styles/{index.css,prototype.css,legacy.css,styles.test.ts}`, `src/test/setup.ts`, `src/pages/__root.tsx`, generated `src/route.gen.ts`
- Modify: `pnpm-lock.yaml` (by `pnpm install`)

**Interfaces:**
- Consumes: nothing.
- Produces: workspace package `@pp/admin` (scripts `dev` on 5174, `build`, `typecheck`, `test`, `start`); prototype tokens and classes (`.ashell`, `.btn`, `.card`, `.chip`, `.list`, `.item`, ...); `src/test/setup.ts` (jest-dom, `VITE_AUTH_ISSUER` stub).

- [ ] **Step 1: Write the failing styles test**

`packages/admin/src/styles/styles.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import indexCss from "./index.css?raw"
import prototypeCss from "./prototype.css?raw"

describe("admin styles", () => {
  it("keeps the shell geometry of the approved prototype", () => {
    for (const rule of [".ashell {", ".atabs {", ".side {", "(min-width: 768px)", "(min-width: 1200px)", "(min-width: 1380px)", "--deep: #0a3d44"]) {
      expect(prototypeCss).toContain(rule)
    }
    expect(prototypeCss).not.toContain("#proto")
  })

  it("loads the fonts, then the ported sheets, then the admin additions", () => {
    const order = ["nunito", "ibm-plex-mono/500", "./prototype.css", "./legacy.css"].map((part) => indexCss.indexOf(part))

    expect(order).not.toContain(-1)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })
})
```

- [ ] **Step 2: Write the package files** (versions are the ones `packages/app` already resolves, so the lockfile reuses them)

`packages/admin/package.json`:

```json
{
  "name": "@pp/admin",
  "type": "module",
  "private": true,
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "start": "vite preview"
  },
  "dependencies": {
    "@fontsource-variable/nunito": "5.3.0",
    "@fontsource/ibm-plex-mono": "5.3.0",
    "@liam-workspace/auth-client": "^0.2.0",
    "@tanstack/react-router": "1.170.16",
    "radix-ui": "^1.6.7",
    "react": "^19.2.8",
    "react-dom": "^19.2.8"
  },
  "devDependencies": {
    "@tanstack/router-plugin": "1.168.18",
    "@testing-library/jest-dom": "^7.0.1",
    "@testing-library/react": "^16.3.2",
    "@testing-library/user-event": "14.6.5",
    "@types/react": "^19.2.18",
    "@types/react-dom": "19.2.3",
    "@vitejs/plugin-react": "^6.1.0",
    "jsdom": "^30.0.1",
    "vite": "^8.2.2"
  }
}
```

`packages/admin/tsconfig.json` (one config; tests are type-checked too):

```json
{
  "extends": "../../tsconfig.json",
  "compilerOptions": {
    "target": "ES2022",
    "useDefineForClassFields": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "moduleDetection": "force",
    "noEmit": true,
    "jsx": "react-jsx",
    "types": ["vite/client", "node"],
    "skipLibCheck": true,
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "erasableSyntaxOnly": true,
    "noFallthroughCasesInSwitch": true,
    "noUncheckedSideEffectImports": true
  },
  "include": ["src", "vite.config.ts", "vitest.config.ts"]
}
```

`packages/admin/vite.config.ts` (no PWA plugin):

```ts
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [
    tanstackRouter({
      target: "react",
      routesDirectory: "./src/pages",
      generatedRouteTree: "./src/route.gen.ts",
      routeFileIgnorePattern: "\\.test\\.tsx?$",
    }),
    react(),
  ],
  server: {
    // The redirect URI http://localhost:5174/auth/callback is registered
    // exactly, so a busy port must fail instead of moving to 5175.
    port: 5174,
    strictPort: true,
    host: "0.0.0.0",
    // The API runs on 3001 here (the learner dev server holds 3000).
    proxy: { "/api": { target: "http://localhost:3001" } },
  },
  preview: { port: 4174, host: "0.0.0.0" },
  build: { chunkSizeWarningLimit: 2000 },
})
```

`packages/admin/vitest.config.ts`:

```ts
import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [react()],
  test: { environment: "jsdom", setupFiles: ["./src/test/setup.ts"] },
})
```

`packages/admin/index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#0a3d44" />
    <meta name="robots" content="noindex" />
    <link rel="icon" href="/icon.svg" type="image/svg+xml" />
    <title>Primary Practice Admin</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

`packages/admin/public/icon.svg`:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#0a3d44"/><text x="32" y="44" text-anchor="middle" font-family="sans-serif" font-size="36" font-weight="800" fill="#fff">P</text></svg>
```

`packages/admin/.env.example` (the client id and callback are fixed by the registration, so only the issuer is configurable):

```bash
VITE_AUTH_ISSUER=https://auth-dev.icovn.me
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm install && pnpm --filter @pp/admin exec vitest run src/styles`
Expected: FAIL, cannot resolve `./index.css?raw` and `./prototype.css?raw`. (`pnpm install` needs the GitHub Packages token: `grep -c npm.pkg.github ~/.npmrc` prints more than 0. It adds the `packages/admin` importer to `pnpm-lock.yaml`.)

- [ ] **Step 4: Port the styles and write the entry files**

Build `prototype.css` from the approved sheets, dropping the prototype's own strip (`#proto`, `#app`: lines 27-32 of `base.css`) and keeping `admin.css` whole:

```bash
cd /Users/liam/projects/typescript-quiz
{ sed -n '1,25p;33,177p' docs/prototype/split/src/base.css; cat docs/prototype/split/src/admin.css; } > packages/admin/src/styles/prototype.css
```

`packages/admin/src/styles/index.css`:

```css
@import "@fontsource-variable/nunito/index.css";
@import "@fontsource/ibm-plex-mono/500.css";
@import "@fontsource/ibm-plex-mono/600.css";
@import "./prototype.css";
@import "./legacy.css";
```

`packages/admin/src/styles/legacy.css` (Task 3 appends the sheet and toast rules; part 2 adds the rest):

```css
:root { --mono: "IBM Plex Mono", ui-monospace, Menlo, monospace; }
body { font-family: "Nunito Variable", Nunito, ui-rounded, system-ui, sans-serif; }
#root { flex: 1; display: flex; flex-direction: column; min-height: 0; }
```

`packages/admin/src/test/setup.ts`:

```ts
import "@testing-library/jest-dom/vitest"
import { vi } from "vitest"

vi.stubEnv("VITE_AUTH_ISSUER", "https://auth.test")
```

`packages/admin/src/main.tsx`:

```tsx
import "./styles/index.css"
import { RouterProvider, createRouter } from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { routeTree } from "./route.gen.js"

const router = createRouter({ routeTree })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

const root = document.getElementById("root")

if (!root) {
  throw new Error("Root element not found")
}

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
```

`packages/admin/src/pages/__root.tsx`:

```tsx
import { Outlet, createRootRoute } from "@tanstack/react-router"

export function RouteNotFound() {
  return (
    <main className="hero">
      <h1 className="title" tabIndex={-1} data-title>That page isn't here</h1>
      <p className="sub">It may have been moved or deleted.</p>
      <a className="btn big block" href="/">Go to overview</a>
    </main>
  )
}

export const Route = createRootRoute({ component: Outlet, notFoundComponent: RouteNotFound })
```

- [ ] **Step 5: Generate the route tree, run the test, gate, commit**

Run: `pnpm --filter @pp/admin exec vite build && pnpm --filter @pp/admin test`
Expected: `src/route.gen.ts` is written; 2 tests PASS. Then format and run the package gate (0 errors).

```bash
git add packages/admin pnpm-lock.yaml
git commit -m "feat(admin): scaffold the admin app package and port the prototype styles"
```

---

### Task 2: Sign-in, API client and the admin access guard

**Files:**
- Create: `packages/admin/src/lib/{storage.ts,auth.ts,api-client.ts,admin-access.ts,admin-access.test.ts,api-client.test.ts}`
- Create: `packages/admin/src/components/Icon.tsx`
- Create: `packages/admin/src/pages/{sign-in.tsx,not-admin.tsx,auth.callback.tsx,admin-pages.test.tsx}`

**Interfaces:**
- Consumes: `@liam-workspace/auth-client` (`createAuthClient`, `createAuthedFetch`, `AuthClient`), Task 1 CSS.
- Produces:
  - `storage.ts`: `tokenStore {get,set,remove,clear}`, `savePostSignInRedirect(path)`, `readAndClearPostSignInRedirect(): string | null` (same-origin relative paths only).
  - `auth.ts`: `SIGN_IN_PATH`, `CALLBACK_PATH = "/auth/callback"`, `NOT_ADMIN_PATH`, `getAuthClient()`, `resetAuthClientForTests()`, `hasSession()`, `startSignIn()`, `completeSignIn(code)`, `signOut()`, `clearSessionAndRedirectToSignIn()`, `currentUser(): { name: string; email: string | null } | null`.
  - `api-client.ts`: `ApiError` (`.problem: { type; title; status; detail? }`), `apiFetch<T>(path, init?)` (path without `/api`), `authedFetch(): typeof fetch`, `resetApiClientForTests()`.
  - `admin-access.ts`: `checkAdminAccess(): Promise<"admin" | "signed-out" | "not-admin">`, `requireAdminAccess(returnTo: string): Promise<void>` (throws a router redirect; one success is remembered), `resetAdminAccess()`.
  - `Icon({ name, size? })`, `IconName`. Routes `/sign-in`, `/auth/callback`, `/not-admin`; exports `SignInScreen`, `NotAdminScreen`, `loadCallback`.

- [ ] **Step 1: Write the failing tests**

`packages/admin/src/lib/admin-access.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { requireAdminAccess, resetAdminAccess } from "./admin-access.js"
import { resetApiClientForTests } from "./api-client.js"
import { resetAuthClientForTests } from "./auth.js"
import { readAndClearPostSignInRedirect, tokenStore } from "./storage.js"

function answer(status: number) {
  const fetch = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve(new Response(null, { status })),
  )

  vi.stubGlobal("fetch", fetch)

  return fetch
}

describe("requireAdminAccess", () => {
  beforeEach(() => {
    tokenStore.set("access_token", "access")
    tokenStore.set("id_token", "id")
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    tokenStore.clear()
    resetAdminAccess()
    resetAuthClientForTests()
    resetApiClientForTests()
    readAndClearPostSignInRedirect()
  })

  it("lets an admin through and asks the server only once", async () => {
    const fetch = answer(200)

    await requireAdminAccess("/quizzes")
    await requireAdminAccess("/learners")

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(String(fetch.mock.calls[0]?.[0])).toContain("/api/admin/me")
  })

  it("sends a visitor with no session to sign-in without any request", async () => {
    const fetch = answer(200)

    tokenStore.clear()
    await expect(requireAdminAccess("/quizzes?status=draft")).rejects.toMatchObject({
      options: { href: "/sign-in", replace: true },
    })

    expect(fetch).not.toHaveBeenCalled()
    expect(readAndClearPostSignInRedirect()).toBe("/quizzes?status=draft")
  })

  it("on 401 forgets the session and goes to sign-in", async () => {
    answer(401)
    await expect(requireAdminAccess("/results")).rejects.toMatchObject({
      options: { href: "/sign-in" },
    })

    expect(tokenStore.get("access_token")).toBeNull()
    expect(readAndClearPostSignInRedirect()).toBe("/results")
  })

  it("on 403 goes to the not-admin screen and keeps the session", async () => {
    answer(403)
    await expect(requireAdminAccess("/quizzes")).rejects.toMatchObject({
      options: { to: "/not-admin", replace: true },
    })

    expect(tokenStore.get("access_token")).toBe("access")
  })

  it("does not cache a failure", async () => {
    const fetch = answer(500)

    await expect(requireAdminAccess("/")).rejects.toThrow(/status 500/u)
    await expect(requireAdminAccess("/")).rejects.toThrow(/status 500/u)

    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
```

`packages/admin/src/lib/api-client.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError, apiFetch } from "./api-client.js"
import { readAndClearPostSignInRedirect } from "./storage.js"

function stubFetch(status: number, body: unknown) {
  const fetch = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve(Response.json(body, { status })),
  )

  vi.stubGlobal("fetch", fetch)

  return fetch
}

describe("apiFetch", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    readAndClearPostSignInRedirect()
  })

  it("prefixes /api, parses the body and throws problems as ApiError", async () => {
    const fetch = stubFetch(200, { ok: true })

    await expect(apiFetch("/admin/overview")).resolves.toEqual({ ok: true })
    expect(fetch.mock.calls[0]?.[0]).toBe("/api/admin/overview")

    stubFetch(409, { type: "draft_changed", title: "Changed", status: 409 })
    await expect(apiFetch("/x")).rejects.toMatchObject({
      problem: { status: 409 },
    })
    await expect(apiFetch("/x")).rejects.toBeInstanceOf(ApiError)
  })

  it("on 401 goes to sign-in and remembers the page", async () => {
    const assign = vi.fn()

    vi.stubGlobal("location", { origin: "http://localhost:5174", pathname: "/quizzes", search: "?status=draft", assign })
    stubFetch(401, { type: "unauthorized", title: "No", status: 401 })

    await expect(apiFetch("/admin/tests")).rejects.toBeInstanceOf(ApiError)

    expect(assign).toHaveBeenCalledWith("/sign-in")
    expect(readAndClearPostSignInRedirect()).toBe("/quizzes?status=draft")
  })
})
```

`packages/admin/src/pages/admin-pages.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { readAndClearPostSignInRedirect, savePostSignInRedirect } from "../lib/storage.js"
import { loadCallback } from "./auth.callback.js"
import { NotAdminScreen } from "./not-admin.js"
import { SignInScreen } from "./sign-in.js"

describe("SignInScreen", () => {
  it("offers one button, busies it while starting, and announces a failure", async () => {
    const onSignIn = vi.fn()
    const view = render(<SignInScreen onSignIn={onSignIn} starting={false} />)

    expect(screen.getByRole("heading", { name: "Primary Practice Admin" })).toBeInTheDocument()
    expect(screen.getByText(/needs the quiz admin role/u)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }))
    expect(onSignIn).toHaveBeenCalledTimes(1)

    view.rerender(<SignInScreen onSignIn={onSignIn} starting />)
    expect(screen.getByRole("button")).toBeDisabled()
    expect(screen.getByRole("button")).toHaveAttribute("aria-busy", "true")

    view.rerender(<SignInScreen onSignIn={onSignIn} starting={false} failed />)
    expect(screen.getByRole("alert")).toHaveTextContent(/could not reach/iu)
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled()
  })
})

describe("NotAdminScreen", () => {
  it("says the account is not a quiz admin and offers another account", async () => {
    const onUseOther = vi.fn()

    render(<NotAdminScreen onUseOther={onUseOther} />)

    expect(screen.getByRole("heading", { name: "This account is not a quiz admin" })).toBeInTheDocument()
    expect(screen.getByText(/up to 8 hours/u)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Use a different account" }))
    expect(onUseOther).toHaveBeenCalledTimes(1)
  })
})

describe("loadCallback", () => {
  it("fails without a code, exchanges a code, and returns where the admin came from", async () => {
    const completeSignIn = vi.fn(() => Promise.resolve())

    await expect(loadCallback(undefined)).rejects.toThrow(/no authorization code/u)
    await expect(
      loadCallback("abc", { completeSignIn, readAndClearPostSignInRedirect: () => "/results?testId=t1" }),
    ).resolves.toBe("/results?testId=t1")
    expect(completeSignIn).toHaveBeenCalledWith("abc")
    await expect(
      loadCallback("abc", { completeSignIn, readAndClearPostSignInRedirect: () => null }),
    ).resolves.toBe("/")
  })

  it("never follows a remembered address that leaves this site", () => {
    savePostSignInRedirect("//evil.example/steal")

    expect(readAndClearPostSignInRedirect()).toBeNull()
  })
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @pp/admin exec vitest run src/lib src/pages`
Expected: FAIL, unresolved imports (`./admin-access.js`, `./storage.js`, `./sign-in.js`, ...).

- [ ] **Step 3: Implement the lib**

`packages/admin/src/lib/storage.ts`:

```ts
// localStorage, not sessionStorage: a discarded background tab must not sign
// an admin out mid-task. Tokens are short-lived and re-verified server side.
const PREFIX = "pp.admin.auth."
const KNOWN_KEYS = ["pkce_verifier", "refresh_token", "access_token", "id_token"]
const REDIRECT_KEY = "pp.admin.post-sign-in-redirect"

export const tokenStore = {
  get(key: string): string | null {
    try {
      return globalThis.localStorage.getItem(`${PREFIX}${key}`)
    } catch {
      // Storage unavailable (private mode): treat as "not saved".
      return null
    }
  },
  set(key: string, value: string): void {
    try {
      globalThis.localStorage.setItem(`${PREFIX}${key}`, value)
    } catch {
      // The session then does not survive a reload.
    }
  },
  remove(key: string): void {
    try {
      globalThis.localStorage.removeItem(`${PREFIX}${key}`)
    } catch {
      // See get().
    }
  },
  clear(): void {
    for (const key of KNOWN_KEYS) {
      this.remove(key)
    }
  },
}

export function savePostSignInRedirect(path: string): void {
  try {
    globalThis.sessionStorage.setItem(REDIRECT_KEY, path)
  } catch {
    // The admin then lands on the overview instead of where they were.
  }
}

// Only a same-origin relative path is returned: `//host/x` is refused.
export function readAndClearPostSignInRedirect(): string | null {
  try {
    const value = globalThis.sessionStorage.getItem(REDIRECT_KEY)

    if (value === null) {
      return null
    }

    globalThis.sessionStorage.removeItem(REDIRECT_KEY)

    return value.startsWith("/") && !value.startsWith("//") ? value : null
  } catch {
    return null
  }
}
```

`packages/admin/src/lib/auth.ts`:

```ts
import { createAuthClient, type AuthClient, type AuthClientConfig } from "@liam-workspace/auth-client"
import { savePostSignInRedirect, tokenStore } from "./storage.js"

export const SIGN_IN_PATH = "/sign-in"
export const CALLBACK_PATH = "/auth/callback"
export const NOT_ADMIN_PATH = "/not-admin"
const ADMIN_CLIENT_ID = "quiz-admin-web"
const SCOPES = ["openid", "email", "profile", "roles", "offline_access"]
const AUTHORIZE_URL_TIMEOUT_MS = 10_000

function readAuthConfig(): AuthClientConfig {
  // A LITERAL import.meta.env.KEY: Vite replaces only that form, and the
  // Docker entrypoint rewrites the __VITE_AUTH_ISSUER__ placeholder it leaves.
  const issuer = import.meta.env.VITE_AUTH_ISSUER as string | undefined

  if (!issuer) {
    throw new Error("Auth is not configured: VITE_AUTH_ISSUER must be set (see packages/admin/.env.example).")
  }

  return {
    issuer,
    clientId: ADMIN_CLIENT_ID,
    // From where the app runs, so localhost and production each match their
    // registered redirect URI exactly.
    redirectUri: `${globalThis.location.origin}${CALLBACK_PATH}`,
    scopes: SCOPES,
    storage: tokenStore,
    fetchFn: (input, init) => globalThis.fetch(input, init),
  }
}

let client: AuthClient | undefined = undefined

export function getAuthClient(): AuthClient {
  if (!client) {
    client = createAuthClient(readAuthConfig())
    client.onTokenChange((tokens) => {
      if (tokens) {
        tokenStore.set("access_token", tokens.accessToken)
        tokenStore.set("id_token", tokens.idToken)
      } else {
        tokenStore.remove("access_token")
        tokenStore.remove("id_token")
      }
    })

    const accessToken = tokenStore.get("access_token")
    const idToken = tokenStore.get("id_token")

    if (accessToken && idToken) {
      client.setTokens({ accessToken, idToken, refreshToken: tokenStore.get("refresh_token") ?? undefined })
    }
  }

  return client
}

export function resetAuthClientForTests(): void {
  client = undefined
}

export function hasSession(): boolean {
  return tokenStore.get("access_token") !== null
}

export function currentUser(): { name: string; email: string | null } | null {
  if (!hasSession()) {
    return null
  }

  const user = getAuthClient().getUser()

  return { name: user?.name ?? user?.email ?? "Admin", email: user?.email ?? null }
}

// A request that hangs never rejects, so bound the discovery fetch: "failed,
// try again" is a state the sign-in screen can show.
export async function startSignIn(): Promise<void> {
  const url = await Promise.race([
    getAuthClient().getAuthorizationUrl(),
    new Promise<never>((_, reject) => {
      globalThis.setTimeout(() => {
        reject(new Error("Could not reach the sign-in service in time."))
      }, AUTHORIZE_URL_TIMEOUT_MS)
    }),
  ])

  globalThis.location.assign(url)
}

export async function completeSignIn(code: string): Promise<void> {
  const callback = new URL(`${globalThis.location.origin}${CALLBACK_PATH}`)

  callback.searchParams.set("code", code)
  await getAuthClient().handleCallback(callback.toString())
}

export function signOut(): void {
  client?.signOut()
  // Whatever the library kept, nothing outlives a sign-out.
  tokenStore.clear()
}

export function clearSessionAndRedirectToSignIn(): void {
  signOut()
  savePostSignInRedirect(`${globalThis.location.pathname}${globalThis.location.search}`)
  globalThis.location.assign(SIGN_IN_PATH)
}
```

`packages/admin/src/lib/api-client.ts`:

```ts
import { createAuthedFetch } from "@liam-workspace/auth-client"
import { clearSessionAndRedirectToSignIn, getAuthClient, hasSession } from "./auth.js"

export class ApiError extends Error {
  public readonly problem: { type: string; title: string; status: number; detail?: string }

  public constructor(problem: ApiError["problem"]) {
    super(problem.type)
    this.problem = problem
  }
}

let authed: typeof fetch | undefined = undefined

// Memoised so the library's single-flight token refresh is shared.
export function authedFetch(): typeof fetch {
  authed ??= createAuthedFetch(getAuthClient(), (input, init) => globalThis.fetch(input, init))

  return authed
}

export function resetApiClientForTests(): void {
  authed = undefined
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)

  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json")
  }

  const request = { ...init, headers }
  const response = await (hasSession() ? authedFetch()(`/api${path}`, request) : fetch(`/api${path}`, request))

  if (response.status === 401) {
    // The refresh already failed, or there was no session: start over.
    clearSessionAndRedirectToSignIn()
  }

  if (response.status === 204) {
    return undefined as T
  }

  const body: unknown = await response.json()

  if (!response.ok) {
    throw new ApiError(body as ApiError["problem"])
  }

  return body as T
}
```

`packages/admin/src/lib/admin-access.ts`:

```ts
import { redirect } from "@tanstack/react-router"
import { authedFetch } from "./api-client.js"
import { NOT_ADMIN_PATH, SIGN_IN_PATH, hasSession, signOut } from "./auth.js"
import { savePostSignInRedirect } from "./storage.js"

export type AdminAccess = "admin" | "signed-out" | "not-admin"

// Only the status is used; the contract does not promise a body.
export async function checkAdminAccess(): Promise<AdminAccess> {
  if (!hasSession()) {
    return "signed-out"
  }

  const { status } = await authedFetch()("/api/admin/me", { cache: "no-store" })

  if (status === 200) {
    return "admin"
  }

  if (status === 401 || status === 403) {
    return status === 401 ? "signed-out" : "not-admin"
  }

  throw new Error(`Unexpected /api/admin/me status ${String(status)}`)
}

async function verify(returnTo: string): Promise<void> {
  const access = await checkAdminAccess()

  if (access === "admin") {
    return
  }

  if (access === "not-admin") {
    redirect({ to: NOT_ADMIN_PATH, replace: true, throw: true })
  }

  // A stale or revoked token: forget it and remember where to come back to.
  signOut()
  savePostSignInRedirect(returnTo)
  redirect({ href: SIGN_IN_PATH, replace: true, throw: true })
}

let verified: Promise<void> | undefined = undefined

export function resetAdminAccess(): void {
  verified = undefined
}

// Runs in the shell's beforeLoad on every navigation. One success is kept for
// the page session, so moving between screens costs no request; a failure
// (redirect or error) is forgotten and asked again next time.
export function requireAdminAccess(returnTo: string): Promise<void> {
  verified ??= verify(returnTo).catch((error: unknown) => {
    verified = undefined

    throw error
  })

  return verified
}
```

- [ ] **Step 4: Implement the icon and the three routes**

`packages/admin/src/components/Icon.tsx` (paths are the prototype's `PATHS`; they are constants in this file, never user input):

```tsx
import type { JSX } from "react"

const PATHS = {
  home: '<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V13h6v9"/>',
  book: '<path d="M3 5h6a3 3 0 0 1 3 3v12a2.5 2.5 0 0 0-2.5-2.5H3zM21 5h-6a3 3 0 0 0-3 3v12a2.5 2.5 0 0 1 2.5-2.5H21z"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M18 15a7 7 0 0 1 4 6"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01"/>',
  dots: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  chev: '<path d="m9 18 6-6-6-6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  alert: '<path d="M12 9v4M12 17h.01M10.3 4 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  wifioff: '<path d="M12 20h.01M8.5 16.4a5 5 0 0 1 7 0M2 8.8a15 15 0 0 1 4.2-2.6M22 8.8a15 15 0 0 0-10-3.8M5 13a10 10 0 0 1 5.2-2.7M19 13a10 10 0 0 0-1.6-1.3M3 3l18 18"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size }: { readonly name: IconName; readonly size?: "sm" | "lg" }): JSX.Element {
  return <svg className={size ? `i ${size}` : "i"} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: PATHS[name] }} />
}
```

`packages/admin/src/pages/sign-in.tsx`:

```tsx
import { createFileRoute, redirect } from "@tanstack/react-router"
import { useState } from "react"
import { Icon } from "../components/Icon.js"
import { hasSession, startSignIn } from "../lib/auth.js"

export interface SignInScreenProps {
  readonly onSignIn: () => void
  readonly starting: boolean
  readonly failed?: boolean
}

export function SignInScreen({ onSignIn, starting, failed }: SignInScreenProps) {
  return (
    <main className="hero">
      <div className="logo deep" aria-hidden="true">P</div>
      <h1 className="title" tabIndex={-1} data-title>Primary Practice Admin</h1>
      <p className="sub">Manage quizzes, media, learners and results.</p>
      {failed ? (
        <p role="alert" className="notice bad">
          <Icon name="alert" />
          <span>We could not reach the sign-in service. Check your connection and try again.</span>
        </p>
      ) : null}
      <button type="button" className="btn big block" disabled={starting} aria-busy={starting} onClick={onSignIn}>
        {starting ? "Opening sign-in…" : "Sign in"}
      </button>
      <p className="reason">You will be taken to auth.icovn.me to sign in. Your account needs the quiz admin role.</p>
    </main>
  )
}

export const Route = createFileRoute("/sign-in")({
  beforeLoad: () => {
    if (hasSession()) {
      redirect({ to: "/", replace: true, throw: true })
    }
  },
  component: function SignInRoute() {
    const [starting, setStarting] = useState(false)
    const [failed, setFailed] = useState(false)

    return (
      <SignInScreen
        starting={starting}
        failed={failed}
        onSignIn={() => {
          setStarting(true)
          setFailed(false)
          startSignIn().catch(() => {
            setStarting(false)
            setFailed(true)
          })
        }}
      />
    )
  },
})
```

`packages/admin/src/pages/not-admin.tsx`:

```tsx
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { Icon } from "../components/Icon.js"
import { resetAdminAccess } from "../lib/admin-access.js"
import { SIGN_IN_PATH, signOut } from "../lib/auth.js"

export function NotAdminScreen({ onUseOther }: { readonly onUseOther: () => void }) {
  return (
    <main className="hero">
      <div className="logo clay" aria-hidden="true"><Icon name="lock" size="lg" /></div>
      <h1 className="title" tabIndex={-1} data-title>This account is not a quiz admin</h1>
      <p className="sub">
        Sign in with an admin account, or ask for the admin role in the sign-in console. A new role can take up to 8 hours to apply, or sign in again.
      </p>
      <button type="button" className="btn big block" onClick={onUseOther}>Use a different account</button>
    </main>
  )
}

export const Route = createFileRoute("/not-admin")({
  component: function NotAdminRoute() {
    const router = useRouter()

    return (
      <NotAdminScreen
        onUseOther={() => {
          signOut()
          resetAdminAccess()
          void router.navigate({ href: SIGN_IN_PATH, replace: true })
        }}
      />
    )
  },
})
```

`packages/admin/src/pages/auth.callback.tsx`:

```tsx
import { createFileRoute, redirect } from "@tanstack/react-router"
import { SIGN_IN_PATH, completeSignIn as completeSignInImpl } from "../lib/auth.js"
import { readAndClearPostSignInRedirect as readImpl } from "../lib/storage.js"

export interface LoadCallbackDeps {
  readonly completeSignIn: (code: string) => Promise<void>
  readonly readAndClearPostSignInRedirect: () => string | null
}

const defaults: LoadCallbackDeps = { completeSignIn: completeSignInImpl, readAndClearPostSignInRedirect: readImpl }

// Exchanges the code and returns where to go. The admin check runs when that
// page loads, so a non-admin ends up on /not-admin from there.
export async function loadCallback(code: string | undefined, deps: LoadCallbackDeps = defaults): Promise<string> {
  if (!code) {
    throw new Error("The sign-in callback was reached with no authorization code.")
  }

  await deps.completeSignIn(code)

  return deps.readAndClearPostSignInRedirect() ?? "/"
}

function Working() {
  return (
    <main className="hero">
      <p role="status" className="sub">Signing you in…</p>
    </main>
  )
}

function CallbackError() {
  return (
    <main className="hero">
      <h1 className="title" tabIndex={-1} data-title>We could not finish signing you in</h1>
      <p role="alert" className="sub">The sign-in link may have expired. Try again from the start.</p>
      <a className="btn big block" href={SIGN_IN_PATH}>Back to sign in</a>
    </main>
  )
}

export const Route = createFileRoute("/auth/callback")({
  validateSearch: (search: Record<string, unknown>) => ({ code: typeof search.code === "string" ? search.code : undefined }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    redirect({ href: await loadCallback(deps.code), replace: true, throw: true })
  },
  pendingComponent: Working,
  errorComponent: CallbackError,
  component: Working,
})
```

- [ ] **Step 5: Regenerate routes, run tests, gate, commit**

Run: `pnpm --filter @pp/admin exec vite build && pnpm --filter @pp/admin test`
Expected: PASS (admin-access 5, api-client 2, pages 4, styles 2). If the 401 case fails because the auth library tries a token refresh with no refresh token, make `answer()` return 404 for any URL other than `/api/admin/me`. Format and run the package gate (0 errors).

```bash
git add packages/admin
git commit -m "feat(admin): sign in as quiz-admin-web and guard the app with /api/admin/me"
```

---

### Task 3: App shell: nav, account and More sheets, offline banner, toasts

**Files:**
- Create: `packages/admin/src/lib/{nav.ts,network.ts,toast.ts,use-page-title-focus.ts}`
- Create: `packages/admin/src/components/{Sheet.tsx,AdminShell.tsx,OfflineBanner.tsx,ToastHost.tsx,shell.test.tsx}`
- Create: `packages/admin/src/test/renderWithRouter.tsx`
- Create: `packages/admin/src/pages/{_shell.tsx,_shell.index.tsx}`
- Modify: `packages/admin/src/styles/legacy.css` (append)

**Interfaces:**
- Consumes: Task 2 `Icon`, `currentUser`, `signOut`, `SIGN_IN_PATH`, `requireAdminAccess`, `resetAdminAccess`.
- Produces:
  - `nav.ts`: `NavItem { to: <registered route>; label; icon: IconName; exact?: true; phone: boolean }`, `NAV_ITEMS` (each screen task adds its item, order Overview, Quizzes, Learners, Results, Math), `topBarFor(pathname): { title: string; back: string | null }`.
  - `useOnline(): boolean`; `showToast(message, icon?)`, `toastStore`, `ToastSnapshot`; `usePageTitleFocus(pathname)` (focuses the first `[data-title]` after navigation, not on first load).
  - `Sheet({ open, onOpenChange, title, wide?, children })` (Radix dialog: phone bottom sheet, dialog from 700px), `OfflineBanner({ online })`, `ToastHost({ toast })`, `AdminShell({ items, userName, title, onBack, onOpenAccount, onOpenMore, moreActive, children })`.
  - `renderWithRouter(children, initialEntry?)` test helper. Layout route `/_shell`: every later screen is a file `_shell.<path>.tsx` whose route id starts `/_shell/`.

- [ ] **Step 1: Write the failing tests**

`packages/admin/src/test/renderWithRouter.tsx`:

```tsx
import { RouterContextProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router"
import { render } from "@testing-library/react"
import type { ReactNode } from "react"

// Every path the finished admin app has, so `Link` can build hrefs in tests.
const PATHS = ["/", "/quizzes", "/quizzes/$testId", "/learners", "/learners/$learnerId", "/results", "/results/summary", "/results/attempts/$attemptId", "/candidates", "/sign-in", "/not-admin"]

export function renderWithRouter(children: ReactNode, initialEntry = "/") {
  const root = createRootRoute()
  const router = createRouter({
    routeTree: root.addChildren(PATHS.map((path) => createRoute({ getParentRoute: () => root, path }))),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  })

  return { router, ...render(<RouterContextProvider router={router}>{children}</RouterContextProvider>) }
}
```

`packages/admin/src/components/shell.test.tsx`:

```tsx
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"
import { NAV_ITEMS, topBarFor } from "../lib/nav.js"
import { usePageTitleFocus } from "../lib/use-page-title-focus.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { AdminShell, type AdminShellProps } from "./AdminShell.js"
import { OfflineBanner } from "./OfflineBanner.js"
import { Sheet } from "./Sheet.js"
import { ToastHost } from "./ToastHost.js"

const shell = (over: Partial<AdminShellProps> = {}): AdminShellProps => ({
  items: NAV_ITEMS, userName: "Sam Tran", title: "Overview", onBack: null,
  onOpenAccount: vi.fn(), onOpenMore: vi.fn(), moreActive: false, children: <p>Body</p>, ...over,
})

describe("topBarFor", () => {
  it.each([
    ["/", "Overview", null],
    ["/quizzes/abc", "Quizzes", "/quizzes"],
    ["/results/attempts/a1", "Results", "/results"],
    ["/candidates", "Math", null],
    ["/unknown", "Admin", null],
  ])("%s has title %s and back %s", (path, title, back) => {
    expect(topBarFor(path)).toEqual({ title, back })
  })
})

describe("AdminShell", () => {
  it("renders the side rail and the phone tabs, marking the current page", () => {
    renderWithRouter(<AdminShell {...shell()} />, "/")

    expect(screen.getAllByRole("navigation", { name: "Admin" })).toHaveLength(2)
    for (const link of screen.getAllByRole("link", { name: "Overview" })) {
      expect(link).toHaveAttribute("aria-current", "page")
    }
    expect(screen.getByText("Body")).toBeInTheDocument()
  })

  it("offers Back only for a child page, and opens the account and More sheets", async () => {
    const onBack = vi.fn()
    const onOpenAccount = vi.fn()
    const onOpenMore = vi.fn()
    const view = renderWithRouter(<AdminShell {...shell()} />)

    expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument()
    view.unmount()
    renderWithRouter(<AdminShell {...shell({ onBack, onOpenAccount, onOpenMore })} />)
    await userEvent.click(screen.getByRole("button", { name: "Back" }))
    await userEvent.click(screen.getByRole("button", { name: "More" }))
    await userEvent.click(screen.getAllByRole("button", { name: /Account|Sam/u })[0])

    expect([onBack, onOpenMore, onOpenAccount].map((f) => f.mock.calls.length)).toEqual([1, 1, 1])
  })
})

function SheetHarness() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button type="button" onClick={() => { setOpen(true) }}>Account</button>
      <Sheet open={open} onOpenChange={setOpen} title="Account"><p>Sam Tran</p></Sheet>
    </>
  )
}

describe("Sheet", () => {
  it("is a named modal dialog and returns focus to its opener on Escape", async () => {
    const user = userEvent.setup()

    render(<SheetHarness />)
    const opener = screen.getByRole("button", { name: "Account" })

    await user.click(opener)
    expect(await screen.findByRole("dialog", { name: "Account" })).toBeInTheDocument()
    await user.keyboard("{Escape}")

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    await waitFor(() => { expect(opener).toHaveFocus() })
  })
})

describe("live regions and focus", () => {
  it("keeps the offline and toast regions mounted and fills them when needed", () => {
    const offline = render(<OfflineBanner online />)

    expect(screen.getByRole("status")).toBeEmptyDOMElement()
    offline.rerender(<OfflineBanner online={false} />)
    expect(screen.getByRole("status")).toHaveTextContent("You're offline. Changes cannot be saved until you reconnect.")
    offline.unmount()

    const toast = render(<ToastHost toast={null} />)

    expect(screen.getByRole("status")).toBeEmptyDOMElement()
    toast.rerender(<ToastHost toast={{ id: 1, message: "Saved.", icon: "check" }} />)
    expect(screen.getByRole("status")).toHaveTextContent("Saved.")
  })

  it("leaves focus alone on first load, then moves it to the new page title", () => {
    function Page({ path }: { readonly path: string }) {
      usePageTitleFocus(path)

      return <h1 tabIndex={-1} data-title>{path}</h1>
    }
    const view = render(<Page path="/a" />)

    expect(document.body).toHaveFocus()
    view.rerender(<Page path="/b" />)
    expect(document.querySelector("[data-title]")).toHaveFocus()
  })
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @pp/admin exec vitest run src/components/shell.test.tsx`
Expected: FAIL, unresolved imports (`../lib/nav.js`, `./AdminShell.js`, ...).

- [ ] **Step 3: Implement the lib helpers**

`packages/admin/src/lib/nav.ts`:

```ts
import type { LinkProps } from "@tanstack/react-router"
import type { IconName } from "../components/Icon.js"

export interface NavItem {
  readonly to: NonNullable<LinkProps["to"]>
  readonly label: string
  readonly icon: IconName
  readonly exact?: true
  // On the phone tab bar; the rest live in the More sheet.
  readonly phone: boolean
}

// Typing `to` against the route tree means an item cannot be added before its
// route exists, so each screen task inserts its own item here.
export const NAV_ITEMS = [
  { to: "/", label: "Overview", icon: "home", exact: true, phone: true },
] as const satisfies readonly NavItem[]

const TITLES = new Map([["", "Overview"], ["quizzes", "Quizzes"], ["learners", "Learners"], ["results", "Results"], ["candidates", "Math"]])

export function topBarFor(pathname: string): { title: string; back: string | null } {
  const [first = "", ...rest] = pathname.split("/").filter(Boolean)

  return { title: TITLES.get(first) ?? "Admin", back: TITLES.has(first) && rest.length > 0 ? `/${first}` : null }
}
```

`packages/admin/src/lib/network.ts`:

```ts
import { useSyncExternalStore } from "react"

function subscribe(listener: () => void): () => void {
  globalThis.addEventListener("online", listener)
  globalThis.addEventListener("offline", listener)

  return () => {
    globalThis.removeEventListener("online", listener)
    globalThis.removeEventListener("offline", listener)
  }
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, () => globalThis.navigator.onLine, () => true)
}
```

`packages/admin/src/lib/toast.ts`:

```ts
export type ToastIcon = "check" | "alert" | "wifioff" | "refresh"
export interface ToastSnapshot {
  readonly id: number
  readonly message: string
  readonly icon: ToastIcon
}

let current: ToastSnapshot | null = null
let nextId = 1
let timer: ReturnType<typeof setTimeout> | undefined = undefined
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of [...listeners]) {
    listener()
  }
}

export const toastStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener)

    return () => {
      listeners.delete(listener)
    }
  },
  getSnapshot: (): ToastSnapshot | null => current,
}

export function showToast(message: string, icon: ToastIcon = "check"): void {
  clearTimeout(timer)
  current = { id: nextId, message, icon }
  nextId += 1
  emit()
  timer = setTimeout(() => {
    current = null
    emit()
  }, 3800)
}
```

`packages/admin/src/lib/use-page-title-focus.ts`:

```ts
import { useEffect, useRef } from "react"

export function usePageTitleFocus(pathname: string): void {
  const first = useRef(true)

  useEffect(() => {
    if (first.current) {
      first.current = false

      return
    }

    document.querySelector<HTMLElement>("[data-title]")?.focus({ preventScroll: true })
  }, [pathname])
}
```

- [ ] **Step 4: Implement the components**

`packages/admin/src/components/Sheet.tsx` (Radix gives the focus scope, Escape, hiding the page behind from assistive tech, and focus return to the opener):

```tsx
import { Dialog } from "radix-ui"
import type { JSX, ReactNode } from "react"
import { Icon } from "./Icon.js"

export interface SheetProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly title: string
  readonly wide?: boolean
  readonly children: ReactNode
}

export function Sheet({ open, onOpenChange, title, wide, children }: SheetProps): JSX.Element {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-overlay" />
        <Dialog.Content className={wide ? "panel sheet wide" : "panel sheet"} aria-describedby={undefined}>
          <div className="panel-head">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="iconbtn" aria-label="Close"><Icon name="x" /></Dialog.Close>
          </div>
          <div className="panel-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
```

`packages/admin/src/components/OfflineBanner.tsx` and `ToastHost.tsx` (the live regions are always mounted and start empty: a region that appears together with its text is not reliably announced):

```tsx
import type { JSX } from "react"
import { Icon } from "./Icon.js"

export function OfflineBanner({ online }: { readonly online: boolean }): JSX.Element {
  return (
    <div role="status" aria-live="polite">
      {online ? null : (
        <div className="banner">
          <Icon name="wifioff" />
          <span>You're offline. Changes cannot be saved until you reconnect.</span>
        </div>
      )}
    </div>
  )
}
```

```tsx
import type { JSX } from "react"
import type { ToastSnapshot } from "../lib/toast.js"
import { Icon } from "./Icon.js"

export function ToastHost({ toast }: { readonly toast: ToastSnapshot | null }): JSX.Element {
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {toast ? (
        <div key={toast.id} className="toast">
          <Icon name={toast.icon} />
          <span>{toast.message}</span>
        </div>
      ) : null}
    </div>
  )
}
```

`packages/admin/src/components/AdminShell.tsx` (prototype `App.shell`: side rail from 768px, full sidebar from 1200px, phone tabs below):

```tsx
import { Link } from "@tanstack/react-router"
import type { JSX, ReactNode } from "react"
import type { NavItem } from "../lib/nav.js"
import { Icon } from "./Icon.js"

export interface AdminShellProps {
  readonly items: readonly NavItem[]
  readonly userName: string
  readonly title: string
  readonly onBack: (() => void) | null
  readonly onOpenAccount: () => void
  readonly onOpenMore: () => void
  readonly moreActive: boolean
  readonly children: ReactNode
}

function NavLink({ item }: { readonly item: NavItem }): JSX.Element {
  return (
    <Link to={item.to} activeOptions={{ exact: item.exact === true }}>
      <Icon name={item.icon} />
      {item.label}
    </Link>
  )
}

export function AdminShell({ items, userName, title, onBack, onOpenAccount, onOpenMore, moreActive, children }: AdminShellProps): JSX.Element {
  return (
    <div className="ashell">
      <nav className="side" aria-label="Admin">
        <div className="mark">
          <b>P</b>
          <span>Primary Practice<br /><small>Admin</small></span>
        </div>
        {items.map((item) => <NavLink key={item.to} item={item} />)}
        <button type="button" onClick={onOpenAccount}><Icon name="user" />{userName}</button>
      </nav>
      <header className="abar">
        {onBack ? <button type="button" className="iconbtn" aria-label="Back" onClick={onBack}><Icon name="back" /></button> : null}
        <span className="where">{title}</span>
        <button type="button" className="iconbtn" aria-label="Account" onClick={onOpenAccount}><Icon name="user" /></button>
      </header>
      <main className="scroll" data-scroll="main">{children}</main>
      <nav className="atabs" aria-label="Admin">
        {items.filter((item) => item.phone).map((item) => <NavLink key={item.to} item={item} />)}
        <button type="button" aria-current={moreActive ? "page" : undefined} onClick={onOpenMore}><Icon name="dots" />More</button>
      </nav>
    </div>
  )
}
```

Append to `packages/admin/src/styles/legacy.css`:

```css
/* The prototype's #layer / .panel as Radix overlay and content. */
.sheet-overlay { position: fixed; inset: 0; z-index: 60; background: rgb(12 20 28 / 0.5); }
.panel.sheet { position: fixed; z-index: 61; left: 0; right: 0; bottom: 0; }
@media (min-width: 700px) {
  .panel.sheet { inset: 0; margin: auto; height: fit-content; max-width: 540px; max-height: calc(100% - 48px); border-radius: 22px; }
  .panel.sheet.wide { max-width: 760px; }
}
.toast-host { position: fixed; z-index: 90; left: 16px; right: 16px; bottom: calc(84px + env(safe-area-inset-bottom, 0px)); display: flex; flex-direction: column; align-items: center; pointer-events: none; }
```

- [ ] **Step 5: Implement the shell route and the overview stand-in**

`packages/admin/src/pages/_shell.tsx`:

```tsx
import { Link, Outlet, createFileRoute, useRouter, useRouterState } from "@tanstack/react-router"
import { useState, useSyncExternalStore } from "react"
import { AdminShell } from "../components/AdminShell.js"
import { Icon } from "../components/Icon.js"
import { OfflineBanner } from "../components/OfflineBanner.js"
import { Sheet } from "../components/Sheet.js"
import { ToastHost } from "../components/ToastHost.js"
import { requireAdminAccess, resetAdminAccess } from "../lib/admin-access.js"
import { SIGN_IN_PATH, currentUser, signOut } from "../lib/auth.js"
import { NAV_ITEMS, topBarFor } from "../lib/nav.js"
import { useOnline } from "../lib/network.js"
import { toastStore } from "../lib/toast.js"
import { usePageTitleFocus } from "../lib/use-page-title-focus.js"

function ShellRoute() {
  const router = useRouter()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const toast = useSyncExternalStore(toastStore.subscribe, toastStore.getSnapshot)
  const [sheet, setSheet] = useState<"account" | "more" | null>(null)
  const { title, back } = topBarFor(pathname)
  const user = currentUser()
  const more = NAV_ITEMS.filter((item) => !item.phone)

  usePageTitleFocus(pathname)

  return (
    <>
      <OfflineBanner online={useOnline()} />
      <AdminShell
        items={NAV_ITEMS}
        userName={user?.name ?? "Admin"}
        title={title}
        onBack={back ? () => { void router.navigate({ href: back }) } : null}
        onOpenAccount={() => { setSheet("account") }}
        onOpenMore={() => { setSheet("more") }}
        moreActive={more.some((item) => pathname.startsWith(item.to))}
      >
        <Outlet />
      </AdminShell>
      <Sheet open={sheet === "account"} onOpenChange={(open) => { setSheet(open ? "account" : null) }} title="Account">
        <div className="row">
          <span className="avatar">{(user?.name ?? "A").charAt(0)}</span>
          <div>
            <strong>{user?.name ?? "Admin"}</strong>
            <p className="meta">{user?.email ? `${user.email} · ` : ""}Quiz admin</p>
          </div>
        </div>
        <div className="menu">
          <button
            type="button"
            onClick={() => {
              setSheet(null)
              signOut()
              resetAdminAccess()
              void router.navigate({ href: SIGN_IN_PATH, replace: true })
            }}
          >
            <Icon name="logout" /><span>Sign out</span>
          </button>
        </div>
      </Sheet>
      <Sheet open={sheet === "more"} onOpenChange={(open) => { setSheet(open ? "more" : null) }} title="More">
        <div className="menu">
          {more.map((item) => (
            <Link key={item.to} to={item.to} onClick={() => { setSheet(null) }}>
              <Icon name={item.icon} /><span>{item.label}</span>
            </Link>
          ))}
        </div>
      </Sheet>
      <ToastHost toast={toast} />
    </>
  )
}

export const Route = createFileRoute("/_shell")({
  beforeLoad: ({ location }) => requireAdminAccess(location.href),
  component: ShellRoute,
})
```

`packages/admin/src/pages/_shell.index.tsx` (a stand-in; Task 9 replaces it):

```tsx
import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/_shell/")({
  component: () => (
    <div className="wrap stack lg">
      <h1 className="title" tabIndex={-1} data-title>Overview</h1>
    </div>
  ),
})
```

- [ ] **Step 6: Regenerate routes, run tests, gate, commit**

Run: `pnpm --filter @pp/admin exec vite build && pnpm --filter @pp/admin test`
Expected: route tree now has `/_shell` with child `/_shell/`; all tests PASS. Format and run the package gate (0 errors).

```bash
git add packages/admin
git commit -m "feat(admin): app shell with side rail, phone tabs, account and More sheets"
```

---

---

### Task 4: Server: serve the admin bundle on the admin host

**Files:**
- Create: `packages/server/src/spa/spa-roots.ts`, `packages/server/test/spa-roots.test.ts`
- Modify: `packages/server/src/spa/spa-fallback.filter.ts`, `src/config.ts`, `src/main.ts`, `test/helpers/app.ts`, `test/spa.e2e.test.ts`

**Interfaces:**
- Consumes: `spaStaticHeaders` (existing), `ServerConfig`.
- Produces: `ServerConfig.adminSpaRoot: string | null` (`ADMIN_SPA_ROOT`) and `ServerConfig.adminHost: string` (`ADMIN_HOST`, default `quiz-admin.icovn.me`; if the Phase 1 server plan already added `adminHost`, keep its property and add only `adminSpaRoot`); `SpaRoots`, `SpaRootResolver = (hostname: string | undefined) => string | null`, `normaliseHost(value)`, `createSpaRootResolver(roots)`, `resolveSpaRoots(config): SpaRoots | null`, `createSpaStatic(roots): RequestHandler`; `new SpaFallbackFilter(resolveRoot: SpaRootResolver)` (replaces the `spaRoot: string` argument).

- [ ] **Step 1: Write the failing test**

`packages/server/test/spa-roots.test.ts` (no database needed, but the package's vitest global setup still starts its Postgres container, so Docker must be running):

```ts
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AllExceptionsFilter } from "@liam-workspace/node-nest-common"
import { NotFoundException, type ArgumentsHost } from "@nestjs/common"
import express from "express"
import request from "supertest"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { loadServerConfig } from "../src/config.js"
import { SpaFallbackFilter } from "../src/spa/spa-fallback.filter.js"
import {
  createSpaRootResolver,
  createSpaStatic,
  normaliseHost,
  resolveSpaRoots,
  type SpaRoots,
} from "../src/spa/spa-roots.js"

let base = ""
let roots: SpaRoots

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "pp-spa-"))

  for (const [name, text] of [["learner", "learner-bundle"], ["admin", "admin-bundle"]] as const) {
    mkdirSync(join(base, name, "assets"), { recursive: true })
    writeFileSync(join(base, name, "index.html"), `<html>${text}</html>`)
    writeFileSync(join(base, name, "assets", "a.js"), `// ${text}`)
  }

  writeFileSync(join(base, "admin", "assets", "only-admin.js"), "// only admin")
  roots = { learner: join(base, "learner"), admin: join(base, "admin"), adminHost: "quiz-admin.icovn.me" }
})
afterAll(() => {
  rmSync(base, { recursive: true, force: true })
})

describe("host resolution", () => {
  it.each([
    ["quiz-admin.icovn.me", "admin"],
    ["QUIZ-ADMIN.icovn.me", "admin"],
    ["quiz-admin.icovn.me:443", "admin"],
    ["quiz-admin.icovn.me.", "admin"],
    ["quiz.icovn.me", "learner"],
    ["evil-quiz-admin.icovn.me", "learner"],
    ["", "learner"],
    [undefined, "learner"],
  ])("%s gets the %s bundle", (host, which) => {
    expect(createSpaRootResolver(roots)(host)).toBe(which === "admin" ? roots.admin : roots.learner)
  })

  it("never lets a blank ADMIN_HOST match a request with no Host", () => {
    expect(createSpaRootResolver({ ...roots, adminHost: "" })(undefined)).toBe(roots.learner)
  })

  it("gives the admin host no bundle, rather than the learner's, when none is built", () => {
    expect(createSpaRootResolver({ ...roots, admin: null })("quiz-admin.icovn.me")).toBeNull()
  })

  it("normalises and reads its settings from the config", () => {
    expect(normaliseHost(" Quiz.Icovn.me.:3000 ")).toBe("quiz.icovn.me")
    expect(resolveSpaRoots({ spaRoot: join(base, "nope"), adminSpaRoot: roots.admin, adminHost: "x" })).toBeNull()
    expect(resolveSpaRoots({ spaRoot: roots.learner, adminSpaRoot: join(base, "nope"), adminHost: "x" })?.admin).toBeNull()

    const config = loadServerConfig({ DATABASE_URL: "x", JWKS_URL: "y", MEDIA_SIGNING_SECRET: "z" })

    expect([config.adminHost, config.adminSpaRoot]).toEqual(["quiz-admin.icovn.me", null])
    expect(loadServerConfig({ DATABASE_URL: "x", JWKS_URL: "y", MEDIA_SIGNING_SECRET: "z", ADMIN_HOST: " a.example ", ADMIN_SPA_ROOT: "/p" })).toMatchObject({ adminHost: "a.example", adminSpaRoot: "/p" })
  })
})

describe("static files per host", () => {
  const app = () => {
    const server = express()

    server.use(createSpaStatic(roots))
    server.use((_req, res) => res.status(404).json({ statusCode: 404 }))

    return server
  }

  it("serves each bundle's assets on its own host, immutable", async () => {
    const admin = await request(app()).get("/assets/a.js").set("Host", "quiz-admin.icovn.me").expect(200)
    const learner = await request(app()).get("/assets/a.js").set("Host", "quiz.icovn.me").expect(200)

    expect(admin.text).toContain("admin-bundle")
    expect(learner.text).toContain("learner-bundle")
    expect(admin.headers["cache-control"]).toMatch(/immutable/u)
  })

  it("does not leak the admin bundle onto the learner host", async () => {
    await request(app()).get("/assets/only-admin.js").set("Host", "quiz.icovn.me").expect(404)
    await request(app()).get("/assets/only-admin.js").set("Host", "quiz-admin.icovn.me").expect(200)
  })
})

describe("SpaFallbackFilter", () => {
  function run(method: string, path: string, hostname: string, resolve = createSpaRootResolver(roots)) {
    const res = { sendFile: vi.fn() }
    const host = { switchToHttp: () => ({ getRequest: () => ({ method, path, hostname }), getResponse: () => res }) } as unknown as ArgumentsHost
    const delegate = vi.spyOn(AllExceptionsFilter.prototype, "catch").mockImplementation(() => undefined)

    new SpaFallbackFilter(resolve).catch(new NotFoundException(), host)

    const delegated = delegate.mock.calls.length > 0

    delegate.mockRestore()

    return { res, delegated }
  }

  it("answers a client route with the shell of the bundle for that host", () => {
    expect(run("GET", "/quizzes", "quiz-admin.icovn.me").res.sendFile).toHaveBeenCalledWith("index.html", expect.objectContaining({ root: roots.admin }))
    expect(run("GET", "/quizzes", "quiz.icovn.me").res.sendFile).toHaveBeenCalledWith("index.html", expect.objectContaining({ root: roots.learner }))
  })

  it.each([
    ["an API path", "GET", "/api/admin/nope", "quiz-admin.icovn.me"],
    ["a non-GET request", "POST", "/quizzes", "quiz-admin.icovn.me"],
    ["a worker file the admin app does not have", "GET", "/sw.js", "quiz-admin.icovn.me"],
  ])("leaves %s on the normal JSON 404", (_label, method, path, hostname) => {
    const { res, delegated } = run(method, path, hostname)

    expect(res.sendFile).not.toHaveBeenCalled()
    expect(delegated).toBe(true)
  })

  it("answers an admin host with no admin bundle with the JSON 404, never the learner shell", () => {
    const { res, delegated } = run("GET", "/", "quiz-admin.icovn.me", createSpaRootResolver({ ...roots, admin: null }))

    expect(res.sendFile).not.toHaveBeenCalled()
    expect(delegated).toBe(true)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/server exec vitest run test/spa-roots.test.ts`
Expected: FAIL, cannot resolve `../src/spa/spa-roots.js`.

- [ ] **Step 3: Implement**

`packages/server/src/spa/spa-roots.ts`:

```ts
import { existsSync } from "node:fs"
import express, { type RequestHandler } from "express"
import type { ServerConfig } from "../config.js"
import { spaStaticHeaders } from "./static-headers.js"

export interface SpaRoots {
  readonly learner: string
  readonly admin: string | null
  readonly adminHost: string
}

// `null` means this host has no bundle: answer with the normal JSON 404.
export type SpaRootResolver = (hostname: string | undefined) => string | null

// Case, port and a trailing dot never decide which app a request gets.
export function normaliseHost(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/:\d+$/u, "").replace(/\.$/u, "")
}

export function createSpaRootResolver(roots: SpaRoots): SpaRootResolver {
  const adminHost = normaliseHost(roots.adminHost)

  // A blank admin host must not match a request that has no Host header.
  return (hostname) => (adminHost !== "" && normaliseHost(hostname) === adminHost ? roots.admin : roots.learner)
}

export function resolveSpaRoots(config: Pick<ServerConfig, "spaRoot" | "adminSpaRoot" | "adminHost">): SpaRoots | null {
  const { spaRoot, adminSpaRoot, adminHost } = config

  if (!spaRoot || !existsSync(spaRoot)) {
    return null
  }

  return { learner: spaRoot, admin: adminSpaRoot && existsSync(adminSpaRoot) ? adminSpaRoot : null, adminHost }
}

function staticFor(root: string): RequestHandler {
  return express.static(root, {
    index: false,
    setHeaders: (res, filePath) => {
      spaStaticHeaders(res, filePath, root)
    },
  })
}

// Real files only (`index: false`): the shell itself is the fallback filter's
// job. Calls `next()` for a host with no bundle, so /api and /health still work.
export function createSpaStatic(roots: SpaRoots): RequestHandler {
  const resolve = createSpaRootResolver(roots)
  const handlers = new Map<string, RequestHandler>([[roots.learner, staticFor(roots.learner)]])

  if (roots.admin) {
    handlers.set(roots.admin, staticFor(roots.admin))
  }

  return (req, res, next) => {
    const root = resolve(req.hostname)
    const handler = root === null ? undefined : handlers.get(root)

    if (handler) {
      handler(req, res, next)
    } else {
      next()
    }
  }
}
```

`packages/server/src/spa/spa-fallback.filter.ts`: import `import type { SpaRootResolver } from "./spa-roots.js"`, then replace the constructor and the body of `catch`:

```ts
  constructor(private readonly resolveRoot: SpaRootResolver) {}

  catch(exception: NotFoundException, host: ArgumentsHost): void {
    const ctx = host.switchToHttp()
    const req = ctx.getRequest<Request>()
    const res = ctx.getResponse<Response>()
    const root = this.resolveRoot(req.hostname)

    if (root !== null && shouldServeSpaShell(req.method, req.path)) {
      // Keep hidden ancestors (e.g. .worktrees) outside dotfile checks.
      res.sendFile("index.html", { root, headers: { "Cache-Control": "no-cache" } })

      return
    }

    this.delegate.catch(exception, host)
  }
```

`packages/server/src/config.ts`: add to `ServerConfig` after `spaRoot`:

```ts
  /** The built admin bundle, served only when the request is for `adminHost`. */
  adminSpaRoot: string | null
  /** Hostname the admin app answers on. */
  adminHost: string
```

and in `loadServerConfig`'s returned object after `spaRoot: env.SPA_ROOT ?? null,`:

```ts
    adminSpaRoot: env.ADMIN_SPA_ROOT ?? null,
    adminHost: nonEmpty(env.ADMIN_HOST, "quiz-admin.icovn.me"),
```

with this helper above `loadServerConfig`:

```ts
function nonEmpty(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? ""

  return trimmed === "" ? fallback : trimmed
}
```

`packages/server/src/main.ts`: replace `import { existsSync } from "node:fs"`, the `express`/`Express` and `spaStaticHeaders` imports with `import type { Express } from "express"` and `import { createSpaRootResolver, createSpaStatic, resolveSpaRoots } from "./spa/spa-roots.js"`; delete `const { spaRoot } = config` and the whole `if (spaRoot && existsSync(spaRoot)) { ... express.static ... }` block; in their place:

```ts
  // Real static files only, per host: the learner bundle everywhere except
  // ADMIN_HOST, which gets the admin bundle (see spa/spa-roots.ts).
  const roots = resolveSpaRoots(config)

  if (roots) {
    const server = app.getHttpAdapter().getInstance() as Express

    server.use(createSpaStatic(roots))
  }
```

and replace the `if (spaRoot && existsSync(spaRoot)) { filters.push(new SpaFallbackFilter(spaRoot)) }` block with:

```ts
  if (roots) {
    filters.push(new SpaFallbackFilter(createSpaRootResolver(roots)))
  }
```

`packages/server/test/helpers/app.ts` mirrors `main.ts`. Apply the same two replacements (imports: drop `existsSync`, `express`, `spaStaticHeaders`; add `Express` type and the `spa-roots` imports; blocks as above) with `const roots = resolveSpaRoots(loadServerConfig())` computed once after `http.use(createRawBodyJsonMiddleware(...))`. `loadServerConfig` is already importable from `../../src/config.js`; `SPA_ROOT` and `ADMIN_SPA_ROOT` are read from `process.env` at that point, as before.

Add to `packages/server/test/spa.e2e.test.ts` a suite that runs only when an admin build is available (`ADMIN_SPA_ROOT=packages/admin/dist SPA_ROOT=packages/app/dist pnpm --filter @pp/server exec vitest run test/spa.e2e.test.ts`):

```ts
const adminRoot = process.env.ADMIN_SPA_ROOT
const describeIfAdminBuilt = spaRoot && adminRoot && existsSync(adminRoot) ? describe : describe.skip

describeIfAdminBuilt("admin host", () => {
  let app: TestApp | undefined = undefined

  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(async () => {
    await app?.close()
  })

  it("serves the admin shell on the admin host and the learner shell elsewhere", async () => {
    const server = app?.http.getHttpServer() as App
    const admin = await request(server).get("/quizzes").set("Host", "quiz-admin.icovn.me").expect(200)
    const learner = await request(server).get("/quizzes").set("Host", "quiz.icovn.me").expect(200)

    expect(admin.text).toContain("Primary Practice Admin")
    expect(learner.text).not.toContain("Primary Practice Admin")
  })

  it("keeps /api the same on both hosts", async () => {
    const server = app?.http.getHttpServer() as App

    await request(server).get("/api/tests").set("Host", "quiz-admin.icovn.me").expect(401)
    await request(server).get("/api/tests").set("Host", "quiz.icovn.me").expect(401)
  })
})
```

- [ ] **Step 4: Run the tests and the server gate**

Run: `pnpm --filter @pp/server exec vitest run test/spa-roots.test.ts test/spa-static-headers.test.ts && pnpm --filter @pp/server exec tsc --noEmit && pnpm exec oxlint packages/server`
Expected: PASS (the new suite and the unchanged header tests), no type or lint errors. Then `pnpm --filter @pp/server test` (Docker running): everything that passed before still passes.

- [ ] **Step 5: Commit**

```bash
git add packages/server
git commit -m "feat(server): serve the admin bundle on ADMIN_HOST and the learner bundle elsewhere"
```

---

### Task 5: Build, Docker and compose wiring

**Files:**
- Modify: `package.json`, `oxlint.config.ts`, `Dockerfile`, `docker-entrypoint.sh`, `compose.yml`, `README.md`, `packages/app/test/docker-entrypoint.test.ts`

**Interfaces:**
- Consumes: Task 1 package scripts; Task 4 `ADMIN_SPA_ROOT` / `ADMIN_HOST`.
- Produces: root `build`, `typecheck`, `test`, `lint:frontend` that include `@pp/admin`; an image with the admin bundle at `/app/public-admin` and `ADMIN_SPA_ROOT` set; entrypoint substitution and fail-closed checks for it; `ADMIN_HOST` in compose.

- [ ] **Step 1: Write the failing entrypoint tests**

Append to `packages/app/test/docker-entrypoint.test.ts` (it already has `entrypoint`, `gnuSed`, `AUTH`, `dirs`, `execFileSync`, `mkdirSync`, `mkdtempSync`, `readFileSync`, `writeFileSync` in scope):

```ts
function runWithAdmin(env: Record<string, string>, adminHtml = true, adminJs = 'const i="__VITE_AUTH_ISSUER__";') {
  const learner = mkdtempSync(join(tmpdir(), "pp-entrypoint-"))
  const admin = mkdtempSync(join(tmpdir(), "pp-entrypoint-admin-"))

  dirs.push(learner, admin)
  mkdirSync(join(learner, "assets"))
  writeFileSync(join(learner, "index.html"), "<html></html>")
  writeFileSync(join(learner, "assets", "app.js"), 'const a="__VITE_AUTH_ISSUER__",b="__VITE_AUTH_CLIENT_ID__",c="__VITE_AUTH_REDIRECT_URI__",k="__VITE_VAPID_PUBLIC_KEY__";')
  mkdirSync(join(admin, "assets"))

  if (adminHtml) {
    writeFileSync(join(admin, "index.html"), "<html></html>")
  }

  writeFileSync(join(admin, "assets", "admin.js"), adminJs)
  execFileSync("sh", [entrypoint, "true"], { env: { PATH: process.env.PATH ?? "", SPA_ROOT: learner, ADMIN_SPA_ROOT: admin, ...env }, stdio: "pipe" })

  return readFileSync(join(admin, "assets", "admin.js"), "utf8")
}

describe.skipIf(!gnuSed)("docker-entrypoint.sh: the admin bundle", () => {
  it("fills the admin bundle's issuer from the same variable as the learner app", () => {
    expect(runWithAdmin(AUTH)).toBe('const i="https://auth.example.test";')
  })

  it("refuses to start when the admin build is missing, instead of serving nothing", () => {
    expect(() => runWithAdmin(AUTH, false)).toThrow()
  })

  it("refuses to start when a placeholder is left in the admin bundle", () => {
    expect(() => runWithAdmin(AUTH, true, 'const c="__VITE_AUTH_CLIENT_ID_UNKNOWN__";')).toThrow()
  })
})

describe("compose.yml: the admin host", () => {
  it("passes ADMIN_HOST to the api service with the production default", () => {
    expect(readFileSync(join(process.cwd(), "../../compose.yml"), "utf8")).toMatch(/ADMIN_HOST: \$\{ADMIN_HOST:-quiz-admin\.icovn\.me\}/u)
  })
})
```

The `tmpdir` and `join` imports already exist in that file.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/app exec vitest run test/docker-entrypoint.test.ts`
Expected: FAIL: the entrypoint ignores `ADMIN_SPA_ROOT` (issuer left as the placeholder; no refusal) and compose has no `ADMIN_HOST`. (The three admin tests are skipped on macOS/BSD `sed`: run them in the node container instead, `docker run --rm -v "$PWD":/w -w /w node:24-alpine sh -c "corepack enable && pnpm --filter @pp/app exec vitest run test/docker-entrypoint.test.ts"`.)

- [ ] **Step 3: Update the entrypoint**

In `docker-entrypoint.sh` make `replace_placeholder` and `substitute` take the directory first. The two function bodies become:

```sh
replace_placeholder() {
  dir="$1"
  name="$2"
  value="$3"
  esc=$(printf '%s' "$value" | sed 's/[\\&|]/\\&/g')
  find "$dir" -type f \( -name '*.js' -o -name '*.html' \) \
    -exec sed -i "s|__${name}__|${esc}|g" {} +
}

substitute() {
  dir="$1"
  var_name="$2"
  eval "value=\${$var_name:-}"
  if [ -z "$value" ]; then
    echo "FATAL: $var_name is not set; the SPA would ship the literal __${var_name}__" >&2
    exit 1
  fi
  replace_placeholder "$dir" "$var_name" "$value"
}
```

(keep the existing explanatory comments above each). Change the existing calls to `substitute "$SPA_DIR" VITE_AUTH_ISSUER`, `substitute "$SPA_DIR" VITE_AUTH_CLIENT_ID`, `substitute "$SPA_DIR" VITE_AUTH_REDIRECT_URI` and `replace_placeholder "$SPA_DIR" VITE_VAPID_PUBLIC_KEY "${VITE_VAPID_PUBLIC_KEY:-${VAPID_PUBLIC_KEY:-}}"`. Directly after them add:

```sh
# The admin bundle, served on ADMIN_HOST. It only needs the issuer. The image
# always sets ADMIN_SPA_ROOT, and a configured directory with no build in it
# is fatal: skipping it would leave the admin host serving nothing.
ADMIN_DIR=""
if [ -n "${ADMIN_SPA_ROOT:-}" ]; then
  ADMIN_DIR="$ADMIN_SPA_ROOT"
  if [ ! -f "$ADMIN_DIR/index.html" ]; then
    echo "FATAL: $ADMIN_DIR/index.html not found; ADMIN_SPA_ROOT does not point at a built admin app" >&2
    exit 1
  fi
  substitute "$ADMIN_DIR" VITE_AUTH_ISSUER
fi
```

and turn the final end-state check (keep its long comment) into a function applied to both directories:

```sh
assert_substituted() {
  if find "$1" -type f \( -name '*.js' -o -name '*.html' \) \
       -exec grep -lE '__VITE_(AUTH|VAPID)' {} + 2>/dev/null | grep -q .; then
    echo "FATAL: __VITE_AUTH*/__VITE_VAPID* placeholder still present under $1 after substitution" >&2
    exit 1
  fi
}

assert_substituted "$SPA_DIR"
[ -z "$ADMIN_DIR" ] || assert_substituted "$ADMIN_DIR"
```

- [ ] **Step 4: Update the Dockerfile, compose, root scripts, lint override and README**

`Dockerfile`:
1. In the `base` stage, after `COPY packages/app/package.json ./packages/app/` add `COPY packages/admin/package.json ./packages/admin/` (the frozen-lockfile installs need every workspace manifest).
2. In `builder`, after `COPY packages/app ./packages/app` add `COPY packages/admin ./packages/admin`.
3. In the `RUN pnpm --filter @pp/common build ...` chain add `&& pnpm --filter @pp/admin build` after the `@pp/app` line. The admin bundle reads only `VITE_AUTH_ISSUER`, whose `__VITE_AUTH_ISSUER__` placeholder the stage's existing `ENV` already provides; its client id and callback are fixed in code.
4. In `runner`, after `COPY --from=builder /app/packages/app/dist /app/public` add:

```dockerfile
# The admin app: served on ADMIN_HOST only (see spa/spa-roots.ts). Setting
# ADMIN_SPA_ROOT also makes docker-entrypoint.sh fill its issuer and refuse to
# start if the build is missing.
COPY --from=builder /app/packages/admin/dist /app/public-admin
ENV ADMIN_SPA_ROOT=/app/public-admin
```

`compose.yml`, in the `api` service `environment:` block after `ACCESS_ROLE`:

```yaml
      # Requests whose Host is this get the admin app; every other host gets
      # the learner app. /api and /health are the same on both.
      ADMIN_HOST: ${ADMIN_HOST:-quiz-admin.icovn.me}
```

Root `package.json` scripts (only the changed parts):
- `build`: append `&& pnpm --filter @pp/admin build` after `pnpm --filter @pp/app build`.
- `typecheck`: after `pnpm --filter @pp/app typecheck` add `&& pnpm --filter @pp/admin typecheck`.
- `test`: after `pnpm --filter @pp/app test` add `&& pnpm --filter @pp/admin test`.
- `lint:frontend`: `"frontend-lint packages/app/src && frontend-lint packages/admin/src"`.

`oxlint.config.ts`: change the React override to `files: ["packages/app/**/*.{ts,tsx}", "packages/admin/**/*.{ts,tsx}"]`.

`README.md`: in the package table after the `packages/app` row add `| `packages/admin`  | The quiz admin single-page app (served on `ADMIN_HOST`, signs in as `quiz-admin-web`) |`, and add a short "Admin app" section: `pnpm --filter @pp/admin dev` runs it on port 5174 (copy `packages/admin/.env.example` to `.env.local`; the API must run on port 3001 as for the learner app); sign-in needs the `quiz-admin-web` client at the issuer.

- [ ] **Step 5: Run the tests and the whole gate**

Run: `pnpm --filter @pp/app exec vitest run test/docker-entrypoint.test.ts` (GNU sed host or the container command from Step 2)
Expected: PASS, including the 3 admin entrypoint cases and the compose check.

Run: `pnpm typecheck && pnpm test && pnpm lint && pnpm format`
Expected: all green (this runs `@pp/admin` through the new root scripts).

- [ ] **Step 6: Build the image**

Run: `docker build --secret id=node_auth_token,env=NODE_AUTH_TOKEN -t quiz:admin-split . && docker run --rm --entrypoint sh quiz:admin-split -c 'ls /app/public-admin/index.html /app/public/index.html && echo $ADMIN_SPA_ROOT'`
Expected: both `index.html` files listed and `/app/public-admin` printed. The build needs `NODE_AUTH_TOKEN` (the GitHub Packages token) in the environment; if it is not available here, record "image build not run" in the hand-off.

- [ ] **Step 7: Commit**

```bash
git add package.json oxlint.config.ts Dockerfile docker-entrypoint.sh compose.yml README.md packages/app/test/docker-entrypoint.test.ts
git commit -m "build: ship the admin bundle in the one image and wire it into the root scripts"
```

---

## What is left (Part 2 of Phase 1b: its own plan file)

Everything below is designed and its facts verified against the code on this branch; none of it is planned task-by-task here because it would take this file past its size limit. Suggested file: `docs/superpowers/plans/2026-12-02-phase-1b-admin-app-split-part-2.md`. Tasks, in order:

1. **UI kit and legacy styling.** Add back the dependencies Task 1 left out (`tailwindcss`, `@tailwindcss/vite`, `i18next`, `react-i18next`, `katex`, `@pp/common`, `zod`) and the `@pp/common` alias; index.css becomes `@layer theme, base, components, utilities;` + `@import "tailwindcss/theme.css" layer(theme)` + `utilities.css layer(utilities)` + the prototype sheets `layer(components)` (never Tailwind's reset) + the learner app's `@theme` colours; `src/i18n.ts` (English-only i18next with empty resources, so moved `t(key, { defaultValue })` calls keep working); legacy classes `.device-card`, `.device-button`, `.screen-title`, `.screen-subtitle`. Components with tests: `ConfirmDialog` (Radix `AlertDialog`, focus starts on Cancel, Escape returns focus to the opener), `FormField` (render prop that supplies `id`, `aria-describedby`, `aria-invalid`; the error region stays mounted so it is announced), `ConflictBanner({ savedRevision, onLoadLatest })`, `LoadingList`, `ErrorState`, `EmptyState`, `RoutePending`/`RouteError` (set as router defaults), `LoadMore`, `usePagedList`, and `format.ts` (`formatDay`, `percent` returning 0 when `max` is 0, `plural`).
2. **Port the math candidate review and the API client** (copy now, delete from the learner app in task 7): `lib/{admin-api.ts,admin-api.test.ts,math-candidates-api.ts}`, `components/MathContent.tsx`, `pages/admin.candidates.index.tsx`, `pages/admin.candidates.$candidateId.tsx` and its test, to `_shell.candidates.*`. Re-root with `perl -pi -e 's#/admin/candidates#/candidates#g'` and `createFileRoute("/_shell/candidates...")`. In the test replace `vi.mock("../lib/auth-guard.js")` by a mock of `../lib/admin-access.js` (`requireAdminAccess`), delete the `profile` constant, the `/api/me` stub and the "redirects a learner away" case (the guard is covered by `admin-access.test.ts`). Write `lib/api-types.ts` as the admin subset of the learner app's `lib/api-types.ts` (lines 1-55). Add the "Math" nav item (More sheet).
3. **Quizzes.** List (`_shell.quizzes.index.tsx`, search params `status`, `search`, Load more, status chips derived from `status` + `currentVersionId`) and detail (`_shell.quizzes.$testId.tsx` is a copy of the learner app's `admin.quizzes.$testId.tsx`: drop the `Outlet`/`useMatches` imports, the `QuizzesRoute` import and the `QuizzesRoute.update(...)` block at the bottom, change the route id to `/_shell/quizzes/$testId`, and put a `QuizHeader` + `SectionList` above the existing editors). Copy `AdminQuestionEditor.tsx` and its test; in the test change the page import path and delete the last case (nested route), which tested the hack. "Who sees it" and "Versions" tabs are omitted (no data until plans 3 and 4).
4. **Results.** Attempts list (filters `testId`, `learnerId`, "Clear filters", Load more), Summaries (four result dimensions; quiz row scopes the rollups; bar width from `percent()`), audited attempt detail (table of question id, selected choice ids, score; `Response unavailable` for an unknown `response` shape; `staleTime: 0`). `ResultRow` and `ResultsTabs` components.
5. **Learners.** List (search by name or email, attempts, last attempt) and detail. `findAdminLearner(id)` walks `listAdminLearners({ limit: 100 })` up to 10 pages because no `GET /learners/:id` exists until plan 4; test: found on page 2, unknown id returns `null`, a never-ending cursor stops after 10 pages (Review Focus). Detail shows name, email and the learner's attempts through `listAdminResults({ learnerId })`; an unknown id shows "That learner isn't here".
6. **Overview.** Counts as links (`getAdminOverview`), "Needs your attention" = up to 5 draft quizzes (`listAdminTests({ status: "draft", limit: 5 })`), "Recent results" = `listAdminResults({ limit: 4 })`; empty state when there are no quizzes; replaces the stand-in `_shell.index.tsx`. Add the Quizzes, Learners and Results nav items in that order between Overview and Math.
7. **Remove the admin module from the learner app.** `git rm` `pages/admin*.tsx` (+ tests), `lib/admin-{api,auth}*.ts`, `lib/math-candidates-api.ts`, `components/AdminQuestionEditor*`; keep `components/MathContent.tsx` (the learner app uses it). In `lib/api-types.ts` delete lines 1-55 (the admin types) and import only `ContentBlock, SectionType`. In `pages/profile.tsx` delete the `student.isAdmin` link block and, in `profile.test.tsx`, the "shows the admin console link only to admins" case; delete the `"profile.admin"` line from the six `locales/*/runner.json` (`perl -ni -e 'print unless /^\s*"profile\.admin":/' src/locales/*/runner.json`) and from `locales/pwa-strings.test.ts`. In `pages/layout.tsx` remove `const admin = pathname.startsWith("/admin")` and its uses (`tab = tabForPath(pathname)`, `column`, the two `!admin &&` guards); in `layout.test.tsx` remove the `/admin` route, the `"/admin"` entry of the "no tab bar" case and the admin half of the "constrains student screens" case; in `lib/shell-routes.test.ts` remove `"/admin"` and `"/admin/quizzes"`. Regenerate `route.gen.ts` (`pnpm --filter @pp/app exec vite build`), then `pnpm typecheck && pnpm test && pnpm lint`.

## Deferred to plans 3-5

Screens in the prototype that the API cannot feed yet. Not built, not mocked:

- **Plan 3 (quizzes, questions, media):** New quiz, Import, Export, Revise, Archive/Unarchive, Delete draft/quiz, Publish with the violations panel and `Check draft`; the draft editor (outline, question, section, group, title and level forms, figure editor, formula preview, learner preview, unsaved-changes prompt, `ConflictBanner` on `409 draft_changed`); the Questions list and published question view; the Versions tab; Media (library, upload, "Upload for Claude" ticket page).
- **Plan 4 (learners and assignment):** Invite instructions, profile edit (name, level), Pause/Resume access, "Who sees it" visibility and assignments with due dates, overdue items in "Needs your attention", level and Active/Paused chips; attempt detail with question text (needs the question content in the attempt response).
- **Plan 5 (math generation):** New request, request list, Make a quiz from approved candidates; restyling of the moved candidate review to the prototype.

## Rollout (owner-run, not part of execution)

Deploy-plane work in `ai-devops`, only with the owner's approval, in this order after the quiz image with this change is built:

1. Auth migration 0026 released (client `quiz-admin-web`) and `admin` granted on `quiz-web` in the sign-in console (Phase 1 server plan, rollout steps 1-2).
2. DNS and tunnel host `quiz-admin.icovn.me` (DevOps MCP `register_dns`); the Kong edge host (`edgeIngress.hosts` in the shared Kong values) and an app ingress rule routing that host to the same quiz `api` service as `quiz.icovn.me` (`wire_env_edge` does both).
3. `ADMIN_HOST=quiz-admin.icovn.me` in the quiz Helm values (the code default already is that value; set it explicitly so the setting is visible).
4. Check that `Host` survives every hop (Cloudflare tunnel, Traefik, Kong): `curl -s https://quiz-admin.icovn.me/ | grep -o '<title>[^<]*'` must print `Primary Practice Admin`, and `curl -s https://quiz.icovn.me/ | grep -o '<title>[^<]*'` must not. If Kong rewrites `Host`, set `preserve_host` on the route.
5. Sign in at `https://quiz-admin.icovn.me` with an admin account; a learner-only account must land on "This account is not a quiz admin".

## Interfaces for later plans

Produced by this file (Tasks 1-5):

- `lib/auth.ts`: `getAuthClient()`, `hasSession()`, `currentUser()`, `signOut()`, `startSignIn()`, `completeSignIn(code)`, `SIGN_IN_PATH`, `NOT_ADMIN_PATH`.
- `lib/api-client.ts`: `apiFetch<T>(path: string, init?: RequestInit): Promise<T>` (`path` has no `/api` prefix; throws `ApiError` with `.problem`; a 401 signs the admin out and returns them to the same page after sign-in), `authedFetch()`, `ApiError`.
- `lib/admin-access.ts`: `requireAdminAccess(returnTo)`, `resetAdminAccess()`.
- `components/Sheet.tsx`: `Sheet({ open, onOpenChange, title, wide?, children })`; `components/AdminShell.tsx`, `OfflineBanner`, `ToastHost`; `lib/toast.ts`: `showToast(message, icon?)`; `lib/nav.ts`: `NAV_ITEMS` (add an item when adding a screen), `topBarFor`; `lib/use-page-title-focus.ts`.
- Route convention: a screen is `src/pages/_shell.<path>.tsx` with route id `/_shell/<path>`; the shell guards it and gives it the nav, the offline banner, the title focus and the toast host. Screens render their own `<div className="wrap ...">` and an `<h1 tabIndex={-1} data-title>`.
- Server: `ServerConfig.adminHost`, `adminSpaRoot`; `resolveSpaRoots`, `createSpaStatic`, `createSpaRootResolver`.

Produced by Part 2 and used by plans 3-5: `ConfirmDialog`, `FormField`, `ConflictBanner`, `LoadMore`/`usePagedList`, `EmptyState`/`ErrorState`/`LoadingList`, `formatDay`/`percent`/`plural` (signatures in "What is left", task 1) and the admin API client `lib/admin-api.ts` (`getAdminOverview`, `listAdminTests`, `getAdminTest`, `listAdminQuestions`, `patchDraftQuestion`, `listAdminResults`, `getAdminResultRollups`, `getAdminAttempt`, `listAdminLearners`).
