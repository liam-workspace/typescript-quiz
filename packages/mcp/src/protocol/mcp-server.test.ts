import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { describe, expect, it, vi } from "vitest"
import { ApiError, type ApiClient } from "../api/client.js"
import { adminTools } from "./admin-tools.js"
import {
  buildMcpServer,
  NOT_ADMIN_MESSAGE,
  toolDefinitions,
} from "./mcp-server.js"

const UUID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"

async function connect(get: ApiClient["get"], onChallenge = vi.fn()) {
  const server = buildMcpServer({ api: { get, send: vi.fn() }, onChallenge })
  const client = new Client({ name: "test", version: "1.0.0" })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()

  await Promise.all([server.connect(serverSide), client.connect(clientSide)])

  return { client, onChallenge }
}

function textOf(result: unknown): string {
  const { content } = (result as { content: Array<{ text: string }> })

  return content[0].text
}

describe("admin MCP server", () => {
  it("lists exactly the nine admin tools and no student tool", () => {
    expect(toolDefinitions.map((tool) => tool.name)).toEqual(
      adminTools.map((tool) => tool.name),
    )
    for (const student of [
      "list_published_tests",
      "get_test_details",
      "list_finished_attempts",
      "get_attempt_result",
      "get_attempt_review",
    ]) {
      expect(toolDefinitions.map((tool) => tool.name)).not.toContain(student)
    }
    expect(
      toolDefinitions.every((tool) => tool.annotations?.readOnlyHint === true),
    ).toBe(true)
  })

  it("tools/list probes GET /api/admin/me and then lists the tools", async () => {
    const get = vi.fn().mockResolvedValue({ subject: "s" })
    const { client } = await connect(get)

    const listed = await client.listTools()

    expect(get).toHaveBeenCalledWith("/api/admin/me")
    expect(listed.tools).toHaveLength(9)
  })

  it("tools/list on a 403 says the account is not a quiz admin", async () => {
    const { client } = await connect(
      vi.fn().mockRejectedValue(new ApiError(403)),
    )

    await expect(client.listTools()).rejects.toThrow(NOT_ADMIN_MESSAGE)
  })

  it("tools/list on a 401 raises the OAuth challenge", async () => {
    const { client, onChallenge } = await connect(
      vi.fn().mockRejectedValue(new ApiError(401)),
    )

    await expect(client.listTools()).rejects.toThrow()
    expect(onChallenge).toHaveBeenCalledOnce()
  })

  it("a call goes to exactly the mapped endpoint", async () => {
    const get = vi.fn().mockResolvedValue({ items: [] })
    const { client } = await connect(get)

    const result = await client.callTool({
      name: "list_quizzes",
      arguments: { limit: 5, status: "draft" },
    })

    expect(get).toHaveBeenCalledWith("/api/admin/tests?limit=5&status=draft")
    expect(textOf(result)).toBe('{"items":[]}')
  })

  it("an unknown tool and unknown arguments never reach the API", async () => {
    const get = vi.fn()
    const { client } = await connect(get)

    await expect(
      client.callTool({ name: "delete_quiz", arguments: {} }),
    ).rejects.toThrow("Unknown tool.")
    const result = await client.callTool({
      name: "get_quiz",
      arguments: { testId: "../me" },
    })

    expect((result as { isError?: boolean }).isError).toBe(true)
    expect(textOf(result)).toContain("testId")
    expect(get).not.toHaveBeenCalled()
  })

  it("surfaces an API problem's type, title and violations to Claude, with no token", async () => {
    const problem = {
      type: "validation_failed",
      title: "Content validation failed; the version stays a draft.",
      violations: [{ rule: "too_few_choices", detail: "Q1 has 1 choice" }],
    }
    const { client } = await connect(
      vi.fn().mockRejectedValue(new ApiError(422, problem)),
    )

    const result = await client.callTool({
      name: "export_quiz",
      arguments: { testId: UUID },
    })

    expect((result as { isError?: boolean }).isError).toBe(true)
    expect(JSON.parse(textOf(result))).toEqual({
      error: { status: 422, ...problem },
    })
  })

  it("a 403 on a call is the not-a-quiz-admin message; a bare 500 is a safe generic error", async () => {
    const forbidden = await connect(
      vi.fn().mockRejectedValue(new ApiError(403)),
    )
    expect(
      textOf(
        await forbidden.client.callTool({
          name: "get_admin_overview",
          arguments: {},
        }),
      ),
    ).toContain(NOT_ADMIN_MESSAGE)

    const broken = await connect(vi.fn().mockRejectedValue(new ApiError(500)))
    expect(
      textOf(
        await broken.client.callTool({
          name: "get_admin_overview",
          arguments: {},
        }),
      ),
    ).toBe("The API refused the request (500).")

    const crashed = await connect(
      vi
        .fn()
        .mockRejectedValue(
          new Error("connect ECONNREFUSED 10.0.0.1:3000 Bearer abc.def.ghi"),
        ),
    )
    expect(
      textOf(
        await crashed.client.callTool({
          name: "get_admin_overview",
          arguments: {},
        }),
      ),
    ).toBe("The requested information is unavailable.")
  })

  it("a 401 on a call raises the challenge and asks to re-authorize", async () => {
    const { client, onChallenge } = await connect(
      vi.fn().mockRejectedValue(new ApiError(401)),
    )

    const result = await client.callTool({
      name: "get_admin_overview",
      arguments: {},
    })

    expect(onChallenge).toHaveBeenCalledOnce()
    expect(textOf(result)).toBe("Re-authorization required.")
  })

  it("keeps the response size guard", async () => {
    const { client } = await connect(
      vi.fn().mockResolvedValue({ big: "x".repeat(600_000) }),
    )

    const result = await client.callTool({
      name: "get_admin_overview",
      arguments: {},
    })

    expect((result as { isError?: boolean }).isError).toBe(true)
    expect(textOf(result)).toBe("Tool result is too large.")
  })
})
