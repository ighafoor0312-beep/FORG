import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { AuditService } from '../audit/index.js';
import { PermissionGuard } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { CertificateCheckController, CompletionController, MyCertificateController } from './completion.controller.js';
import { CompletionService } from './completion.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [CompletionController, MyCertificateController, CertificateCheckController],
  providers: [CompletionService, TenantGuard, PermissionGuard, AuditService],
})
export class CompletionModule {}
