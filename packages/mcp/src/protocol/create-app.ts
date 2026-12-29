import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import express, {
  type ErrorRequestHandler,
  type Express,
  type Request,
  type RequestHandler,
  type Response,
} from "express"
import type { GatewayConfig } from "../config.js"
import { ApiError, createApiClient, type ApiClient } from "../api/client.js"
import {
  extractToken,
  hostOriginGuard,
  rpcErrorBody,
  sendChallenge,
} from "./guards.js"
import { buildMcpServer } from "./mcp-server.js"

const CREDENTIAL_HEADERS = ["authorization", "x-api-key"]

/** Removes credentials from both the parsed and the raw header views. */
function stripCredentials(req: Request): void {
  delete req.headers.authorization
  delete req.headers["x-api-key"]

  const raw = req.rawHeaders

  for (let i = raw.length - 2; i >= 0; i -= 2) {
    if (CREDENTIAL_HEADERS.includes(raw[i].toLowerCase())) {
      raw.splice(i, 2)
    }
  }
}

function toWebRequest(req: Request, config: GatewayConfig): globalThis.Request {
  const headers = new Headers()

  for (const [name, value] of Object.entries(req.headers)) {
    if (name !== "cookie" && value !== undefined) {
      headers.set(name, Array.isArray(value) ? value.join(", ") : value)
    }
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
  const body = Buffer.from(await response.arrayBuffer())

  res.status(response.status)
  response.headers.forEach((value, name) => {
    res.setHeader(name, value)
  })
  res.end(body)
}

/**
 * `initialize` reaches no API endpoint otherwise, so the token is proven here.
 * Answers the response itself and returns `false` when the session must not open.
 */
async function proveToken(api: ApiClient, res: Response): Promise<boolean> {
  try {
    await api.get("/api/admin/me")

    return true
  } catch (error) {
    const status = error instanceof ApiError ? error.status : undefined

    if (status === 401 || status === 403) {
      sendChallenge(res)
    } else if (status === 429) {
      res
        .status(429)
        .setHeader(
          "Retry-After",
          String(Math.ceil((error as ApiError).retryAfterSeconds ?? 60)),
        )
        .json(rpcErrorBody(-32000, "Rate limited by the quiz API, retry later"))
    } else {
      res.status(502).json(rpcErrorBody(-32000, "Quiz API unavailable"))
    }

    return false
  }
}

const methodCheck: RequestHandler = (req, res, next) => {
  if (req.method === "POST") {
    next()

    return
  }

  res
    .status(405)
    .setHeader("Allow", "POST")
    .json(rpcErrorBody(-32600, "Method not allowed"))
}

const tokenCheck: RequestHandler = (req, res, next) => {
  const result = extractToken(req.headers)

  if ("token" in result) {
    res.locals.token = result.token
    next()
  } else if (result.error === "conflict") {
    res.status(400).json(rpcErrorBody(-32600, "Conflicting credentials"))
  } else {
    sendChallenge(res)
  }
}

const batchCheck: RequestHandler = (req, res, next) => {
  if (Array.isArray(req.body)) {
    res
      .status(400)
      .json(rpcErrorBody(-32600, "Invalid Request: batches are not supported"))
  } else if (typeof req.body !== "object" || req.body === null) {
    res.status(400).json(rpcErrorBody(-32700, "Parse error"))
  } else {
    next()
  }
}

// Express identifies error middleware by its four-argument signature.
// eslint-disable-next-line max-params
const onError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error)

    return
  }

  const { type, status } = (error ?? {}) as { type?: unknown; status?: unknown }

  if (type === "entity.too.large") {
    res
      .status(413)
      .json(rpcErrorBody(-32600, "Invalid Request: body too large"))
  } else if (type === "entity.parse.failed") {
    res.status(400).json(rpcErrorBody(-32700, "Parse error"))
  } else if (typeof status === "number" && status >= 400 && status < 500) {
    // Other body-parser refusals, such as an unsupported encoding.
    res.status(status).json(rpcErrorBody(-32600, "Invalid Request"))
  } else {
    res.status(500).json(rpcErrorBody(-32603, "Internal error"))
  }
}

/**
 * The gateway forwards the caller's personal API token to the API, keeps no
 * state between requests, and never logs it.
 */
export function createGatewayApp(config: GatewayConfig): Express {
  const app = express()
  app.disable("x-powered-by")

  const run: RequestHandler = async (req, res) => {
    const api = createApiClient(config, res.locals.token as string)
    stripCredentials(req)

    if (
      (req.body as { method?: unknown }).method === "initialize" &&
      !(await proveToken(api, res))
    ) {
      return
    }

    const challenge = { raised: false }
    const server = buildMcpServer({
      api,
      onChallenge: () => {
        challenge.raised = true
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
    const response = await transport.handleRequest(toWebRequest(req, config), {
      parsedBody: req.body as unknown,
    })

    if (challenge.raised) {
      sendChallenge(res)

      return
    }

    await sendWebResponse(res, response)
  }

  app.all(
    "/mcp",
    hostOriginGuard(config),
    methodCheck,
    tokenCheck,
    express.json({ limit: "256kb", type: () => true, inflate: false }),
    batchCheck,
    run,
  )
  app.use((_req, res) => {
    res.status(404).json({ error: "not_found" })
  })
  app.use(onError)

  return app
}
