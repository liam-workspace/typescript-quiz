# ---- BASE ----
# Pinned to the major version this repository's suite has actually run
# against (v24.15.0 locally). node:26-alpine exists too, but shipping on a
# major nothing here has ever executed against is a risk taken for nothing.
FROM node:24-alpine AS base
RUN npm install -g pnpm@11.1.1
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.json .npmrc ./
COPY packages/common/package.json ./packages/common/
COPY packages/db/package.json ./packages/db/
COPY packages/server/package.json ./packages/server/
COPY packages/app/package.json ./packages/app/
COPY packages/admin/package.json ./packages/admin/
COPY packages/mcp/package.json ./packages/mcp/

# ---- BUILDER (full deps, compiles dist/) ----
FROM base AS builder

# @liam-workspace/* resolves from GitHub Packages (see .npmrc). The token is
# passed as a BuildKit secret mount, never an ARG/ENV — an ARG value is
# recoverable from the image history even after the layer that used it.
RUN --mount=type=secret,id=node_auth_token,required=true \
    --mount=type=cache,id=pnpm,target=/pnpm/store \
    NODE_AUTH_TOKEN="$(cat /run/secrets/node_auth_token)" \
    pnpm install --frozen-lockfile

COPY packages/common ./packages/common
COPY packages/db ./packages/db
COPY packages/server ./packages/server
COPY packages/app ./packages/app
COPY packages/admin ./packages/admin
COPY packages/mcp ./packages/mcp

# common -> db -> server -> app, each via its own build script (`tsc -p
# tsconfig.build.json` for the three backend packages, that plus `vite build`
# for @pp/app). Named explicitly rather than delegating to the root `pnpm
# build` script or a `--filter` pattern: a pattern that matches nothing exits
# 0 and prints "No projects matched the filters", so the image would report a
# successful build of something it never built. Naming every package this
# image ships makes an accidental omission loud instead of silent.
# The SPA's auth configuration must be present HERE, not at container
# runtime: Vite inlines `import.meta.env.VITE_*` at BUILD time, so a value
# supplied later is never seen. Without these the image ships a bundle whose
# issuer/clientId/redirectUri are undefined, and `auth.ts` throws "Auth is
# not configured" the moment a child taps sign in -- a build defect that
# presents as an auth bug and cannot be reproduced by any test.
#
# ARG, not a secret mount, precisely BECAUSE these three are public: an
# issuer URL, a public client id and a redirect URI are all visible in the
# browser's address bar during sign-in and are recoverable from the bundle
# by anyone who views source. That is what makes them safe here.
#
# VITE_DEV_AUTH_TOKEN is deliberately NOT passed and must never be. It is a
# real credential, an ARG survives in the image history, and a production
# build inlines what it is given regardless of reachability. It is also
# unnecessary: `dev-auth.ts` gates on `import.meta.env.DEV`, which Vite
# replaces with the literal `false` here, so the branch that would read it
# is dead code in this image.
ARG VITE_AUTH_ISSUER=__VITE_AUTH_ISSUER__
ARG VITE_AUTH_CLIENT_ID=__VITE_AUTH_CLIENT_ID__
ARG VITE_AUTH_REDIRECT_URI=__VITE_AUTH_REDIRECT_URI__
# The Web Push PUBLIC key (practice reminders) -- public by definition, it is
# in every page that subscribes. Optional: left as the placeholder,
# docker-entrypoint.sh fills it at start from VITE_VAPID_PUBLIC_KEY or the
# server's VAPID_PUBLIC_KEY, or with "" (reminders unavailable).
ARG VITE_VAPID_PUBLIC_KEY=__VITE_VAPID_PUBLIC_KEY__
ENV VITE_AUTH_ISSUER=$VITE_AUTH_ISSUER \
    VITE_AUTH_CLIENT_ID=$VITE_AUTH_CLIENT_ID \
    VITE_AUTH_REDIRECT_URI=$VITE_AUTH_REDIRECT_URI \
    VITE_VAPID_PUBLIC_KEY=$VITE_VAPID_PUBLIC_KEY

