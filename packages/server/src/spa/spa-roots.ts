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

// Case, port and one trailing dot never decide which app a request gets.
// Whitespace is NOT trimmed: a padded request host is not the admin host, so it
// fails closed. Only the configured value (see below) is trimmed.
export function normaliseHost(value: string | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/:\d+$/u, "")
    .replace(/\.$/u, "")
}

export function createSpaRootResolver(roots: SpaRoots): SpaRootResolver {
  const adminHost = normaliseHost(roots.adminHost.trim())

  // A blank admin host must not match a request that has no Host header.
  return (hostname) =>
    adminHost !== "" && normaliseHost(hostname) === adminHost
      ? roots.admin
      : roots.learner
}

export function resolveSpaRoots(
  config: Pick<ServerConfig, "spaRoot" | "adminSpaRoot" | "adminHost">,
): SpaRoots | null {
  const { spaRoot, adminSpaRoot, adminHost } = config

  if (!spaRoot || !existsSync(spaRoot)) {
    return null
  }

  return {
    learner: spaRoot,
    admin: adminSpaRoot && existsSync(adminSpaRoot) ? adminSpaRoot : null,
    adminHost,
  }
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
  const handlers = new Map<string, RequestHandler>([
    [roots.learner, staticFor(roots.learner)],
  ])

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
