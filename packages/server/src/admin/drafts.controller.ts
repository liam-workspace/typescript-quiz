import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req, UseFilters, UseGuards } from "@nestjs/common"
import type { ValidationResult, VersionDetail } from "@pp/common"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import { AdminGuard } from "../auth/admin.guard.js"
import { JwksGuard } from "../auth/jwks.guard.js"
import { actorOf, type AdminRequest } from "./admin.controller.js"
import { DraftsService } from "./drafts.service.js"

@Controller("admin")
@UseGuards(JwksGuard, AdminGuard)
@UseFilters(ProblemExceptionFilter)
export class DraftsController {
  constructor(private readonly drafts: DraftsService) {}

  @Post("tests")
  @HttpCode(201)
  create(@Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.createQuiz(body, actorOf(request))
  }

  @Post("tests/:testId/draft")
  @HttpCode(201)
  revise(@Param("testId") testId: string, @Req() request: AdminRequest) {
    return this.drafts.reviseQuiz(testId, actorOf(request))
  }

  @Delete("tests/:testId/draft")
  deleteDraft(@Param("testId") testId: string, @Query() query: Record<string, unknown>, @Req() request: AdminRequest) {
    return this.drafts.deleteDraft(testId, query, actorOf(request))
  }

  @Delete("tests/:testId")
  deleteQuiz(@Param("testId") testId: string, @Req() request: AdminRequest) {
    return this.drafts.deleteQuiz(testId, actorOf(request))
  }

  @Put("tests/:testId/archive")
  archive(@Param("testId") testId: string, @Req() request: AdminRequest) {
    return this.drafts.setArchived(testId, true, actorOf(request))
  }

  @Delete("tests/:testId/archive")
  unarchive(@Param("testId") testId: string, @Req() request: AdminRequest) {
    return this.drafts.setArchived(testId, false, actorOf(request))
  }

  @Get("versions/:versionId")
  version(@Param("versionId") versionId: string): Promise<VersionDetail> {
    return this.drafts.version(versionId)
  }

  @Get("drafts/:versionId/validation")
  validation(@Param("versionId") versionId: string): Promise<ValidationResult> {
    return this.drafts.validation(versionId)
  }
}
