import { SetMetadata } from "@nestjs/common"

export const PUBLIC_ROUTE = "quiz:public-route"

/**
 * Declares that a controller or handler is deliberately served without a
 * bearer-token guard, and why. The route inventory test treats this as a
 * guard decision; a route with neither this nor Student/AdminGuard fails it.
 */
export const PublicRoute = (reason: string) => SetMetadata(PUBLIC_ROUTE, reason)
