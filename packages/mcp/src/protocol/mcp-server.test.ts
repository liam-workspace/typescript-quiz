import { describe, expect, it, vi } from "vitest"
import { buildMcpServer, toolDefinitions } from "./mcp-server.js"

describe("MCP read tools", () => {
  it("defines only the five safe student read tools", () => {
    expect(toolDefinitions.map((tool) => tool.name)).toEqual([
      "list_published_tests",
      "get_test_details",
      "list_finished_attempts",
      "get_attempt_result",
      "get_attempt_review",
    ])
    expect(
      toolDefinitions.every((tool) => tool.annotations?.readOnlyHint),
    ).toBe(true)
  })

  it("builds a server without accepting generic API access", () => {
    const server = buildMcpServer({
      api: { get: vi.fn() },
      onChallenge: vi.fn(),
    })
    expect(server).toBeDefined()
  })
})
