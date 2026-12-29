import type { JwtClaims } from "@liam-workspace/node-auth-server"
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common"
import { FileInterceptor } from "@nestjs/platform-express"
import type {
  AdminAttemptDetail,
  AdminLearnerPage,
  AdminMediaPage,
  AdminOverview,
  AdminQuestion,
  AdminQuestionPage,
  AdminResultPage,
  AdminResultRollups,
  AdminTestDetail,
  AdminTestPage,
  TestDocument,
  UploadTicketCreated,
  UploadTicketStatus,
} from "@pp/common"
import type { AuditActor } from "@pp/db/admin"
import { AdminGuard } from "../auth/admin.guard.js"
import { AdminCredentialGuard } from "../auth/admin-credential.guard.js"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import {
  AdminService,
  type ImportResult,
  type MulterFile,
  type PublishResult,
  type UploadMediaResult,
} from "./admin.service.js"
import { MediaLibraryService } from "./media-library.service.js"
import { MediaUploadService, type TicketUploadResult } from "./media-upload.service.js"
import { MulterPayloadTooLargeFilter } from "./multer-payload-too-large.filter.js"

export interface AdminRequest { claims: JwtClaims & { sub: string } }

export function actorOf(request: AdminRequest): AuditActor {
  return { subject: request.claims.sub, clientId: request.claims.clientId }
}

export interface AdminMe {
  subject: string
  email: string | null
  clientId: string | null
}

@Controller("admin")
@UseGuards(AdminCredentialGuard, AdminGuard)
@UseFilters(ProblemExceptionFilter)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  /**
   * The MCP gateway probes this on `initialize` and `tools/list` (401 starts
   * the OAuth challenge, 403 means "not a quiz admin"); the admin app uses it
   * as its sign-in gate. Reaching the handler already proves the token is for
   * an admin client and holds the quiz admin role.
   */
  @Get("me")
  @Header("Cache-Control", "no-store")
  me(@Req() request: { claims: JwtClaims & { sub: string } }): AdminMe {
    const { sub, email, clientId } = request.claims

    return { subject: sub, email, clientId }
  }

  @Get("overview")
  overview(): Promise<AdminOverview> {
    return this.admin.overview()
  }

  @Get("tests")
  listTests(@Query() query: Record<string, unknown>): Promise<AdminTestPage> {
    return this.admin.listTests(query)
  }

  @Get("tests/:testId")
  testDetail(@Param("testId") testId: string): Promise<AdminTestDetail> {
    return this.admin.testDetail(testId)
  }

  @Get("questions")
  listQuestions(
    @Query() query: Record<string, unknown>,
  ): Promise<AdminQuestionPage> {
    return this.admin.listQuestions(query)
  }

  @Patch("drafts/:versionId/questions/:questionId")
  patchDraftQuestion(
    @Param("versionId") versionId: string,
    @Param("questionId") questionId: string,
    @Body() body: unknown,
    @Req() request: AdminRequest,
  ): Promise<AdminQuestion & { revision: number }> {
    return this.admin.patchDraftQuestion(
      versionId,
      questionId,
      body,
      actorOf(request),
    )
  }

  @Get("results")
  listResults(
    @Query() query: Record<string, unknown>,
  ): Promise<AdminResultPage> {
    return this.admin.listResults(query)
  }

  @Get("results/rollups")
  resultRollups(
    @Query() query: Record<string, unknown>,
  ): Promise<AdminResultRollups> {
    return this.admin.resultRollups(query)
  }

  @Get("results/attempts/:id")
  @Header("Cache-Control", "no-store")
  attemptDetail(
    @Param("id") attemptId: string,
    @Req() request: { claims: JwtClaims & { sub: string } },
  ): Promise<AdminAttemptDetail> {
    return this.admin.attemptDetail(attemptId, actorOf(request))
  }

  @Get("learners")
  listLearners(
    @Query() query: Record<string, unknown>,
  ): Promise<AdminLearnerPage> {
    return this.admin.listLearners(query)
  }

  @Post("tests/import")
  @HttpCode(201)
  import(
    @Body() body: unknown,
    @Req() request: AdminRequest,
  ): Promise<ImportResult> {
    return this.admin.import(body, actorOf(request))
  }

  @Post("math/imports")
  @Header("Cache-Control", "no-store")
  importApprovedMathCandidates(
    @Body() body: unknown,
    @Req() request: AdminRequest,
  ): Promise<ImportResult> {
    return this.admin.importApprovedMathCandidates(body, actorOf(request))
  }

  @Post("tests/:testId/publish")
  @HttpCode(200)
  publish(
    @Param("testId") testId: string,
    @Body() body: unknown,
    @Req() request: AdminRequest,
  ): Promise<PublishResult> {
    return this.admin.publish(testId, body, actorOf(request))
  }

  @Get("tests/:testId/export")
  export(
    @Param("testId") testId: string,
    @Query("version") version?: string,
  ): Promise<TestDocument> {
    return this.admin.export(testId, version)
  }
}

/**
 * A separate controller, not another method on `AdminController`: the
 * contract routes this at `/admin/media`, a sibling of `/admin/tests`
 * rather than a path under it. Same guard pair, same `AdminService`.
 */
@Controller("admin/media")
@UseGuards(AdminCredentialGuard, AdminGuard)
@UseFilters(ProblemExceptionFilter, MulterPayloadTooLargeFilter)
export class AdminMediaController {
  constructor(
    private readonly admin: AdminService,
    private readonly library: MediaLibraryService,
    private readonly tickets: MediaUploadService,
  ) {}

  @Get()
  list(@Query() query: Record<string, unknown>): Promise<AdminMediaPage> {
    return this.library.list(query)
  }

  @Post("upload-tickets")
  @HttpCode(201)
  createTicket(
    @Body() body: unknown,
    @Req() request: AdminRequest,
  ): Promise<UploadTicketCreated> {
    return this.library.createTicket(body, actorOf(request))
  }

  @Get("upload-tickets/:ticketId")
  ticket(@Param("ticketId") ticketId: string): Promise<UploadTicketStatus> {
    return this.library.ticket(ticketId)
  }

  @Get(":id/preview-url")
  preview(@Param("id") id: string): Promise<{ url: string; expiresAt: string }> {
    return this.library.previewUrl(id)
  }

  @Post()
  @HttpCode(201)
  @UseInterceptors(FileInterceptor("file"))
  upload(
    @Body("kind") kind: unknown,
    @Body("ticketId") ticketId: unknown,
    @UploadedFile() file: MulterFile | undefined,
    @Req() request: AdminRequest,
  ): Promise<UploadMediaResult | TicketUploadResult> {
    const actor = actorOf(request)

    return typeof ticketId === "string" && ticketId !== ""
      ? this.tickets.redeem({ ticketId, file, actor, requireSubject: actor.subject })
      : this.admin.uploadMedia(kind, file, actor)
  }
}
