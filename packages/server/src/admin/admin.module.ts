import { Module } from "@nestjs/common"
import { MulterModule } from "@nestjs/platform-express"
import { MathGenerationController } from "../math/math-generation.controller.js"
import {
  MathGenerationService,
  MATH_WORDING_PROVIDER,
  templateWordingProvider,
} from "../math/math-generation.service.js"
import { loadServerConfig } from "../config.js"
import { AdminController, AdminMediaController } from "./admin.controller.js"
import { AdminService } from "./admin.service.js"
import { AdminAssignmentsController } from "./assignments.controller.js"
import { AdminAssignmentsService } from "./assignments.service.js"
import { AdminLearnersController } from "./learners.controller.js"
import { AdminLearnersService } from "./learners.service.js"
import { MediaLibraryService } from "./media-library.service.js"
import { ApiTokensController } from "./api-tokens.controller.js"
import { ApiTokensService } from "./api-tokens.service.js"
import { MediaUploadController } from "./media-upload.controller.js"
import { MediaUploadService } from "./media-upload.service.js"
import { UploadTicketGuard } from "../auth/upload-ticket.guard.js"
import { DraftsController } from "./drafts.controller.js"
import { DraftsService } from "./drafts.service.js"

@Module({
  imports: [
    // Memory storage (no `dest`/`storage` given): the upload is hashed and
    // written to `config.mediaRoot` by AdminService, never left on disk by
    // multer itself. `limits.fileSize` is what turns an oversized upload
    // into multer's own `LIMIT_FILE_SIZE` error, which
    // `@nestjs/platform-express` maps to `PayloadTooLargeException` (413)
    // before the controller ever runs -- see `transformException` in
    // `@nestjs/platform-express/multer/multer/multer.utils.js`.
    //
    // Busboy's default of running the uploaded filename through
    // `basename()` is left ON. An earlier version disabled it so that an
    // e2e test could watch a traversing name reach this app's own defense
    // -- but that traded a real layer in production for a more legible
    // test. Both belong in production: `AdminService.uploadMedia` never
    // uses `originalname` as a path (it writes `<row id>.<ext>`), so the
    // defense is structural and unconditional, and busboy stripping first
    // costs nothing. The unconditional half is proved directly in
    // `admin.service` unit coverage, where a traversing `originalname` can
    // be handed in without a multipart parser in the way.
    MulterModule.registerAsync({
      useFactory: () => ({
        limits: { fileSize: loadServerConfig().mediaMaxBytes },
      }),
    }),
  ],
  controllers: [
    AdminController,
    AdminMediaController,
    AdminLearnersController,
    AdminAssignmentsController,
    MediaUploadController,
    DraftsController,
    MathGenerationController,
    ApiTokensController,
  ],
  providers: [
    AdminService,
    AdminLearnersService,
    AdminAssignmentsService,
    DraftsService,
    MediaLibraryService,
    MediaUploadService,
    UploadTicketGuard,
    MathGenerationService,
    ApiTokensService,
    { provide: MATH_WORDING_PROVIDER, useValue: templateWordingProvider },
  ],
})
export class AdminModule {}
