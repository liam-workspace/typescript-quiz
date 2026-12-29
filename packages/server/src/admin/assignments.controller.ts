import { Body, Controller, Delete, Get, Header, Param, Put, Req, UseFilters, UseGuards } from "@nestjs/common"
import type { AdminTestAccess } from "@pp/common"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import { AdminGuard } from "../auth/admin.guard.js"
import { AdminCredentialGuard } from "../auth/admin-credential.guard.js"
import { actorOf, type AdminRequest } from "./admin.controller.js"
import { AdminAssignmentsService } from "./assignments.service.js"

@Controller("admin/tests/:testId")
@UseGuards(AdminCredentialGuard, AdminGuard)
@UseFilters(ProblemExceptionFilter)
export class AdminAssignmentsController {
  constructor(private readonly assignments: AdminAssignmentsService) {}

  @Put("visibility")
  @Header("Cache-Control", "no-store")
  setVisibility(@Param("testId") testId: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.assignments.setVisibility(testId, body, actorOf(request))
  }

  @Get("assignments")
  @Header("Cache-Control", "no-store")
  list(@Param("testId") testId: string): Promise<AdminTestAccess> {
    return this.assignments.access(testId)
  }

  @Put("assignments/:studentId")
  @Header("Cache-Control", "no-store")
  assign(@Param("testId") testId: string, @Param("studentId") studentId: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.assignments.assign(testId, studentId, body, actorOf(request))
  }

  @Delete("assignments/:studentId")
  @Header("Cache-Control", "no-store")
  unassign(@Param("testId") testId: string, @Param("studentId") studentId: string, @Req() request: AdminRequest) {
    return this.assignments.unassign(testId, studentId, actorOf(request))
  }
}
