import { Controller, Get } from "@nestjs/common"
import { PublicRoute } from "../auth/public-route.decorator.js"

@PublicRoute("container health check")
@Controller("health")
export class HealthController {
  @Get()
  check(): { status: string } {
    return { status: "ok" }
  }
}
