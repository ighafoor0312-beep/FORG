import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { AuditService } from '../audit/index.js';
import { PermissionGuard } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { ConsentTextsController } from './consents.controller.js';
import { ConsentsService } from './consents.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [ConsentTextsController],
  providers: [ConsentsService, TenantGuard, PermissionGuard, AuditService],
  exports: [ConsentsService],
})
export class ConsentsModule {}
