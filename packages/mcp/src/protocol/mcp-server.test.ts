import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { describe, expect, it, vi } from "vitest"
import { ApiError, type ApiClient } from "../api/client.js"
import { adminTools } from "./admin-tools.js"
import { adminWriteTools } from "./admin-write-tools.js"
import { learnerTools } from "./learner-tools.js"
import { mathTools } from "./math-tools.js"
import { allTools, buildMcpServer, toolDefinitions } from "./mcp-server.js"

const UUID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"

async function connect(
  get: ApiClient["get"],
  onChallenge = vi.fn(),
  send: ApiClient["send"] = vi.fn(),
) {
  const server = buildMcpServer({ api: { get, send }, onChallenge })
  const client = new Client({ name: "test", version: "1.0.0" })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()

  await Promise.all([server.connect(serverSide), client.connect(clientSide)])

  return { client, onChallenge }
}

function textOf(result: unknown): string {
  const { content } = result as { content: Array<{ text: string }> }

  return content[0].text
}

describe("admin MCP server", () => {
  it("lists the read tools first, then the write tools, and no student tool", () => {
    expect(
      toolDefinitions.slice(0, adminTools.length).map((tool) => tool.name),
    ).toEqual(adminTools.map((tool) => tool.name))
    expect(toolDefinitions).toHaveLength(
      adminTools.length +
        adminWriteTools.length +
        learnerTools.length +
        mathTools.length,
    )
    expect(
      toolDefinitions.slice(-mathTools.length).map((tool) => tool.name),
    ).toEqual(mathTools.map((tool) => tool.name))
    expect(allTools).toHaveLength(toolDefinitions.length)
    for (const student of [
      "list_published_tests",
      "get_test_details",
      "list_finished_attempts",
      "get_attempt_result",
      "get_attempt_review",
    ]) {
      expect(toolDefinitions.map((tool) => tool.name)).not.toContain(student)
    }
    for (const tool of toolDefinitions) {
      expect(typeof tool.annotations?.readOnlyHint, tool.name).toBe("boolean")
    }
  })

  it("tools/list does not contact the API", async () => {
    const get = vi.fn()
    const { client, onChallenge } = await connect(get)

    const listed = await client.listTools()

    expect(listed.tools).toHaveLength(toolDefinitions.length)
    expect(get).not.toHaveBeenCalled()
    expect(onChallenge).not.toHaveBeenCalled()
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
      client.callTool({ name: "drop_database", arguments: {} }),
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

  it("a bare 500 is a safe generic error", async () => {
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

  it.each([
    [401, 401],
    [403, 401],
    [401, 403],
  ])(
    "a %s on a call challenges when the token probe gets %s",
    async (status, probe) => {
      const get = vi
        .fn()
        .mockRejectedValueOnce(new ApiError(status))
        .mockRejectedValueOnce(new ApiError(probe))
      const { client, onChallenge } = await connect(get)

      const result = await client.callTool({
        name: "get_admin_overview",
        arguments: {},
      })

      expect(get).toHaveBeenLastCalledWith("/api/admin/me")
      expect(onChallenge).toHaveBeenCalledOnce()
      expect(textOf(result)).toBe("authentication required")
    },
  )

  it.each([
    ["the token still works", undefined, "permission denied for this user"],
    [
      "the probe gives no verdict",
      new ApiError(500),
      "could not verify access",
    ],
  ])(
    "a 403 on a call, when %s, does not challenge",
    async (_n, failure, text) => {
      const get = vi.fn().mockRejectedValueOnce(new ApiError(403))

      if (failure) {
        get.mockRejectedValueOnce(failure)
      } else {
        get.mockResolvedValueOnce({})
      }

      const { client, onChallenge } = await connect(get)
      const result = await client.callTool({
        name: "get_admin_overview",
        arguments: {},
      })

      expect(onChallenge).not.toHaveBeenCalled()
      expect(textOf(result)).toBe(text)
    },
  )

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

  it("sends a write through api.send with its method and body, and reads through api.get", async () => {
    const send = vi.fn().mockResolvedValue({ revision: 2 })
    const get = vi.fn().mockResolvedValue({ items: [] })
    const { client } = await connect(get, vi.fn(), send)
    const tool = adminWriteTools.find((t) => t.name === "create_quiz")!

    await client.callTool({ name: "list_quizzes", arguments: {} })
    expect(get).toHaveBeenCalledWith("/api/admin/tests")
    expect(send).not.toHaveBeenCalled()

    const result = await client.callTool({
      name: tool.name,
      arguments: tool.sampleArguments,
    })

    expect(send).toHaveBeenCalledWith(tool.requestFor(tool.sampleArguments))
    expect(textOf(result)).toBe('{"revision":2}')
  })

  it("surfaces a draft_changed problem with the current revision to Claude", async () => {
    const problem = {
      type: "draft_changed",
      title: "The draft changed since you read it.",
      revision: 5,
    }
    const tool = adminWriteTools.find((t) => t.name === "create_quiz")!
    const { client } = await connect(
      vi.fn(),
      vi.fn(),
      vi.fn().mockRejectedValue(new ApiError(409, problem)),
    )
    const result = await client.callTool({
      name: tool.name,
      arguments: tool.sampleArguments,
    })

    expect((result as { isError?: boolean }).isError).toBe(true)
    expect(JSON.parse(textOf(result))).toEqual({
      error: { status: 409, ...problem },
    })
  })

  it("a learner write goes through send with its body and never an actor", async () => {
    const send = vi
      .fn()
      .mockResolvedValue({ testId: UUID, visibility: "assigned" })
    const { client } = await connect(vi.fn(), vi.fn(), send)
    const ok = await client.callTool({
      name: "set_quiz_visibility",
      arguments: { testId: UUID, visibility: "assigned" },
    })

    expect(send).toHaveBeenCalledWith({
      method: "PUT",
      path: `/api/admin/tests/${UUID}/visibility`,
      body: { visibility: "assigned" },
    })
    expect(textOf(ok)).toBe(`{"testId":"${UUID}","visibility":"assigned"}`)

    const withActor = await client.callTool({
      name: "update_learner",
      arguments: { learnerId: UUID, disabled: true, actor: "someone" },
    })

    expect((withActor as { isError?: boolean }).isError).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it.each([
    [
      "update_learner",
      { learnerId: UUID, disabled: true },
      409,
      "cannot_disable_self",
    ],
    [
      "assign_quiz",
      { testId: UUID, learnerId: UUID, dueDate: null },
      409,
      "assignment_conflict",
    ],
    [
      "assign_quiz",
      { testId: UUID, learnerId: UUID, dueDate: null },
      404,
      "learner_not_found",
    ],
    [
      "set_quiz_visibility",
      { testId: UUID, visibility: "assigned" },
      404,
      "test_not_found",
    ],
    [
      "unassign_quiz",
      { testId: UUID, learnerId: UUID },
      404,
      "assignment_not_found",
    ],
  ])(
    "%s: a refusal reaches Claude as a problem (%#)",
    async (...[name, args, status, type]) => {
      const problem = { type, title: "Refused." }
      const { client } = await connect(
        vi.fn(),
        vi.fn(),
        vi.fn().mockRejectedValue(new ApiError(status, problem)),
      )
      const res = await client.callTool({ name, arguments: args })

      expect((res as { isError?: boolean }).isError).toBe(true)
      expect(JSON.parse(textOf(res))).toEqual({ error: { status, ...problem } })
    },
  )

  it("invalid learner arguments never reach the API", async () => {
    const send = vi.fn()
    const get = vi.fn()
    const { client } = await connect(get, vi.fn(), send)
    const res = await client.callTool({
      name: "assign_quiz",
      arguments: { testId: UUID, learnerId: UUID, dueDate: "2026-02-30" },
    })

    expect((res as { isError?: boolean }).isError).toBe(true)
    expect(textOf(res)).toBe("Invalid tool arguments: dueDate.")
    expect(send).not.toHaveBeenCalled()
    expect(get).not.toHaveBeenCalled()
  })
})
