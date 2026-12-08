import type { JwtClaims } from "@liam-workspace/node-auth-server"
import {
  Controller,
  Get,
  HttpStatus,
  Param,
  Query,
  UseFilters,
  UseGuards,
} from "@nestjs/common"
import type { ListPublishedTestsResult, TestBriefRow } from "@pp/db"
import { CurrentStudent } from "../auth/current-student.decorator.js"
import { JwksGuard } from "../auth/jwks.guard.js"
import { StudentGuard } from "../auth/student.guard.js"
import { ProblemException } from "../attempts/problem.exception.js"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import { CatalogService, type OfflineBundleView } from "./catalog.service.js"

@Controller("tests")
@UseGuards(JwksGuard, StudentGuard)
@UseFilters(ProblemExceptionFilter)
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  list(
    @CurrentStudent() claims: JwtClaims,
    @Query("limit") limit?: string,
    @Query("cursor") cursor?: string,
  ): Promise<ListPublishedTestsResult> {
    return this.catalog.list(subjectOf(claims), limit, cursor ?? null)
  }

  @Get(":slug/offline-bundle")
  getOfflineBundle(
    @CurrentStudent() claims: JwtClaims,
    @Param("slug") slug: string,
  ): Promise<OfflineBundleView> {
    return this.catalog.getOfflineBundle(subjectOf(claims), slug)
  }

  @Get(":slug")
  getBrief(
    @CurrentStudent() claims: JwtClaims,
    @Param("slug") slug: string,
  ): Promise<TestBriefRow> {
    return this.catalog.getBrief(subjectOf(claims), slug)
  }
}

/** JwksGuard rejects a null sub, so this is a belt-and-braces narrowing. */
function subjectOf(claims: JwtClaims): string {
  if (!claims.sub) {
    throw new ProblemException({
      type: "invalid_token",
      title: "Missing, invalid or expired token.",
      status: HttpStatus.UNAUTHORIZED,
    })
  }

  return claims.sub
}
