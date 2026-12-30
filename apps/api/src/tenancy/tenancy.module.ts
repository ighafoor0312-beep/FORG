import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { AuditService } from '../audit/index.js';
import { PermissionGuard } from '../access/index.js';
import { OrgsController } from './orgs.controller.js';
import { OrgsService } from './orgs.service.js';
import { TenantGuard } from './tenant.guard.js';

@Module({
  imports: [IdentityModule],
  controllers: [OrgsController],
  providers: [OrgsService, TenantGuard, PermissionGuard, AuditService],
})
export class TenancyModule {}
