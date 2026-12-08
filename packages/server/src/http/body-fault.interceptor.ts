import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common"
import type { Observable } from "rxjs"
import type { CapturedRequest } from "./raw-body-json.middleware.js"

/**
 * Raises the body fault the raw-body middleware parked on the request.
 *
 * The middleware runs before routing, so before any guard. Throwing there
 * made FailedWriteCaptureFilter write a failed_write row for any caller,
 * signed in or not. An interceptor runs after every guard, so a caller a
 * guard refuses gets its 401/403 and no row; an admitted caller still gets
 * the 413/400 with `capturedAs`. Registered as APP_INTERCEPTOR in
 * AppModule; a module that uses the middleware without it would let an
 * unreadable body through as `{}`.
 */
@Injectable()
export class BodyFaultInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<CapturedRequest>()

    if (req.bodyFault) {
      throw req.bodyFault
    }

    return next.handle()
  }
}
