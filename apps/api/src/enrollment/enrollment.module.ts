import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { AuditService } from '../audit/index.js';
import { PermissionGuard } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { EnrollmentController } from './enrollment.controller.js';
import { EnrollmentService } from './enrollment.service.js';
import { MyProgressController, ProgressController } from './progress.controller.js';
import { ProgressService } from './progress.service.js';
import { RemindersService } from './reminders.service.js';
import { SessionsController } from './sessions.controller.js';
import { SessionsService } from './sessions.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [EnrollmentController, SessionsController, ProgressController, MyProgressController],
  providers: [EnrollmentService, SessionsService, ProgressService, RemindersService, TenantGuard, PermissionGuard, AuditService],
  exports: [EnrollmentService],
})
export class EnrollmentModule {}
