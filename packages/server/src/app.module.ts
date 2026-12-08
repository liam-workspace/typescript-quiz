import { Module } from "@nestjs/common"
import { APP_INTERCEPTOR } from "@nestjs/core"
import { AdminModule } from "./admin/admin.module.js"
import { AttemptsModule } from "./attempts/attempts.module.js"
import { ResultsModule } from "./attempts/results.module.js"
import { AuthModule } from "./auth/auth.module.js"
import { CatalogModule } from "./catalog/catalog.module.js"
import { DatabaseModule } from "./database/database.module.js"
import { HealthModule } from "./health/health.module.js"
import { MediaModule } from "./media/media.module.js"
import { RemindersModule } from "./reminders/reminders.module.js"
import { ResponsesModule } from "./responses/responses.module.js"
import { SessionModule } from "./session/session.module.js"
import { BodyFaultInterceptor } from "./http/body-fault.interceptor.js"

@Module({
  imports: [
    AdminModule,
    AttemptsModule,
    ResultsModule,
    AuthModule,
    CatalogModule,
    DatabaseModule,
    HealthModule,
    MediaModule,
    RemindersModule,
    ResponsesModule,
    SessionModule,
  ],
  providers: [{ provide: APP_INTERCEPTOR, useClass: BodyFaultInterceptor }],
})
export class AppModule {}