RUN pnpm --filter @pp/common build \
    && pnpm --filter @pp/db build \
    && pnpm --filter @pp/server build \
    && pnpm --filter @pp/app build \
    && pnpm --filter @pp/admin build \
    && pnpm --filter @pp/mcp build

# ---- PROD-DEPS (production-only node_modules, no dev tooling) ----
# A fresh --prod install rather than `pnpm prune --prod` on the builder's
# node_modules: prune resolves against the root package.json's own
# dependency graph and stripped every workspace-package symlink (rxjs,
# @nestjs/*, reflect-metadata, @liam-workspace/*) out of
# packages/server/node_modules, not just the root's devDependencies.
FROM base AS prod-deps

RUN --mount=type=secret,id=node_auth_token,required=true \
    --mount=type=cache,id=pnpm,target=/pnpm/store \
    NODE_AUTH_TOKEN="$(cat /run/secrets/node_auth_token)" \
    pnpm install --frozen-lockfile --prod

# ---- RUNNER ----
FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=prod-deps /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/packages/common/package.json ./packages/common/
COPY --from=prod-deps /app/packages/db/package.json ./packages/db/
COPY --from=prod-deps /app/packages/server/package.json ./packages/server/
COPY --from=prod-deps /app/packages/mcp/package.json ./packages/mcp/
COPY --from=prod-deps /app/packages/common/node_modules ./packages/common/node_modules
COPY --from=prod-deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=prod-deps /app/packages/server/node_modules ./packages/server/node_modules
COPY --from=prod-deps /app/packages/mcp/node_modules ./packages/mcp/node_modules

COPY --from=builder /app/packages/common/dist ./packages/common/dist
COPY --from=builder /app/packages/db/dist ./packages/db/dist
COPY --from=builder /app/packages/db/migrations ./packages/db/migrations
COPY --from=builder /app/packages/server/dist ./packages/server/dist
# The OAuth MCP gateway ships in this image but runs as its own process (a
# second container in the same pod: `node packages/mcp/dist/main.js`). The
# default CMD still starts only the API.
COPY --from=builder /app/packages/mcp/dist ./packages/mcp/dist

# The built SPA is static output only -- no node_modules, no package.json,
# just the files express.static serves (see main.ts). SPA_ROOT tells the
# server where to find them; main.ts no-ops the static/fallback wiring when
# it's unset or the directory doesn't exist, so this is also what makes the
# SPA optional outside this image (e.g. `pnpm --filter @pp/server start`).
COPY --from=builder /app/packages/app/dist /app/public
# The admin app: served on ADMIN_HOST only (see spa/spa-roots.ts). Setting
# ADMIN_SPA_ROOT also makes docker-entrypoint.sh fill its issuer and refuse to
# start if the build is missing.
COPY --from=builder /app/packages/admin/dist /app/public-admin
ENV ADMIN_SPA_ROOT=/app/public-admin
ENV SPA_ROOT=/app/public

# /media is a named volume at runtime. Docker seeds an empty named volume from
# the image's directory, ownership included, so creating it as `node` here is
# what makes it writable after the drop below -- otherwise the volume arrives
# owned by root and every upload fails.
COPY docker-entrypoint.sh /app/docker-entrypoint.sh
RUN chmod +x /app/docker-entrypoint.sh

RUN mkdir -p /media && chown -R node:node /media /app

# Drop root. The `node` images ship an unprivileged `node` user (uid 1000);
# nothing in this runtime needs more than that -- it binds 3000, reads its own
# dist/ and writes /media. A container that never needed root should not spend
# its life as root.
USER node

EXPOSE 3000

# GET /health is deliberately outside the /api prefix (main.ts excludes it
# from setGlobalPrefix), so this is not /api/health.
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "packages/server/dist/main.js"]
ENTRYPOINT ["/app/docker-entrypoint.sh"]
