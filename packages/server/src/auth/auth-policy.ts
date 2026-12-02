import type { Environment } from "@liam-workspace/node-config"

export type TokenCheckMode = "report" | "enforce"

/** Where the quiz MCP gateway is served; its tokens carry this as `aud`. */
export const MCP_AUDIENCE = "https://quiz.icovn.me/mcp"

export interface AuthPolicy {
  /** `iss` must equal this exactly. */
  readonly issuer: string
  /** `report` logs a refusal the four claim checks would make; `enforce` refuses. */
  readonly tokenChecks: TokenCheckMode
  readonly studentClientIds: readonly string[]
  readonly adminClientIds: readonly string[]
  /** A token's `aud` must contain at least one of these. */
  readonly audiences: readonly string[]
  /** The app whose `rolesByApp` entry holds the student and admin roles. */
  readonly accessAppId: string
  readonly studentRole: string
  readonly adminRole: string
}

function text(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? ""

  return trimmed.length > 0 ? trimmed : fallback
}

/**
 * Compose hands the container EMPTY strings for unset variables, so a blank
 * list counts as unset instead of becoming "no client is allowed".
 */
function list(
  value: string | undefined,
  fallback: readonly string[],
): readonly string[] {
  const items = (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)

  return items.length > 0 ? items : fallback
}

export function loadAuthPolicy(env: Environment): AuthPolicy {
  const issuer = env.AUTH_ISSUER?.trim() ?? ""

  if (issuer.length === 0) {
    throw new Error("AUTH_ISSUER is required")
  }

  const mode = text(env.TOKEN_CHECKS, "enforce")

  if (mode !== "report" && mode !== "enforce") {
    throw new Error('TOKEN_CHECKS must be "report" or "enforce"')
  }

  return Object.freeze({
    issuer,
    tokenChecks: mode,
    studentClientIds: list(env.STUDENT_CLIENT_IDS, ["quiz-web"]),
    adminClientIds: list(env.ADMIN_CLIENT_IDS, [
      "quiz-admin-web",
      "quiz-admin-mcp",
    ]),
    audiences: list(env.TOKEN_AUDIENCES, [issuer, MCP_AUDIENCE]),
    // Non-secret: which client_id's grant in the issuer's `rolesByApp` claim
    // controls access. Defaults to this app's own client id at auth.icovn.me.
    accessAppId: text(env.ACCESS_APP_ID, "quiz-web"),
    // Non-secret: the role a user must hold under `accessAppId` to use the
    // learner app. Defaults to the role already granted there today.
    studentRole: text(env.ACCESS_ROLE, "student"),
    adminRole: text(env.ADMIN_ROLE, "admin"),
  })
}
