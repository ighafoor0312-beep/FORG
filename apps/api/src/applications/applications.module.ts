import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { AuditService } from '../audit/index.js';
import { PermissionGuard } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { FormsController } from './forms.controller.js';
import { FormsService } from './forms.service.js';
import { DecisionsController, MyApplicationController, ReviewSettingsController, ReviewsController, StaffApplicationsController } from './apply.controller.js';
import { DecisionsService } from './decisions.service.js';
import { ReviewsService } from './reviews.service.js';
import { ApplyService } from './apply.service.js';
import { StaffApplicationsService } from './staff-applications.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [FormsController, MyApplicationController, StaffApplicationsController, ReviewSettingsController, ReviewsController, DecisionsController],
  providers: [FormsService, ApplyService, StaffApplicationsService, ReviewsService, DecisionsService, TenantGuard, PermissionGuard, AuditService],
})
export class ApplicationsModule {}
