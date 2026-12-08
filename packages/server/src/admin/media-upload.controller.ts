import {
  Controller,
  HttpCode,
  Post,
  Req,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common"
import { FileInterceptor } from "@nestjs/platform-express"
import type { UploadTicketRow } from "@pp/db/admin"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import { UploadTicketGuard } from "../auth/upload-ticket.guard.js"
import type { MulterFile } from "./admin.service.js"
import { MediaUploadService, type TicketUploadResult } from "./media-upload.service.js"
import { MulterPayloadTooLargeFilter } from "./multer-payload-too-large.filter.js"

/**
 * Authenticated only by the one-time ticket token (`Authorization: Upload <token>`).
 * No JwksGuard: this token can add exactly one media file and nothing else.
 */
@Controller("media-uploads")
@UseGuards(UploadTicketGuard)
@UseFilters(ProblemExceptionFilter, MulterPayloadTooLargeFilter)
export class MediaUploadController {
  constructor(private readonly uploads: MediaUploadService) {}

  @Post()
  @HttpCode(201)
  @UseInterceptors(FileInterceptor("file"))
  upload(
    @UploadedFile() file: MulterFile | undefined,
    @Req() request: { uploadTicket: UploadTicketRow },
  ): Promise<TicketUploadResult> {
    const { uploadTicket: ticket } = request

    return this.uploads.redeem({
      ticketId: ticket.id,
      file,
      actor: { subject: ticket.createdBy, clientId: ticket.createdClientId },
    })
  }
}
