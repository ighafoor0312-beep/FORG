import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { AuditService } from '../audit/index.js';
import { PermissionGuard } from '../access/index.js';
import { TenantGuard } from '../tenancy/index.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({ imports: [IdentityModule], controllers: [ReportsController], providers: [ReportsService, TenantGuard, PermissionGuard, AuditService] })
export class ReportsModule {}
