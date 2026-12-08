import { Global, Module } from "@nestjs/common"
import { createJwksVerifier } from "@liam-workspace/node-auth-server"
import { nodeEnvironment } from "@liam-workspace/node-config"
import { loadServerConfig } from "../config.js"
import { loadAuthPolicy } from "./auth-policy.js"
import { AUTH_POLICY, JWKS_VERIFIER } from "./tokens.js"

@Global()
@Module({
  providers: [
    {
      provide: JWKS_VERIFIER,
      useFactory: () =>
        createJwksVerifier({ jwksUrl: loadServerConfig().jwksUrl }),
    },
    {
      // Only the auth variables, so a module test that imports AuthModule
      // does not also need DATABASE_URL and the media secret.
      provide: AUTH_POLICY,
      useFactory: () => loadAuthPolicy(nodeEnvironment()),
    },
  ],
  exports: [JWKS_VERIFIER, AUTH_POLICY],
})
export class AuthModule {}
