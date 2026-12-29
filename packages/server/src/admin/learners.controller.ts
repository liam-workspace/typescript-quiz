import { Body, Controller, Get, Header, Param, Patch, Req, UseFilters, UseGuards } from "@nestjs/common"
import type { AdminLearnerDetail } from "@pp/common"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import { AdminGuard } from "../auth/admin.guard.js"
import { AdminCredentialGuard } from "../auth/admin-credential.guard.js"
import { actorOf, type AdminRequest } from "./admin.controller.js"
import { AdminLearnersService } from "./learners.service.js"

/** The list (`GET /admin/learners`) stays in `AdminController`. */
@Controller("admin/learners")
@UseGuards(AdminCredentialGuard, AdminGuard)
@UseFilters(ProblemExceptionFilter)
export class AdminLearnersController {
  constructor(private readonly learners: AdminLearnersService) {}

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@Param("id") id: string, @Req() request: AdminRequest): Promise<AdminLearnerDetail> {
    return this.learners.get(id, actorOf(request))
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  patch(@Param("id") id: string, @Body() body: unknown, @Req() request: AdminRequest): Promise<AdminLearnerDetail> {
    return this.learners.patch(id, body, actorOf(request))
  }
}
