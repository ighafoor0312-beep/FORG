import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { AuditService } from '../audit/index.js';
import { PermissionGuard } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { EnrollmentController } from './enrollment.controller.js';
import { EnrollmentService } from './enrollment.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [EnrollmentController],
  providers: [EnrollmentService, TenantGuard, PermissionGuard, AuditService],
  exports: [EnrollmentService],
})
export class EnrollmentModule {}
