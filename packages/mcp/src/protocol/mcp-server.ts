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
import { adminWriteTools } from "./admin-write-tools.js"
import { learnerTools } from "./learner-tools.js"
import { mathTools } from "./math-tools.js"

/** What `tools/list` advertises: the registry minus the internal path mapping. */
export const allTools = [
  ...adminTools,
  ...adminWriteTools,
  ...learnerTools,
  ...mathTools,
]

export const toolDefinitions = allTools.map(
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

/** 401 or 403 on a call: ask the API whether the token itself is still good. */
async function probeRefusal(scope: McpServerScope) {
  try {
    await scope.api.get("/api/admin/me")
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.status === 401 || error.status === 403)
    ) {
      scope.onChallenge()

      return textResult("authentication required", true)
    }

    return textResult("could not verify access", true)
  }

  return textResult("permission denied for this user", true)
}

const MAX_RESULT_CHARS = 500_000

function textResult(value: unknown, isError = false) {
  const text = typeof value === "string" ? value : JSON.stringify(value)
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

  // `tools/list` does not contact the API: the token is proven on
  // `initialize` and by every call.
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: toolDefinitions,
  }))

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = allTools.find(({ name }) => name === request.params.name)

    if (!tool) {
      throw new McpError(ErrorCode.InvalidParams, "Unknown tool.")
    }

    try {
      const call = tool.requestFor(request.params.arguments ?? {})

      return textResult(
        call.method === "GET"
          ? await scope.api.get(call.path)
          : await scope.api.send(call),
      )
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.status === 401 || error.status === 403)
      ) {
        return probeRefusal(scope)
      }

      if (error instanceof z.ZodError) {
        return textResult(describeInvalidArguments(error), true)
      }

      if (error instanceof ApiError && error.problem) {
        return textResult(
          { error: { status: error.status, ...error.problem } },
          true,
        )
      }

      if (error instanceof ApiError) {
        return textResult(
          `The API refused the request (${error.status}).`,
          true,
        )
      }

      return textResult("The requested information is unavailable.", true)
    }
  })

  return server
}
