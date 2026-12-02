import { exportJWK, generateKeyPair, SignJWT } from "jose"

/** The `iss` and default `aud` every harness token carries; `app.ts` sets AUTH_ISSUER to it. */
export const TEST_ISSUER = "https://auth.test"

/**
 * Mirrors config.ts's defaults (`accessAppId: "quiz-web"`, `studentRole:
 * "student"`) so a `mint()` call with no `rolesByApp` override already carries
 * the grant every learner route requires.
 */
const DEFAULT_ROLES_BY_APP: Record<string, string[]> = {
  "quiz-web": ["student"],
}

export interface MintOptions {
  sub: string
  email: string
  /** The global admin claim (`payload.isAdmin`). */
  isAdmin?: boolean
  /**
   * Issuer `roles` claim as the app receives it: a map keyed by client_id
   * (parsed into `claims.rolesByApp`). Override with `{}` to exercise the
   * "no role" path.
   */
  rolesByApp?: Record<string, string[]>
  /**
   * The signing client (`client_id`). Defaults to `quiz-admin-web` for an
   * `isAdmin` token (the common use is calling /api/admin/*) and `quiz-web`
   * otherwise. A test that sends an admin token to a STUDENT route passes
   * `clientId: "quiz-web"`. `null` omits the claim.
   */
  clientId?: string | null
  issuer?: string
  /** `null` omits `aud`. */
  audience?: string | string[] | null
  /** A jose time spec ("5m"), epoch seconds, or `null` to omit `exp`. */
  expiresAt?: string | number | null
  /** Adds `type: "service_account"`. */
  serviceAccount?: boolean
}

export interface TokenFactory {
  readonly fetchFn: typeof fetch
  mint(options: MintOptions): Promise<string>
}

export async function createTokenFactory(): Promise<TokenFactory> {
  const { publicKey, privateKey } = await generateKeyPair("RS256", {
    extractable: true,
  })
  const jwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "RS256" }

  const fetchFn = (() =>
    Promise.resolve(
      new Response(JSON.stringify({ keys: [jwk] }), {
        headers: { "content-type": "application/json" },
      }),
    )) as unknown as typeof fetch

  return {
    fetchFn,
    mint({
      sub,
      email,
      isAdmin = false,
      rolesByApp = DEFAULT_ROLES_BY_APP,
      clientId = isAdmin ? "quiz-admin-web" : "quiz-web",
      issuer = TEST_ISSUER,
      audience = TEST_ISSUER,
      expiresAt = "5m",
      serviceAccount = false,
    }) {
      // `roles` carries the app-scoped map (-> `claims.rolesByApp`), so
      // `isAdmin` is signalled through the separate top-level `isAdmin`
      // claim node-auth-server's parser also honours.
      const jwt = new SignJWT({
        email,
        roles: rolesByApp,
        isAdmin,
        ...(clientId === null ? {} : { client_id: clientId }),
        ...(serviceAccount ? { type: "service_account" } : {}),
      })
        .setProtectedHeader({ alg: "RS256", kid: "test-key" })
        .setSubject(sub)
        .setIssuedAt()
        .setIssuer(issuer)

      if (audience !== null) {
        jwt.setAudience(audience)
      }

      if (expiresAt !== null) {
        jwt.setExpirationTime(expiresAt)
      }

      return jwt.sign(privateKey)
    },
  }
}
