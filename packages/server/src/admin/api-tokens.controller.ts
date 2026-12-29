import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
  UseFilters,
  UseGuards,
} from "@nestjs/common"
import type { ApiTokenCreated, ApiTokenList } from "@pp/common"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import { AdminWebGuard } from "../auth/admin-web.guard.js"
import { JwksGuard } from "../auth/jwks.guard.js"
import { actorOf, type AdminRequest } from "./admin.controller.js"
import { ApiTokensService } from "./api-tokens.service.js"

/**
 * A signed-in admin's own API tokens. `JwksGuard`, not
 * `AdminCredentialGuard`: an API token must never mint or revoke tokens.
 */
@Controller("admin/api-tokens")
@UseGuards(JwksGuard, AdminWebGuard)
@UseFilters(ProblemExceptionFilter)
export class ApiTokensController {
  constructor(private readonly tokens: ApiTokensService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@Req() request: AdminRequest): Promise<ApiTokenList> {
    return this.tokens.list(actorOf(request))
  }

  @Post()
  @HttpCode(201)
  @Header("Cache-Control", "no-store")
  create(
    @Body() body: unknown,
    @Req() request: AdminRequest,
  ): Promise<ApiTokenCreated> {
    return this.tokens.create(body, actorOf(request))
  }

  @Delete(":id")
  @HttpCode(204)
  revoke(@Param("id") id: string, @Req() request: AdminRequest): Promise<void> {
    return this.tokens.revoke(id, actorOf(request))
  }
}
