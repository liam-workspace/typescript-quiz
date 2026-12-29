import type { JwtClaims } from "@liam-workspace/node-auth-server"
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseFilters,
  UseGuards,
} from "@nestjs/common"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import { actorOf } from "../admin/admin.controller.js"
import { AdminGuard } from "../auth/admin.guard.js"
import { AdminCredentialGuard } from "../auth/admin-credential.guard.js"
import { MathGenerationService } from "./math-generation.service.js"

interface AdminRequest {
  claims: JwtClaims & { sub: string }
}

@Controller("admin/math")
@UseGuards(AdminCredentialGuard, AdminGuard)
@UseFilters(ProblemExceptionFilter)
export class MathGenerationController {
  constructor(
    @Inject(MathGenerationService)
    private readonly generation: MathGenerationService,
  ) {}

  @Post("generation-requests")
  @HttpCode(202)
  create(@Body() body: unknown, @Req() request: AdminRequest) {
    return this.generation.createRequest(body, actorOf(request))
  }

  @Get("generation-requests")
  requests(@Query() query: Record<string, unknown>) {
    return this.generation.requests(query)
  }

  @Get("generation-requests/:id/candidates")
  candidates(@Param("id") id: string) {
    return this.generation.candidates(id)
  }

  @Get("candidates")
  @Header("Cache-Control", "no-store")
  candidatePage(@Query() query: Record<string, unknown>) {
    return this.generation.candidatePage(query)
  }

  @Get("candidates/:id")
  @Header("Cache-Control", "no-store")
  detail(
    @Param("id") id: string,
    @Query() query: Record<string, unknown>,
    @Req() request: AdminRequest,
  ) {
    return this.generation.detail(id, query, actorOf(request))
  }

  @Patch("candidates/:id/review")
  @Header("Cache-Control", "no-store")
  review(
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: AdminRequest,
  ) {
    return this.generation.review(id, body, actorOf(request))
  }
}
