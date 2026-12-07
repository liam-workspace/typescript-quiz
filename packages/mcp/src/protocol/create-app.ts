import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import express, { type Express, type Request, type Response } from "express"
import type { GatewayConfig } from "../config.js"
import { ApiError, createApiClient } from "../api/client.js"
import { createOriginGuard, extractBearer, sendChallenge } from "./edge.js"
import { METADATA_PATHS, protectedResourceMetadata } from "./metadata.js"
import { buildMcpServer, NOT_ADMIN_MESSAGE } from "./mcp-server.js"

const UNAVAILABLE_MESSAGE =
  "The quiz API is unavailable, so the session was not opened. Try again shortly."

function toWebRequest(req: Request, config: GatewayConfig): globalThis.Request {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (name === "authorization" || value === undefined) {
      continue
    }

    headers.set(name, Array.isArray(value) ? value.join(", ") : value)
  }

  return new globalThis.Request(`${config.publicOrigin}${req.originalUrl}`, {
    method: req.method,
    headers,
  })
}

async function sendWebResponse(
  res: Response,
  response: globalThis.Response,
): Promise<void> {
  res.status(response.status)
  response.headers.forEach((value, name) => {
    res.setHeader(name, value)
  })
  res.end(Buffer.from(await response.arrayBuffer()))
}

function rejectBatch(req: Request, res: Response, next: () => void): void {
  if (Array.isArray(req.body)) {
    res.status(400).json({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32600,
        message: "Invalid Request: batches are not supported",
      },
    })

    return
  }

  next()
}

function requestId(body: unknown): string | number | null {
  const id =
    typeof body === "object" && body !== null
      ? (body as { id?: unknown }).id
      : undefined

  return typeof id === "string" || typeof id === "number" ? id : null
}

export function createGatewayApp(config: GatewayConfig): Express {
  const app = express()
  app.disable("x-powered-by")
  app.get([...METADATA_PATHS], (_req, res) =>
    res.json(protectedResourceMetadata(config)),
  )
  app.get("/mcp", (_req, res) =>
    res.status(405).setHeader("Allow", "POST").end(),
  )
  app.delete("/mcp", (_req, res) =>
    res.status(405).setHeader("Allow", "POST").end(),
  )
  app.post(
    "/mcp",
    createOriginGuard(config),
    express.json({ limit: "256kb" }),
    rejectBatch,
    async (req, res) => {
      const bearer = extractBearer(req.headers.authorization)

      if (!bearer) {
        sendChallenge(res, config)

        return
      }

      const api = createApiClient(config, bearer)
      const method =
        typeof req.body === "object" && req.body !== null
          ? (req.body as { method?: unknown }).method
          : undefined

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

          res.status(503).json({
            jsonrpc: "2.0",
            id: requestId(req.body),
            error: { code: -32002, message: UNAVAILABLE_MESSAGE },
          })

          return
        }
      }

      const challengeState = { raised: false }
      const server = buildMcpServer({
        api,
        onChallenge: () => {
          challengeState.raised = true
        },
      })
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      })
      res.on("close", () => {
        void transport.close()
        void server.close()
      })
      await server.connect(transport)
      const response = await transport.handleRequest(
        toWebRequest(req, config),
        { parsedBody: req.body as unknown },
      )

      if (challengeState.raised) {
        sendChallenge(res, config)

        return
      }

      await sendWebResponse(res, response)
    },
  )
  // Express identifies error middleware by its four-argument signature.
  // eslint-disable-next-line max-params
  app.use((error: unknown, _req: Request, res: Response, _next: unknown) => {
    if (res.headersSent) {
      return
    }

    const type = (error as { type?: unknown } | null)?.type

    if (type === "entity.parse.failed") {
      res.status(400).json({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      })

      return
    }

    if (type === "entity.too.large") {
      res.status(413).json({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid Request: body too large" },
      })

      return
    }

    res.status(500).json({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32603, message: "Internal error" },
    })
  })

  return app
}
