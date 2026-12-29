export type AdminMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

export interface AdminCall {
  readonly method: AdminMethod
  readonly path: string
  readonly body?: unknown
}

export interface ApiClient {
  get(path: string): Promise<unknown>
  send(call: AdminCall): Promise<unknown>
}

export interface ProblemSummary {
  readonly type: string
  readonly title: string
  readonly violations?: ReadonlyArray<{
    rule: string
    detail: string
    questionId?: string
    sectionId?: string
  }>
  readonly issues?: ReadonlyArray<{ path: string; message: string }>
  readonly revision?: number
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: ProblemSummary | null = null,
    /** The `Retry-After` of a 429, when the API sent one. */
    readonly retryAfterSeconds?: number,
  ) {
    super(`API request failed with ${status}`)
  }
}

interface ApiConfig {
  readonly apiBaseUrl: string
  readonly apiTimeoutMs: number
}

const MAX_TEXT = 300
const MAX_ITEMS = 50
const MAX_BODY_CHARS = 65_536
const METHODS: readonly string[] = ["GET", "POST", "PUT", "PATCH", "DELETE"]
const MAX_BODY_CHARS_OUT = 262_144
const ADMIN_PREFIX = "/api/admin/"
const PLACEHOLDER_ORIGIN = "http://gateway.invalid"

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value.slice(0, MAX_TEXT) : undefined
}

function summarizeViolation(
  value: unknown,
): Array<NonNullable<ProblemSummary["violations"]>[number]> {
  const record =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {}
  const rule = text(record.rule)
  const detail = text(record.detail)

  if (!rule || !detail) {
    return []
  }

  const questionId = text(record.questionId)
  const sectionId = text(record.sectionId)

  return [
    {
      rule,
      detail,
      ...(questionId ? { questionId } : {}),
      ...(sectionId ? { sectionId } : {}),
    },
  ]
}

function summarizeIssue(
  value: unknown,
): Array<NonNullable<ProblemSummary["issues"]>[number]> {
  const record =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {}
  const message = text(record.message)

  if (!message) {
    return []
  }

  const path = Array.isArray(record.path)
    ? record.path
        .filter((part) => typeof part === "string" || typeof part === "number")
        .join(".")
    : ""

  return [{ path: path.slice(0, MAX_TEXT), message }]
}

/**
 * Reduces an API problem body to what Claude needs to fix a request: the
 * problem type and title, the publication violations and the validation
 * issues. Every other field is dropped and every string and list is capped,
 * so a body can never carry a token or a stack trace through to the model.
 */
export function summarizeProblem(body: unknown): ProblemSummary | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null
  }

  const record = body as Record<string, unknown>
  const type = text(record.type)
  const title = text(record.title)

  if (!type || !title) {
    return null
  }

  const violations = Array.isArray(record.violations)
    ? record.violations.slice(0, MAX_ITEMS).flatMap(summarizeViolation)
    : []
  const issues = Array.isArray(record.issues)
    ? record.issues.slice(0, MAX_ITEMS).flatMap(summarizeIssue)
    : []

  return {
    type,
    title,
    ...(violations.length > 0 ? { violations } : {}),
    ...(issues.length > 0 ? { issues } : {}),
    ...(Number.isInteger(record.revision)
      ? { revision: record.revision as number }
      : {}),
  }
}

async function readCapped(response: Response): Promise<string | null> {
  const reader = response.body?.getReader()

  if (!reader) {
    return null
  }

  const decoder = new TextDecoder()
  let raw = ""

  try {
    for (;;) {
      // Chunks must be read in order, so the await in the loop is deliberate.
      // eslint-disable-next-line no-await-in-loop
      const { done, value } = await reader.read()

      if (done) {
        return raw
      }

      raw += decoder.decode(value, { stream: true })

      if (raw.length > MAX_BODY_CHARS) {
        // Truncated JSON cannot parse, so an oversized body yields no summary.
        return null
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

async function readProblem(response: Response): Promise<ProblemSummary | null> {
  try {
    const raw = await readCapped(response)

    return raw === null ? null : summarizeProblem(JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

function parseAgainstPlaceholder(path: string): URL {
  try {
    return new URL(path, PLACEHOLDER_ORIGIN)
  } catch {
    throw new Error("MCP API path is not allowlisted")
  }
}

/**
 * The only paths the gateway may call. The URL parser resolves `..`, `%2e%2e`
 * and a leading `//` first, so the check runs on what `fetch` would really
 * request, not on the string a caller typed.
 */
function adminTarget(path: string): string {
  const url = parseAgainstPlaceholder(path)

  // Backslashes and control characters are read differently by the URL parser
  // and by the API's router; refuse them anywhere. Encoded separators are
  // refused in the path only: in a query value (a search for "TCP/IP") they
  // are ordinary data.
  const pathOnly = path.split(/[?#]/, 1)[0] ?? ""

  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(path) || /%2f|%5c|%00/i.test(pathOnly)) {
    throw new Error("MCP API path is not allowlisted")
  }

  if (
    !path.startsWith("/") ||
    url.origin !== PLACEHOLDER_ORIGIN ||
    !url.pathname.startsWith(ADMIN_PREFIX)
  ) {
    throw new Error("MCP API path is not allowlisted")
  }

  const dotSegment = url.pathname
    .split("/")
    .some((segment) => segment === "." || segment === "..")

  if (dotSegment) {
    throw new Error("MCP API path is not allowlisted")
  }

  return `${url.pathname}${url.search}`
}

export function createApiClient(
  config: ApiConfig,
  token: string,
  fetchFn: typeof fetch = globalThis.fetch,
): ApiClient {
  async function send(call: AdminCall): Promise<unknown> {
    if (!METHODS.includes(call.method)) {
      throw new Error("MCP API path is not allowlisted")
    }

    const target = adminTarget(call.path)
    const payload =
      call.body === undefined ? undefined : JSON.stringify(call.body)

    if (payload !== undefined && payload.length > MAX_BODY_CHARS_OUT) {
      throw new Error("MCP request body is too large")
    }

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), config.apiTimeoutMs)

    try {
      const response = await fetchFn(`${config.apiBaseUrl}${target}`, {
        method: call.method,
        headers: {
          // The API reads `X-Api-Key` as a personal API token only, so no
          // OAuth JWT can get in through the gateway.
          "X-Api-Key": token,
          ...(payload === undefined
            ? {}
            : { "Content-Type": "application/json" }),
        },
        ...(payload === undefined ? {} : { body: payload }),
        redirect: "error",
        signal: controller.signal,
      })

      if (!response.ok) {
        const retryAfter = Number(response.headers.get("retry-after"))

        throw new ApiError(
          response.status,
          await readProblem(response),
          Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter
            : undefined,
        )
      }

      return await response.json()
    } finally {
      clearTimeout(timeout)
    }
  }

  return { send, get: (path: string) => send({ method: "GET", path }) }
}
