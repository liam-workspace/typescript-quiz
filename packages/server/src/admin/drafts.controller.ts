import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Req, UseFilters, UseGuards } from "@nestjs/common"
import type { ValidationResult, VersionDetail } from "@pp/common"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import { AdminGuard } from "../auth/admin.guard.js"
import { AdminCredentialGuard } from "../auth/admin-credential.guard.js"
import { actorOf, type AdminRequest } from "./admin.controller.js"
import { DraftsService } from "./drafts.service.js"

@Controller("admin")
@UseGuards(AdminCredentialGuard, AdminGuard)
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

  @Patch("drafts/:versionId")
  patchSettings(@Param("versionId") id: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.patchSettings(id, body, actorOf(request))
  }

  @Post("drafts/:versionId/sections")
  @HttpCode(201)
  addSection(@Param("versionId") id: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.addSection(id, body, actorOf(request))
  }

  @Patch("drafts/:versionId/sections/:sectionId")
  updateSection(@Param("versionId") id: string, @Param("sectionId") sectionId: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.updateSection(id, sectionId, body, actorOf(request))
  }

  @Delete("drafts/:versionId/sections/:sectionId")
  removeSection(@Param("versionId") id: string, @Param("sectionId") sectionId: string, @Query() query: Record<string, unknown>, @Req() request: AdminRequest) {
    return this.drafts.removeSection(id, sectionId, query, actorOf(request))
  }

  @Post("drafts/:versionId/groups")
  @HttpCode(201)
  addGroup(@Param("versionId") id: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.addGroup(id, body, actorOf(request))
  }

  @Patch("drafts/:versionId/groups/:groupId")
  updateGroup(@Param("versionId") id: string, @Param("groupId") groupId: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.updateGroup(id, groupId, body, actorOf(request))
  }

  @Delete("drafts/:versionId/groups/:groupId")
  removeGroup(@Param("versionId") id: string, @Param("groupId") groupId: string, @Query() query: Record<string, unknown>, @Req() request: AdminRequest) {
    return this.drafts.removeGroup(id, groupId, query, actorOf(request))
  }

  @Post("drafts/:versionId/questions")
  @HttpCode(201)
  addQuestion(@Param("versionId") id: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.addQuestion(id, body, actorOf(request))
  }

  @Delete("drafts/:versionId/questions/:questionId")
  removeQuestion(@Param("versionId") id: string, @Param("questionId") questionId: string, @Query() query: Record<string, unknown>, @Req() request: AdminRequest) {
    return this.drafts.removeQuestion(id, questionId, query, actorOf(request))
  }

  @Put("drafts/:versionId/order")
  reorder(@Param("versionId") id: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.reorder(id, body, actorOf(request))
  }
}
